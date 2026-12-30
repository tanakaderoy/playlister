import { describe, expect, it, vi } from 'vitest';
import { ProviderError } from '../errors';
import type { ProviderId, Track } from '../model';
import { FakeProvider } from '../providers/fake';
import { createMatchCacheStore } from '../storage/matchCache';
import { MemoryStore } from '../storage/memory';
import { createJobsRepo } from '../storage/repos';
import { createJob } from './job';
import { createMemoryLock, createWebLock, type JobLock, type LockManagerLike } from './lock';
import { createRunner, type RunnerDeps } from './runner';
import type { EngineDeps, SyncJob, SyncOptions } from './types';

const track = (provider: ProviderId, id: string, n: number): Track => ({
  id,
  provider,
  title: `Song number ${n}`,
  artists: [`Artist ${n}`],
  durationMs: 200_000,
  isrc: `ISRC${String(n).padStart(8, '0')}`,
  playable: true,
});
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Holds a provider method until released. An abort only takes effect on release, too. */
function gate(fake: FakeProvider, method: 'addTracks' | 'searchBatch', skip = 0) {
  const original = fake[method].bind(fake) as (...args: unknown[]) => Promise<unknown>;
  let seen = 0;
  let open = () => {};
  let arrive = () => {};
  const reached = new Promise<void>((done) => {
    arrive = done;
  });
  const released = new Promise<void>((done) => {
    open = done;
  });
  vi.spyOn(fake, method).mockImplementation((async (...args: unknown[]) => {
    if (seen++ === skip) {
      arrive();
      await released;
    }
    return original(...args);
  }) as never);
  return { reached, open };
}

function world(cfg: { tracks?: number; existing?: number[] } = {}) {
  const n = cfg.tracks ?? 3;
  const source = new FakeProvider({
    id: 'apple-music',
    playlists: [
      {
        playlist: { id: 'src', provider: 'apple-music', name: 'Mix', isOwned: true },
        entries: range(n).map((i) => track('apple-music', `a${i}`, i)),
      },
    ],
  });
  const target = new FakeProvider({
    id: 'spotify',
    catalog: range(n).map((i) => track('spotify', `t${i}`, i)),
    removeSemantics: 'all-occurrences',
    capabilities: { maxAddBatch: 2 },
    playlists: cfg.existing
      ? [
          {
            playlist: { id: 'tgt', provider: 'spotify', name: 'Mix', isOwned: true },
            entries: cfg.existing.map((i) => track('spotify', `t${i}`, i)),
          },
        ]
      : [],
  });
  const store = new MemoryStore();
  const clock = { now: 1_700_000_000_000 };
  const lock = createMemoryLock();
  const engine: EngineDeps = {
    getProvider: (id) => (id === 'apple-music' ? source : target),
    store,
    matchCache: createMatchCacheStore(store),
    now: () => clock.now,
    sleep: async (ms, signal) => {
      signal?.throwIfAborted();
      clock.now += ms;
    },
    canSwitchToDataApi: async () => false,
  };
  const jobs = createJobsRepo(store);
  const runner = (over: Partial<RunnerDeps> = {}) =>
    createRunner({ engine, lock, serviceName: () => 'Spotify', onJob: () => {}, ...over });
  const add = async (
    id = 'job',
    over: Partial<SyncJob> = {},
    options: Partial<SyncOptions> = {},
  ) => {
    const job = createJob({
      id,
      now: clock.now,
      source: { provider: 'apple-music', playlistId: 'src', name: 'Mix' },
      target: { provider: 'spotify', name: 'Mix', create: true },
      options: {
        reviewBeforeApply: false,
        aggressiveDedupe: false,
        removeDuplicates: false,
        ...options,
      },
    });
    await jobs.save({ ...job, ...over });
  };
  const get = async (id = 'job') => {
    const job = await jobs.get(id);
    if (!job) throw new Error('no job');
    return job;
  };
  const added = () => {
    const id = target.calls.some((c) => c.method === 'createPlaylist') ? 'pl1' : 'tgt';
    return target.entriesOf(id).map((e) => e.track.id);
  };
  return { source, target, store, clock, lock, engine, jobs, runner, add, get, added };
}

const writes = (fake: FakeProvider) =>
  fake.calls.filter((c) => ['createPlaylist', 'addTracks', 'removeEntries'].includes(c.method));
const network = () =>
  new ProviderError({ code: 'network', provider: 'spotify', message: 'offline' });

describe('two runners on one store and lock', () => {
  it('runs a job in only one of them and leaves it alone in the other', async () => {
    const w = world({ tracks: 5 });
    await w.add();
    const first = w.runner();
    const second = w.runner();
    const held = gate(w.target, 'addTracks');
    const run = first.start('job');
    await held.reached;
    const stored = await w.get();

    await expect(second.start('job')).rejects.toThrow('Another transfer to Spotify is running');
    await expect(second.resume('job')).rejects.toThrow('Another transfer');
    await expect(second.cancel('job')).rejects.toThrow('Another transfer');
    expect((await second.resumeOnStart()).resumed).toEqual([]);
    await second.tick();
    second.pause('nothing');
    expect(await w.get()).toEqual(stored);

    held.open();
    await run;
    expect((await w.get()).phase).toBe('completed');
    expect(w.added()).toEqual(['t0', 't1', 't2', 't3', 't4']);
  });

  it('runs once when both start at the same moment', async () => {
    const w = world();
    await w.add();
    const results = await Promise.allSettled([w.runner().start('job'), w.runner().start('job')]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(w.added()).toEqual(['t0', 't1', 't2']);
    expect(writes(w.target)).toHaveLength(3);
  });

  it('takes over an interrupted job once the other has let go of the lock', async () => {
    const w = world();
    await w.add();
    const release = await w.lock.tryAcquire('playlister:sync:spotify');
    const second = w.runner();
    await second.resumeOnStart();
    expect(writes(w.target)).toHaveLength(0);
    await release?.();
    await second.tick();
    await vi.waitFor(async () => expect((await w.get()).phase).toBe('completed'));
  });
});

describe('pause and resume', () => {
  it('waits for the old run to settle before it resumes', async () => {
    const w = world({ tracks: 6 });
    await w.add();
    const runner = w.runner();
    const held = gate(w.target, 'addTracks');
    const first = runner.start('job');
    await held.reached;

    runner.pause('job');
    const second = runner.resume('job');
    const third = runner.resume('job');
    await new Promise((done) => setTimeout(done, 5));
    expect(runner.isRunning('job')).toBe(true);
    expect(writes(w.target)).toHaveLength(1);

    held.open();
    await Promise.all([first, second, third]);
    expect((await w.get()).phase).toBe('completed');
    expect(w.added()).toEqual(range(6).map((i) => `t${i}`));
  });

  it('keeps a pause that follows a resume at once', async () => {
    const w = world();
    await w.add('job', { phase: 'paused', resumePhase: 'resolving_target' });
    const runner = w.runner();
    const resumed = runner.resume('job');
    runner.pause('job');
    await resumed;
    await vi.waitFor(async () => expect((await w.get()).phase).toBe('paused'));
    expect(writes(w.target)).toHaveLength(0);
  });

  it('never resumes what the user paused', async () => {
    const w = world();
    await w.add();
    const runner = w.runner();
    const held = gate(w.target, 'searchBatch');
    const run = runner.start('job');
    await held.reached;
    runner.pause('job');
    held.open();
    await run;

    w.clock.now += 3_600_000;
    await runner.tick();
    runner.suspend();
    await runner.wake();
    expect((await w.runner().resumeOnStart()).resumed).toEqual([]);
    expect((await w.get()).phase).toBe('paused');
  });

  it('stores the pause on start when the app closed before the run could', async () => {
    const w = world();
    await w.add();
    await w.store.set('runner:hold:job', 'user');
    expect((await w.runner().resumeOnStart()).resumed).toEqual([]);
    expect((await w.get()).phase).toBe('paused');
  });

  it('resumes after the background, also when the app returns at once', async () => {
    const w = world({ tracks: 6 });
    await w.add();
    const runner = w.runner();
    const held = gate(w.target, 'addTracks');
    const run = runner.start('job');
    await held.reached;
    runner.suspend();
    const woken = runner.wake();
    held.open();
    await Promise.all([run, woken]);
    await vi.waitFor(async () => expect((await w.get()).phase).toBe('completed'));
    expect(w.added()).toEqual(range(6).map((i) => `t${i}`));
  });

  it('resumes on start a job whose app was killed in the background', async () => {
    const w = world();
    await w.add();
    const killed = w.runner();
    const held = gate(w.target, 'searchBatch');
    const run = killed.start('job');
    await held.reached;
    killed.suspend();
    held.open();
    await run;
    expect((await w.get()).phase).toBe('paused');

    const { resumed } = await w.runner().resumeOnStart();
    expect(resumed.map((j) => j.id)).toEqual(['job']);
    await vi.waitFor(async () => expect((await w.get()).phase).toBe('completed'));
  });

  it('does not run a job that is started while in the background', async () => {
    const w = world();
    await w.add();
    const runner = w.runner();
    runner.suspend();
    await runner.start('job');
    expect((await w.get()).phase).toBe('paused');
    expect(w.target.calls).toHaveLength(0);
    await runner.wake();
    await vi.waitFor(async () => expect((await w.get()).phase).toBe('completed'));
  });
});

describe('cancel', () => {
  // The target has t0 twice, so removing the duplicate deletes both and one is put back.
  const duplicates = async () => {
    const w = world({ tracks: 3, existing: [0, 1, 0] });
    await w.add('job', {}, { removeDuplicates: true });
    return w;
  };

  it('puts the missing tracks back before it is cancelled, also when pressed twice', async () => {
    const w = await duplicates();
    const runner = w.runner();
    const reinsert = gate(w.target, 'addTracks');
    const run = runner.start('job');
    await reinsert.reached;
    expect(w.added()).toEqual(['t1']);

    const first = runner.cancel('job');
    const second = runner.cancel('job');
    reinsert.open();
    await Promise.all([run, first, second]);
    expect((await w.get()).phase).toBe('cancelled');
    expect(w.added().sort()).toEqual(['t0', 't1']);
  });

  it('cancels a job with nothing to restore without another write', async () => {
    const w = world();
    await w.add();
    const runner = w.runner();
    const held = gate(w.target, 'searchBatch');
    const run = runner.start('job');
    await held.reached;
    const cancelled = runner.cancel('job');
    held.open();
    await Promise.all([run, cancelled]);
    expect((await w.get()).phase).toBe('cancelled');
    expect(writes(w.target)).toHaveLength(0);
  });

  it('cancels a waiting job while another one runs, and only one that needs no writes', async () => {
    const w = world();
    await w.add('a');
    await w.add('b');
    await w.add('c', {
      phase: 'paused',
      resumePhase: 'removing',
      target: { provider: 'spotify', name: 'Mix', playlistId: 'x', create: false },
      pendingReinserts: [{ trackId: 't0', position: 0 }],
    });
    const runner = w.runner();
    const held = gate(w.target, 'searchBatch');
    const run = runner.start('a');
    await held.reached;
    await runner.cancel('b');
    expect((await w.get('b')).phase).toBe('cancelled');
    await expect(runner.cancel('c')).rejects.toThrow('Another transfer');
    expect((await w.get('c')).phase).toBe('paused');
    held.open();
    await run;
  });
});

describe('one job per target provider', () => {
  it('refuses a second job until the first has finished', async () => {
    const w = world();
    await w.add('a');
    await w.add('b');
    const runner = w.runner();
    const held = gate(w.target, 'searchBatch');
    const run = runner.start('a');
    await held.reached;
    const waiting = await w.get('b');
    await expect(runner.start('b')).rejects.toMatchObject({
      code: 'invalid_input',
      message: 'Another transfer to Spotify is running. Wait for it to finish.',
    });
    expect(await w.get('b')).toEqual(waiting);
    held.open();
    await run;
    await runner.start('b');
    expect((await w.get('b')).phase).toBe('completed');
  });
});

describe('resume on start', () => {
  it('resumes interrupted and overdue jobs, and no others', async () => {
    const w = world();
    const paused = { phase: 'paused', resumePhase: 'resolving_target' } as const;
    await w.add('active', { phase: 'reading_source' });
    await w.add('user', paused);
    await w.add('later', { ...paused, phase: 'waiting_quota', resumeAt: w.clock.now + 1000 });
    await w.add('auth', { ...paused, phase: 'needs_auth' });
    await w.add('failed', { ...paused, phase: 'failed' });
    const runner = w.runner();
    const { resumed } = await runner.resumeOnStart();
    expect(resumed.map((j) => j.id)).toEqual(['active']);
    await vi.waitFor(async () => expect((await w.get('active')).phase).toBe('completed'));

    w.clock.now += 1000;
    await runner.tick();
    await vi.waitFor(async () => expect((await w.get('later')).phase).toBe('completed'));
    expect((await w.get('user')).phase).toBe('paused');
    expect((await w.get('auth')).phase).toBe('needs_auth');
    expect((await w.get('failed')).phase).toBe('failed');
  });

  it('reads the target again before writing on with an interrupted write', async () => {
    const w = world({ tracks: 3, existing: [0] });
    await w.add();
    const first = w.runner();
    const held = gate(w.target, 'addTracks');
    const run = first.start('job');
    await held.reached;
    const interrupted = await w.get();
    expect(interrupted.phase).toBe('adding');
    held.open();
    await run;
    // As if the app had died after the write was applied and before that was stored.
    await w.jobs.save(interrupted);
    await w.runner().resumeOnStart();
    await vi.waitFor(async () => expect((await w.get()).phase).toBe('completed'));
    expect(w.added()).toEqual(['t0', 't1', 't2']);
  });
});

describe('network retries', () => {
  it('waits twice as long after each failure that gets nowhere', async () => {
    const w = world();
    await w.add();
    const search = vi.spyOn(w.target, 'searchBatch').mockRejectedValue(network());
    const runner = w.runner();
    await runner.start('job');
    const at: number[] = [];
    const from = w.clock.now;
    // An hour of ticks, 30 s apart.
    for (let t = 0; t < 120; t++) {
      w.clock.now += 30_000;
      const before = search.mock.calls.length;
      await runner.tick();
      await vi.waitFor(() => expect(runner.isRunning('job')).toBe(false));
      if (search.mock.calls.length > before) at.push((w.clock.now - from) / 1000);
    }
    expect(at).toEqual([30, 60, 120, 240, 480, 960, 1860, 2760]);
  });

  it('starts over once a run gets further', async () => {
    const w = world();
    await w.add();
    await w.store.set('runner:retry:job', JSON.stringify({ count: 6, progress: 0 }));
    vi.spyOn(w.target, 'searchBatch').mockRejectedValue(network());
    await w.runner().start('job');
    const stored = JSON.parse((await w.store.get('runner:retry:job')) ?? '{}');
    // The source was read before the failure.
    expect(stored).toEqual({ count: 1, progress: 3 });
  });
});

describe('back online', () => {
  it('runs a job paused by the network without waiting out its delay', async () => {
    const w = world();
    await w.add();
    const search = vi.spyOn(w.target, 'searchBatch').mockRejectedValue(network());
    const runner = w.runner();
    await runner.start('job');
    search.mockRestore();
    await runner.retryOffline();
    await vi.waitFor(async () => expect((await w.get()).phase).toBe('completed'));
  });

  it('leaves alone a job that the user paused, and one paused for another reason', async () => {
    const w = world();
    const error = { code: 'network' as const, message: 'offline', at: w.clock.now };
    await w.add('held', { phase: 'paused', resumePhase: 'resolving_target', error });
    await w.add('other', { phase: 'paused', resumePhase: 'resolving_target' });
    await w.store.set('runner:hold:held', 'user');
    await w.runner().retryOffline();
    expect((await w.get('held')).phase).toBe('paused');
    expect((await w.get('other')).phase).toBe('paused');
  });
});

describe('failures around the run', () => {
  it('ignores a keep-awake that rejects', async () => {
    const w = world();
    await w.add();
    const fail = vi.fn(() => Promise.reject(new Error('denied')));
    const runner = w.runner({ keepAwake: { activate: fail, deactivate: fail } });
    await runner.start('job');
    expect((await w.get()).phase).toBe('completed');
    await vi.waitFor(() => expect(fail).toHaveBeenCalledTimes(2));
  });

  it('frees the target when storing the job fails', async () => {
    const w = world();
    await w.add();
    const runner = w.runner();
    vi.spyOn(w.store, 'set').mockRejectedValueOnce(new Error('disk full'));
    await expect(runner.start('job')).rejects.toThrow('disk full');
    expect(runner.isRunning('job')).toBe(false);
    await runner.start('job');
    expect((await w.get()).phase).toBe('completed');
  });
});

describe('web lock', () => {
  /** `ifAvailable` requests only, released when the callback's promise settles. */
  function manager(): LockManagerLike {
    const held = new Set<string>();
    return {
      async request(name, _options, callback) {
        await null;
        if (held.has(name)) return callback(null);
        held.add(name);
        try {
          return await callback({});
        } finally {
          held.delete(name);
        }
      },
    };
  }

  it('gives a lock to one holder at a time', async () => {
    const lock: JobLock = createWebLock(manager());
    const release = await lock.tryAcquire('a');
    expect(release).not.toBeNull();
    expect(await lock.tryAcquire('a')).toBeNull();
    await release?.();
    expect(await lock.tryAcquire('a')).not.toBeNull();
  });

  it('keeps two tabs from running one job', async () => {
    const w = world();
    await w.add();
    const locks = manager();
    const tab = () => w.runner({ lock: createWebLock(locks) });
    const results = await Promise.allSettled([tab().start('job'), tab().start('job')]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(w.added()).toEqual(['t0', 't1', 't2']);
  });
});
