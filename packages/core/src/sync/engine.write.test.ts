import { describe, expect, it, vi } from 'vitest';
import { ProviderError, type SyncErrorCode } from '../errors';
import type { Playlist, ProviderId, Track } from '../model';
import { FakeProvider, type FakeProviderOptions } from '../providers/fake';
import { createMatchCacheStore } from '../storage/matchCache';
import { MemoryStore } from '../storage/memory';
import { createHistoryRepo, createJobsRepo, createLinksRepo } from '../storage/repos';
import { nextPacificMidnight, pacificDay } from '../util/time';
import { cancelJob, isWaitingUntil, pauseJob, resumeJob, runJob, step } from './engine';
import { createJob, isRunnable } from './job';
import { getJobProgress } from './progress';
import { summarizeJob } from './summary';
import type { EngineDeps, EngineEvent, SyncJob, SyncOptions, SyncTarget } from './types';

const NOW = 1_700_000_000_000;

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
const sources = (n: number) => range(n).map((i) => track('apple-music', `a${i}`, i));
const catalog = (n: number, provider: ProviderId = 'spotify') =>
  range(n).map((i) => track(provider, `t${i}`, i));
/** A track that is only ever in the target. */
const extra = (provider: ProviderId, i: number) => track(provider, `x${i}`, 10_000 + i);

const playlist = (provider: ProviderId, id: string, name = 'Mix'): Playlist => ({
  id,
  provider,
  name,
  isOwned: true,
});

interface Setup {
  provider?: ProviderId;
  source: Track[];
  catalog?: Track[];
  /** Entries of the existing target `tgt`; without it there is no target playlist. */
  existing?: Track[];
  targetName?: string;
  targetOpts?: Partial<FakeProviderOptions>;
}

function setup(cfg: Setup) {
  const provider = cfg.provider ?? 'spotify';
  const source = new FakeProvider({
    id: 'apple-music',
    playlists: [{ playlist: playlist('apple-music', 'src'), entries: cfg.source }],
  });
  const target = new FakeProvider({
    id: provider,
    catalog: cfg.catalog,
    removeSemantics: provider === 'spotify' ? 'all-occurrences' : 'occurrence',
    playlists: cfg.existing
      ? [{ playlist: playlist(provider, 'tgt', cfg.targetName), entries: cfg.existing }]
      : [],
    ...cfg.targetOpts,
  });
  const store = new MemoryStore();
  const events: EngineEvent[] = [];
  const clock = { now: NOW };
  const deps: EngineDeps = {
    getProvider: (id) => (id === 'apple-music' ? source : target),
    store,
    matchCache: createMatchCacheStore(store),
    now: () => clock.now,
    sleep: async (ms, signal) => {
      signal?.throwIfAborted();
      clock.now += ms;
    },
    canSwitchToDataApi: async () => false,
    onEvent: (e) => events.push(e),
  };
  return { source, target, store, deps, events, clock };
}

function newJob(
  target: Partial<SyncTarget> = {},
  options: Partial<SyncOptions> = {},
  id = 'job',
): SyncJob {
  return createJob({
    id,
    now: NOW,
    source: { provider: 'apple-music', playlistId: 'src', name: 'Mix' },
    target: { provider: 'spotify', name: 'Mix', create: true, ...target },
    options: {
      reviewBeforeApply: false,
      aggressiveDedupe: false,
      removeDuplicates: false,
      ...options,
    },
  });
}
const ytJob = (target: Partial<SyncTarget> = {}, options: Partial<SyncOptions> = {}) =>
  newJob({ provider: 'youtube-music', ...target }, options);

const run = (job: SyncJob, deps: EngineDeps, signal = new AbortController().signal) =>
  runJob(job, deps, { signal, onProgress: () => {} });

const resume = (job: SyncJob, afterRestart = false) => resumeJob(job, NOW, { afterRestart });

/** Steps until `done`, and returns the jobs from before and after that step. */
async function stepUntil(job: SyncJob, deps: EngineDeps, done: (next: SyncJob) => boolean) {
  let before = job;
  let after = job;
  while (!done(after)) {
    expect(isRunnable(after)).toBe(true);
    before = after;
    after = await step(before, deps, new AbortController().signal);
    await createJobsRepo(deps.store).save(after);
  }
  return { before, after };
}

const callsTo = (fake: FakeProvider, method: string) =>
  fake.calls.filter((c) => c.method === method);
const idsOf = (fake: FakeProvider, playlistId: string) =>
  fake.entriesOf(playlistId).map((e) => e.track.id);
const playlistsNamed = (fake: FakeProvider, name = 'Mix') => fake.findPlaylistsByName(name);
const providerError = (code: SyncErrorCode, provider: ProviderId = 'spotify', ms?: number) =>
  new ProviderError({ code, provider, message: code, retryAfterMs: ms });

/** Removes a playlist, as its owner would in the service's own app. */
const destroy = (fake: FakeProvider, id: string) =>
  (fake as unknown as { playlists: Map<string, unknown> }).playlists.delete(id);

describe('full runs', () => {
  it('copies into a new playlist', async () => {
    const { deps, target, events } = setup({
      provider: 'youtube-music',
      source: sources(800),
      catalog: catalog(780, 'youtube-music'),
    });
    const job = await run(ytJob(), deps);

    expect(job.phase).toBe('completed');
    expect(idsOf(target, job.target.playlistId!)).toHaveLength(780);
    const creates = callsTo(target, 'createPlaylist');
    expect(creates).toHaveLength(1);
    expect((creates[0]!.args[0] as { initialTrackIds: string[] }).initialTrackIds).toHaveLength(
      100,
    );
    expect(callsTo(target, 'addTracks')).toHaveLength(7);
    expect(job.stats).toMatchObject({ added: 780, removed: 0, unmatched: 20 });
    expect(await createHistoryRepo(deps.store).list()).toMatchObject([
      { jobId: 'job', linkId: job.linkId, outcome: 'completed', created: true },
    ]);
    expect(await createLinksRepo(deps.store).list()).toMatchObject([
      { id: job.linkId, lastSyncedAt: NOW + 5000, lastJobId: 'job' },
    ]);
    expect(events).toEqual([{ type: 'job_finished', jobId: 'job', outcome: 'completed' }]);
  });

  it.each([
    ['a new', undefined],
    ['an existing', [] as Track[]],
  ])('saves the source link on the link to %s playlist', async (_, existing) => {
    const sourceUrl = 'https://music.apple.com/us/playlist/mix/pl.abc';
    const { deps } = setup({ source: sources(3), catalog: catalog(3), existing });
    const base = newJob(existing ? { playlistId: 'tgt', resolvedBy: 'user', create: false } : {});
    const job = createJob({ ...base, now: NOW, sourceUrl });

    // The link is written when the target is resolved, and again when the job finishes.
    const { after } = await stepUntil(job, deps, (next) => next.linkId !== undefined);
    expect((await createLinksRepo(deps.store).list())[0]?.sourceUrl).toBe(sourceUrl);

    expect((await run(after, deps)).phase).toBe('completed');
    expect(await createLinksRepo(deps.store).list()).toMatchObject([{ sourceUrl }]);
  });

  it('updates an existing playlist, and a rerun changes nothing', async () => {
    const all = catalog(780, 'youtube-music');
    const { deps, target } = setup({
      provider: 'youtube-music',
      source: sources(780),
      catalog: all,
      existing: [...all.slice(0, 700), ...all.slice(0, 5)],
    });
    const job = await run(ytJob({}, { removeDuplicates: true }), deps);

    expect(job.phase).toBe('completed');
    expect(job.plan?.toRemove).toHaveLength(5);
    expect(job.stats).toMatchObject({ added: 80, removed: 5 });
    expect(new Set(idsOf(target, 'tgt')).size).toBe(780);
    expect(idsOf(target, 'tgt')).toHaveLength(780);

    target.calls = [];
    const again = await run(newJob({ provider: 'youtube-music' }, job.options, 'again'), deps);
    expect(again.phase).toBe('completed');
    expect(again.stats).toMatchObject({ added: 0, removed: 0 });
    expect(callsTo(target, 'addTracks')).toHaveLength(0);
    expect(callsTo(target, 'removeEntries')).toHaveLength(0);
  });

  it('merges into a chosen playlist: adds only new songs and leaves the rest alone', async () => {
    const all = catalog(6);
    // Songs 0 and 1 as other releases (one shares only its ISRC, one only its name and length).
    const single0 = { ...all[0]!, id: 's0', title: 'Song number 0 - Single Edit' };
    const single1 = { ...all[1]!, id: 's1', isrc: 'OTHER1' };
    const own = extra('spotify', 0);
    const existing = [own, single0, all[2]!, own, single1, all[2]!];
    const { deps, target } = setup({
      source: sources(6),
      catalog: all,
      existing,
      targetName: 'My amapiano',
    });
    const chosen = { playlistId: 'tgt', name: 'My amapiano', create: false } as const;
    const job = await run(newJob({ ...chosen, resolvedBy: 'user' }), deps);

    const merged = [...existing.map((t) => t.id), 't3', 't4', 't5'];
    expect(job.phase).toBe('completed');
    expect(idsOf(target, 'tgt')).toEqual(merged);
    expect(summarizeJob(job)).toMatchObject({ added: 3, alreadyPresent: 3, duplicatesRemoved: 0 });

    // The second time every match comes from the cache.
    const again = await run(newJob({ ...chosen, resolvedBy: 'user' }, {}, 'again'), deps);
    expect(summarizeJob(again)).toMatchObject({ added: 0, alreadyPresent: 6 });
    expect(idsOf(target, 'tgt')).toEqual(merged);
    expect(callsTo(target, 'removeEntries')).toHaveLength(0);
  });

  it('keeps the order on a service that removes every occurrence', async () => {
    const all = catalog(12);
    const existing = [...all.slice(0, 8), all[1]!, all[9]!, all[3]!, all[1]!];
    const { deps, target } = setup({
      source: sources(12),
      catalog: all,
      existing,
      targetOpts: {
        capabilities: { maxSearchBatch: 1 },
        removeSemantics: 'all-occurrences',
        playlists: [{ playlist: playlist('spotify', 'tgt'), entries: existing }],
      },
    });
    const job = await run(newJob({}, { removeDuplicates: true }), deps);

    expect(job.phase).toBe('completed');
    expect(idsOf(target, 'tgt')).toEqual([
      ...all.slice(0, 8).map((t) => t.id),
      't9',
      't8',
      't10',
      't11',
    ]);
    expect(job.pendingReinserts).toEqual([]);
  });
});

/** A target with a duplicated track that is not in the source. */
function reinsertRun(failures: FakeProviderOptions['failures'] = []) {
  const all = catalog(4);
  const lone = extra('spotify', 0);
  const existing = [all[0]!, lone, all[1]!, lone];
  const cfg = setup({
    source: sources(4),
    catalog: all,
    existing,
    targetOpts: {
      removeSemantics: 'all-occurrences',
      playlists: [{ playlist: playlist('spotify', 'tgt'), entries: existing }],
      failures,
    },
  });
  const job = newJob({}, { removeDuplicates: true });
  return { ...cfg, job };
}
const FINAL = ['t0', 'x0', 't1', 't2', 't3'];
const deleted = (target: FakeProvider) => () => callsTo(target, 'removeEntries').length > 0;

describe('reinsert safety (D24)', () => {
  it.each(['after', 'before'] as const)(
    'restores a track when stopped right after its DELETE, with the job from %s that step',
    async (which) => {
      const { deps, target, job } = reinsertRun();
      const jobs = await stepUntil(job, deps, deleted(target));
      expect(idsOf(target, 'tgt')).not.toContain('x0');

      const done = await run(resume(jobs[which], true), deps);

      expect(done.phase).toBe('completed');
      expect(idsOf(target, 'tgt')).toEqual(FINAL);
    },
  );

  it('restores a track after its reinsert failed', async () => {
    const error = providerError('unknown');
    const { deps, target, job } = reinsertRun([{ method: 'addTracks', times: 1, error }]);
    const failed = await run(job, deps);
    expect(failed).toMatchObject({ phase: 'failed', resumePhase: 'removing' });
    expect(idsOf(target, 'tgt')).not.toContain('x0');

    const done = await run(resume(failed), deps);

    expect(done.phase).toBe('completed');
    expect(idsOf(target, 'tgt')).toEqual(FINAL);
  });

  it('restores the track, and adds nothing, when cancelled mid-removal', async () => {
    const { deps, target, job, events } = reinsertRun();
    const { after } = await stepUntil(job, deps, deleted(target));

    const cancelling = await cancelJob(after, deps);
    expect(cancelling).toMatchObject({ phase: 'reading_target', cancelRequested: true });
    expect(events).toEqual([]);
    const done = await run(cancelling, deps);

    expect(done.phase).toBe('cancelled');
    expect(idsOf(target, 'tgt')).toEqual(['t0', 'x0', 't1']);
    expect(callsTo(target, 'removeEntries')).toHaveLength(1);
    expect(events).toEqual([{ type: 'job_finished', jobId: 'job', outcome: 'cancelled' }]);
    expect(await createHistoryRepo(deps.store).list()).toMatchObject([{ outcome: 'cancelled' }]);
  });

  it('gives up restoring when cancelled twice', async () => {
    const { deps, target, job } = reinsertRun();
    const { after } = await stepUntil(job, deps, deleted(target));
    const done = await cancelJob(await cancelJob(after, deps), deps);
    expect(done.phase).toBe('cancelled');
  });
});

const newTarget = (overrides: Partial<Setup> = {}) =>
  setup({ source: sources(7), catalog: catalog(7), ...overrides });
const smallBatches = (failures: FakeProviderOptions['failures'] = []) => ({
  targetOpts: { capabilities: { maxAddBatch: 2 }, failures },
});
const EXPECTED = catalog(7).map((t) => t.id);

describe('interrupted writes', () => {
  it('finds the playlist when stopped right after creating it', async () => {
    const { deps, target } = newTarget();
    const { before } = await stepUntil(
      newJob(),
      deps,
      () => callsTo(target, 'createPlaylist').length > 0,
    );
    await createLinksRepo(deps.store).remove((await createLinksRepo(deps.store).list())[0]!.id);

    const done = await run(resume(before, true), deps);

    expect(done.phase).toBe('completed');
    expect(callsTo(target, 'createPlaylist')).toHaveLength(1);
    expect(await playlistsNamed(target)).toHaveLength(1);
    expect(idsOf(target, done.target.playlistId!)).toEqual(EXPECTED);
  });

  it('reads the target again after a restart while adding', async () => {
    const { deps, target } = newTarget(smallBatches());
    const { after } = await stepUntil(newJob(), deps, (j) => j.addCursor === 4);

    const resumed = resume(after, true);
    expect(resumed.phase).toBe('reading_target');
    const done = await run(resumed, deps);

    expect(done.phase).toBe('completed');
    expect(idsOf(target, done.target.playlistId!)).toEqual(EXPECTED);
  });

  it.each(['addTracks', 'createPlaylist'] as const)(
    'does not repeat a %s whose reply was lost',
    async (method) => {
      const error = providerError('timeout');
      const { deps, target } = newTarget(
        smallBatches([{ method, times: 1, when: 'after', error }]),
      );
      const stopped = await run(newJob(), deps);
      expect(stopped).toMatchObject({ phase: 'paused', resumePhase: 'adding' });

      const done = await run(resume(stopped), deps);

      expect(done.phase).toBe('completed');
      expect(await playlistsNamed(target)).toHaveLength(1);
      expect(idsOf(target, done.target.playlistId!)).toEqual(EXPECTED);
    },
  );

  it('does not repeat a write that a pause cut off', async () => {
    const { deps, target } = newTarget(smallBatches());
    const controller = new AbortController();
    const add = target.addTracks.bind(target);
    vi.spyOn(target, 'addTracks').mockImplementationOnce(async (...args) => {
      await add(...args);
      controller.abort();
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    });
    const stopped = await run(newJob(), deps, controller.signal);
    expect(stopped).toMatchObject({ phase: 'paused', resumePhase: 'adding' });
    expect(stopped.error).toBeUndefined();

    const done = await run(resume(stopped), deps);

    expect(idsOf(target, done.target.playlistId!)).toEqual(EXPECTED);
  });

  it('adds what verifying finds missing, once', async () => {
    const { deps, target } = newTarget(smallBatches());
    vi.spyOn(target, 'addTracks').mockImplementationOnce(async () => ({}));
    const done = await run(newJob(), deps);

    expect(done).toMatchObject({ phase: 'completed', verifyRetried: true });
    expect([...idsOf(target, done.target.playlistId!)].sort()).toEqual(EXPECTED);
  });
});

describe('reads that lag behind writes', () => {
  /** Every read is this far behind. */
  const lagging = (failures: FakeProviderOptions['failures'] = []) => {
    const clock = { now: NOW };
    const cfg = newTarget({
      targetOpts: {
        capabilities: { maxAddBatch: 2 },
        failures,
        staleReads: { now: () => clock.now, lagMs: () => 4999 },
      },
    });
    const waits: number[] = [];
    const deps: EngineDeps = {
      ...cfg.deps,
      now: () => clock.now,
      sleep: async (ms) => {
        waits.push(ms);
        clock.now += ms;
      },
    };
    const added = (job: SyncJob) => {
      clock.now += 10_000;
      return idsOf(cfg.target, job.target.playlistId!);
    };
    return { ...cfg, deps, clock, waits, added };
  };

  it('lets the last add settle before verifying', async () => {
    const { deps, waits, added } = lagging();
    const job = await run(newJob(), deps);
    expect(job).toMatchObject({ phase: 'completed' });
    expect(job.verifyRetried).toBeUndefined();
    expect(waits).toEqual([5000]);
    expect(added(job)).toEqual(EXPECTED);
  });

  it.each(['addTracks', 'createPlaylist'] as const)(
    'lets a failed %s settle before reading',
    async (method) => {
      const error = providerError('timeout');
      const { deps, added, target } = lagging([{ method, times: 1, when: 'after', error }]);
      const stopped = await run(newJob(), deps);
      expect(stopped.lastWriteAt).toBeDefined();

      const done = await run(resumeJob(stopped, deps.now(), { afterRestart: false }), deps);

      expect(added(done)).toEqual(EXPECTED);
      expect(await playlistsNamed(target)).toHaveLength(1);
    },
  );

  it('pauses when aborted during the wait', async () => {
    const { deps } = lagging();
    const controller = new AbortController();
    const job = await run(
      newJob(),
      {
        ...deps,
        sleep: async () => {
          controller.abort();
          throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
        },
      },
      controller.signal,
    );
    expect(job).toMatchObject({ phase: 'paused', resumePhase: 'verifying' });
    expect(job.error).toBeUndefined();
  });

  it('reads twice before adding a missing track again', async () => {
    const { deps, target } = newTarget(smallBatches());
    const read = target.getEntries.bind(target);
    vi.spyOn(target, 'getEntries').mockImplementationOnce(async (...args) => ({
      ...(await read(...args)),
      items: [],
    }));
    const done = await run(newJob(), deps);

    expect(done).toMatchObject({ phase: 'completed', verifyReread: true });
    expect(done.verifyRetried).toBeUndefined();
    expect(idsOf(target, done.target.playlistId!)).toEqual(EXPECTED);
  });
});

describe('create new next to a same-name playlist (D17)', () => {
  const chosen = { resolvedBy: 'user' } as const;
  const old = [extra('spotify', 1), extra('spotify', 1)];

  it.each([false, true])('leaves the old one alone (lost reply: %s)', async (lost) => {
    const error = providerError('timeout');
    const failures: FakeProviderOptions['failures'] = lost
      ? [{ method: 'createPlaylist', times: 1, when: 'after', error }]
      : [];
    const { deps, target } = newTarget({
      existing: old,
      targetOpts: {
        playlists: [{ playlist: playlist('spotify', 'tgt'), entries: old }],
        failures,
      },
    });
    let job = await run(newJob(chosen, { removeDuplicates: true }), deps);
    if (lost) job = await run(resume(job), deps);

    expect(job.phase).toBe('completed');
    expect(job.target.playlistId).not.toBe('tgt');
    expect(await playlistsNamed(target)).toHaveLength(2);
    expect(idsOf(target, 'tgt')).toEqual(['x1', 'x1']);
  });

  it('still leaves it alone when the new one is deleted', async () => {
    const { deps, target } = newTarget({ existing: old });
    vi.spyOn(target, 'getEntries').mockImplementationOnce(async (id) => {
      destroy(target, id);
      throw providerError('not_found');
    });
    const job = await run(newJob(chosen, { removeDuplicates: true }), deps);

    expect(job).toMatchObject({ phase: 'completed', notFoundRestarted: true });
    expect(job.target.playlistId).not.toBe('tgt');
    expect(idsOf(target, 'tgt')).toEqual(['x1', 'x1']);
  });
});

describe('YouTube Data API quota', () => {
  const quotaRun = (unitsUsed: number) => {
    const cfg = setup({
      provider: 'youtube-music',
      source: sources(4),
      catalog: catalog(4, 'youtube-music'),
      existing: [],
      targetOpts: {
        capabilities: { maxAddBatch: 1 },
        playlists: [{ playlist: playlist('youtube-music', 'tgt'), entries: [] }],
      },
    });
    const job: SyncJob = {
      ...ytJob(),
      ytBackend: 'data-api',
      quota: { day: pacificDay(NOW), unitsUsed },
    };
    return { ...cfg, job };
  };

  it('waits for the next day, then continues', async () => {
    const { deps, target, clock, job } = quotaRun(9400);
    const waiting = await run(job, deps);
    const resumeAt = nextPacificMidnight(NOW) + 60_000;

    expect(waiting).toMatchObject({ phase: 'waiting_quota', resumePhase: 'adding', resumeAt });
    expect(callsTo(target, 'addTracks')).toHaveLength(2);
    expect(waiting.quota?.unitsUsed).toBe(9500);
    expect(isWaitingUntil(waiting, NOW)).toBe(true);
    expect(isWaitingUntil(waiting, resumeAt)).toBe(false);

    clock.now = resumeAt + 1;
    const done = await run(resumeJob(waiting, clock.now, { afterRestart: false }), deps);

    expect(done.phase).toBe('completed');
    expect(done.quota).toEqual({ day: pacificDay(clock.now), unitsUsed: 100 });
    expect(idsOf(target, 'tgt')).toHaveLength(4);
  });

  it('charges for creating a playlist and for each removal', async () => {
    const all = catalog(2, 'youtube-music');
    const cfg = setup({
      provider: 'youtube-music',
      source: sources(2),
      catalog: all,
      targetOpts: { capabilities: { maxAddBatch: 1, maxRemoveBatch: 1 } },
    });
    const created = await run({ ...ytJob(), ytBackend: 'data-api' }, cfg.deps);
    expect(created.quota?.unitsUsed).toBe(150);

    const dup = setup({
      provider: 'youtube-music',
      source: sources(2),
      catalog: all,
      existing: [...all, all[0]!],
    });
    const job = ytJob({}, { removeDuplicates: true });
    const removed = await run({ ...job, ytBackend: 'data-api' }, dup.deps);
    expect(removed.quota?.unitsUsed).toBe(50);
  });
});

describe('error reactions', () => {
  const failing = (code: SyncErrorCode, ms?: number) =>
    newTarget(
      smallBatches([{ method: 'addTracks', times: 1, error: providerError(code, 'spotify', ms) }]),
    );

  it.each([
    ['quota_exceeded', 5000, 'waiting_quota', NOW + 5000],
    ['quota_exceeded', undefined, 'waiting_quota', NOW + 3_600_000],
    ['rate_limited', 90_000, 'paused', NOW + 90_000],
    ['rate_limited', 1000, 'paused', undefined],
    ['upstream_error', undefined, 'paused', undefined],
    ['auth_expired', undefined, 'needs_auth', undefined],
    ['auth_invalid', undefined, 'needs_auth', undefined],
    ['cookie_invalid', undefined, 'needs_auth', undefined],
    ['backend_unavailable', undefined, 'failed', undefined],
    ['invalid_input', undefined, 'failed', undefined],
  ] as const)('%s (%s) → %s', async (code, ms, phase, resumeAt) => {
    const { deps } = failing(code, ms);
    const job = await run(newJob(), deps);

    expect(job).toMatchObject({ phase, resumePhase: 'adding', error: { code } });
    expect(job.resumeAt).toBe(resumeAt);
  });

  it('waits until Pacific midnight for YouTube without Retry-After', async () => {
    const error = providerError('quota_exceeded', 'youtube-music');
    const { deps } = newTarget({
      provider: 'youtube-music',
      targetOpts: { failures: [{ method: 'createPlaylist', times: 1, error }] },
    });
    const job = await run(ytJob(), deps);
    expect(job.resumeAt).toBe(nextPacificMidnight(NOW) + 60_000);
  });

  it('explains the Spotify allowlist', async () => {
    const { deps } = failing('forbidden');
    const job = await run(newJob(), deps);
    expect(job.phase).toBe('failed');
    expect(job.error?.message).toBe(
      "Your Spotify account isn't on this app's allowlist (Spotify Personal tier allows 5 users)",
    );
  });

  it('shows a network error as offline', async () => {
    const { deps } = failing('network');
    const job = await run(newJob(), deps);
    expect(job.phase).toBe('paused');
    expect(getJobProgress(job).runState).toBe('pausedOffline');
  });

  it('counts the YouTube playlist as it is after the removals', async () => {
    const big = range(4998).map((i) => extra('youtube-music', i));
    const { deps, target } = setup({
      provider: 'youtube-music',
      source: sources(2),
      catalog: catalog(2, 'youtube-music'),
      existing: [...big, big[0]!, big[1]!],
    });
    const job = await run(ytJob({}, { removeDuplicates: true }), deps);

    expect(job.phase).toBe('completed');
    expect(idsOf(target, 'tgt')).toHaveLength(5000);
  });

  it('refuses a YouTube playlist above 5,000 tracks', async () => {
    const big = range(4999).map((i) => extra('youtube-music', i));
    const { deps, target } = setup({
      provider: 'youtube-music',
      source: sources(2),
      catalog: catalog(2, 'youtube-music'),
      existing: big,
    });
    const job = await run(ytJob(), deps);

    expect(job).toMatchObject({ phase: 'failed', resumePhase: 'adding' });
    expect(job.error).toMatchObject({
      code: 'invalid_input',
      message: 'YouTube playlists hold at most 5,000 tracks',
    });
    expect(callsTo(target, 'addTracks')).toHaveLength(0);
  });
});

describe('deleted target', () => {
  const deleteOnAdd = (target: FakeProvider, times: number) => {
    const spy = vi.spyOn(target, 'addTracks');
    for (const _ of range(times)) {
      spy.mockImplementationOnce(async (id) => {
        destroy(target, id);
        throw providerError('not_found');
      });
    }
  };

  it('resolves the target again and creates a new one', async () => {
    const { deps, target } = newTarget(smallBatches());
    deleteOnAdd(target, 1);
    const job = await run(newJob(), deps);

    expect(job).toMatchObject({ phase: 'completed', notFoundRestarted: true });
    expect(callsTo(target, 'createPlaylist')).toHaveLength(2);
    expect(idsOf(target, job.target.playlistId!)).toEqual(EXPECTED);
    expect(await createLinksRepo(deps.store).list()).toHaveLength(1);
  });

  it('fails the second time, and a retry starts over', async () => {
    const { deps, target } = newTarget(smallBatches());
    deleteOnAdd(target, 2);
    const job = await run(newJob(), deps);
    expect(job).toMatchObject({ phase: 'failed', error: { code: 'not_found' } });

    const done = await run(resume(job), deps);
    expect(done.phase).toBe('completed');
  });
});

describe('deleted playlist that the user chose', () => {
  const chosen = { playlistId: 'tgt', create: false, resolvedBy: 'user' } as const;
  /** `tgt`, chosen, beside a same-name playlist that the source is also linked to. */
  async function chosenSetup(entries: Track[] = []) {
    const s = setup({
      source: sources(7),
      catalog: catalog(7),
      targetOpts: {
        capabilities: { maxAddBatch: 2 },
        removeSemantics: 'all-occurrences',
        playlists: [
          { playlist: playlist('spotify', 'tgt'), entries },
          { playlist: playlist('spotify', 'other'), entries: [] },
        ],
      },
    });
    await createLinksRepo(s.deps.store).upsert({
      source: { provider: 'apple-music', playlistId: 'src' },
      target: { provider: 'spotify', playlistId: 'other' },
      name: 'Mix',
    });
    return s;
  }
  const expectUntouched = (target: FakeProvider) => {
    expect(callsTo(target, 'createPlaylist')).toHaveLength(0);
    expect(callsTo(target, 'findPlaylistsByName')).toHaveLength(0);
    expect(idsOf(target, 'other')).toEqual([]);
    for (const method of ['addTracks', 'removeEntries']) {
      for (const { args } of callsTo(target, method)) expect(args[0]).toBe('tgt');
    }
  };
  const lone = extra('spotify', 0);

  it.each(['resolving_target', 'reading_target', 'removing', 'adding', 'verifying'] as const)(
    'fails in %s, and so does a retry',
    async (phase) => {
      const { deps, target } = await chosenSetup([lone, lone]);
      const job = newJob(chosen, { removeDuplicates: true });
      const { after } = await stepUntil(job, deps, (j) => j.phase === phase);
      destroy(target, 'tgt');

      const failed = await run(after, deps);
      expect(failed).toMatchObject({
        phase: 'failed',
        resumePhase: phase,
        error: { code: 'not_found' },
        target: chosen,
      });

      const again = await run(resume(failed), deps);
      expect(again).toMatchObject({
        phase: 'failed',
        error: { code: 'not_found' },
        target: chosen,
      });
      expectUntouched(target);
    },
  );

  it('fails when it disappears during an add', async () => {
    const { deps, target } = await chosenSetup();
    const add = target.addTracks.bind(target);
    vi.spyOn(target, 'addTracks')
      .mockImplementationOnce(add)
      .mockImplementationOnce(async (id) => {
        destroy(target, id);
        throw providerError('not_found');
      });
    const failed = await run(newJob(chosen), deps);

    expect(failed).toMatchObject({ phase: 'failed', resumePhase: 'adding', target: chosen });
    expect(failed.notFoundRestarted).toBeUndefined();
    expectUntouched(target);
  });

  it('uses the same playlist when a retry finds it again', async () => {
    const { deps, target } = await chosenSetup();
    vi.spyOn(target, 'getPlaylist').mockRejectedValueOnce(providerError('not_found'));
    const failed = await run(newJob(chosen), deps);
    expect(failed).toMatchObject({ phase: 'failed', error: { code: 'not_found' } });

    const done = await run(resume(failed), deps);
    expect(done).toMatchObject({ phase: 'completed', target: chosen });
    expect(idsOf(target, 'tgt')).toHaveLength(7);
    expectUntouched(target);
  });

  it('finishes a cancel that was restoring tracks', async () => {
    const { deps, target } = await chosenSetup([lone, lone]);
    const job = newJob(chosen, { removeDuplicates: true });
    const { after } = await stepUntil(job, deps, (j) => j.removeCursor > 0);
    destroy(target, 'tgt');

    const failed = await run(after, deps);
    expect(failed).toMatchObject({ phase: 'failed', pendingReinserts: [{ trackId: 'x0' }] });

    const cancelled = await run(await cancelJob(failed, deps), deps);
    expect(cancelled.phase).toBe('cancelled');
    expectUntouched(target);
  });
});

describe('not_found while the playlist is still there', () => {
  it('keeps the pending reinsert, and a retry restores the track', async () => {
    const all = catalog(1);
    const lone = extra('spotify', 0);
    const error = providerError('not_found');
    const { deps, target } = setup({
      source: sources(1),
      catalog: all,
      existing: [lone, lone],
      targetOpts: {
        removeSemantics: 'all-occurrences',
        playlists: [{ playlist: playlist('spotify', 'tgt'), entries: [lone, lone] }],
        failures: [{ method: 'addTracks', times: 1, error }],
      },
    });
    const failed = await run(newJob({}, { removeDuplicates: true }), deps);

    expect(failed).toMatchObject({
      phase: 'failed',
      resumePhase: 'removing',
      error: { code: 'not_found' },
      target: { playlistId: 'tgt' },
      pendingReinserts: [{ trackId: 'x0', position: 0 }],
    });
    expect(failed.linkId).toBeDefined();
    expect(failed.notFoundRestarted).toBeUndefined();

    const done = await run(resume(failed), deps);

    expect(done.phase).toBe('completed');
    expect(idsOf(target, 'tgt')).toEqual(['x0', 't0']);
  });

  it('handles a failing confirmation as its own error', async () => {
    const { deps } = newTarget(
      smallBatches([
        { method: 'addTracks', times: 1, error: providerError('not_found') },
        { method: 'getPlaylist', times: 1, error: providerError('network') },
      ]),
    );
    const job = await run(newJob(), deps);
    expect(job).toMatchObject({ phase: 'paused', resumePhase: 'adding' });
    expect(job.error?.code).toBe('network');
    expect(job.linkId).toBeDefined();
  });
});

describe('YouTube backend switch', () => {
  const switchRun = (canSwitch: boolean, code: SyncErrorCode, when: 'before' | 'after') => {
    const error = providerError(code, 'youtube-music');
    const cfg = setup({
      provider: 'youtube-music',
      source: sources(7),
      catalog: catalog(7, 'youtube-music'),
      existing: [],
      targetOpts: {
        capabilities: { maxAddBatch: 2 },
        playlists: [{ playlist: playlist('youtube-music', 'tgt'), entries: [] }],
        failures: [{ method: 'addTracks', times: 2, when, error }],
      },
    });
    const dataApi = new FakeProvider({
      id: 'youtube-music',
      playlists: [{ playlist: playlist('youtube-music', 'tgt'), entries: [] }],
    });
    const deps: EngineDeps = {
      ...cfg.deps,
      getProvider: (id, opts) =>
        opts?.ytBackend === 'data-api' ? dataApi : cfg.deps.getProvider(id),
      canSwitchToDataApi: async () => canSwitch,
    };
    return { ...cfg, deps, dataApi };
  };

  it('switches after two failures', async () => {
    const { deps, dataApi, events } = switchRun(true, 'cookie_invalid', 'before');
    const job = await run(ytJob(), deps);

    expect(job).toMatchObject({ phase: 'completed', ytBackend: 'data-api' });
    expect(job.consecutiveBackendFailures).toBe(0);
    expect(events[0]).toEqual({ type: 'backend_switched', jobId: 'job', to: 'data-api' });
    expect(idsOf(dataApi, 'tgt')).toEqual(EXPECTED);
  });

  it('asks to reconnect when it cannot switch', async () => {
    const { deps } = switchRun(false, 'cookie_invalid', 'before');
    const job = await run(ytJob(), deps);
    expect(job).toMatchObject({ phase: 'needs_auth', error: { code: 'cookie_invalid' } });
  });

  it('does not resend a write that may have been applied (D25)', async () => {
    const { deps, target } = switchRun(false, 'backend_unavailable', 'after');
    const job = await run(ytJob(), deps);
    const done = job.phase === 'completed' ? job : await run(resume(job), deps);

    expect(done.phase).toBe('completed');
    expect(idsOf(target, 'tgt')).toEqual(EXPECTED);
  });

  it('switches while the playlist is still to be created', async () => {
    const error = providerError('cookie_invalid', 'youtube-music');
    const cfg = newTarget({
      provider: 'youtube-music',
      catalog: catalog(7, 'youtube-music'),
      targetOpts: { failures: [{ method: 'createPlaylist', times: 2, error }] },
    });
    const job = await run(ytJob(), { ...cfg.deps, canSwitchToDataApi: async () => true });

    expect(job).toMatchObject({ phase: 'completed', ytBackend: 'data-api' });
    expect(idsOf(cfg.target, job.target.playlistId!)).toEqual(EXPECTED);
  });
});

describe('pause, resume and cancel', () => {
  it('pauses and resumes an active job only', () => {
    const job = newJob();
    const stopped = pauseJob(job, NOW);
    expect(stopped).toMatchObject({ phase: 'paused', resumePhase: 'resolving_target' });
    expect(pauseJob(stopped, NOW)).toBe(stopped);
    expect(resume(stopped)).toMatchObject({ phase: 'resolving_target' });
    expect(resume(job)).toBe(job);
    const done: SyncJob = { ...job, phase: 'completed' };
    expect(resume(done, true)).toBe(done);
  });

  it('stays in a write phase while there is no playlist to read', () => {
    for (const phase of ['removing', 'adding'] as const) {
      expect(resume({ ...newJob(), phase }, true).phase).toBe(phase);
    }
  });

  it('restores before cancelling whenever reinserts are pending, also in review', async () => {
    const { deps, target, job } = reinsertRun();
    const planned = await stepUntil(job, deps, (j) => j.phase === 'removing');
    const stored: SyncJob = { ...planned.after, phase: 'awaiting_review' };
    const cancelling = await cancelJob(stored, deps);
    expect(cancelling).toMatchObject({ phase: 'reading_target', cancelRequested: true });
    expect((await run(cancelling, deps)).phase).toBe('cancelled');
    expect(idsOf(target, 'tgt')).toEqual(['t0', 'x0', 't1', 'x0']);
    expect(callsTo(target, 'removeEntries')).toHaveLength(0);
  });

  it('forgets earlier backend failures on resume', () => {
    const stopped: SyncJob = {
      ...newJob(),
      phase: 'needs_auth',
      resumePhase: 'matching',
      consecutiveBackendFailures: 2,
    };
    expect(resume(stopped).consecutiveBackendFailures).toBe(0);
  });

  it('cancels at once when nothing can be missing', async () => {
    const { deps, events } = newTarget();
    const job = await cancelJob(newJob(), deps);

    expect(job.phase).toBe('cancelled');
    expect(await createJobsRepo(deps.store).get('job')).toEqual(job);
    expect(await createHistoryRepo(deps.store).list()).toMatchObject([{ outcome: 'cancelled' }]);
    expect(events).toEqual([{ type: 'job_finished', jobId: 'job', outcome: 'cancelled' }]);
    expect(await cancelJob(job, deps)).toBe(job);
  });
});

describe('counts for the summary', () => {
  const zeros = { notFound: 0, skipped: 0, sameSong: 0, notAdded: 0, duplicatesRemoved: 0 };

  it('counts a batch whose reply was lost, and a track that was there before', async () => {
    const error = providerError('timeout');
    const failures: FakeProviderOptions['failures'] = [
      { method: 'addTracks', times: 1, skip: 1, when: 'after', error },
    ];
    const { deps, target } = newTarget({
      existing: [catalog(7)[0]!],
      targetOpts: {
        capabilities: { maxAddBatch: 2 },
        playlists: [{ playlist: playlist('spotify', 'tgt'), entries: [catalog(7)[0]!] }],
        failures,
      },
    });
    const stopped = await run(newJob(), deps);
    expect(stopped.phase).toBe('paused');
    const done = await run(resume(stopped), deps);

    expect(idsOf(target, 'tgt')).toHaveLength(7);
    expect(summarizeJob(done)).toEqual({ ...zeros, added: 6, alreadyPresent: 1 });
    expect(await createHistoryRepo(deps.store).list()).toMatchObject([
      { stats: { added: 6 }, alreadyPresent: 1 },
    ]);
  });

  it('counts every removed copy, although one call removes them all', async () => {
    const lone = extra('spotify', 0);
    const existing = [lone, lone, lone];
    const { deps } = setup({
      source: sources(1),
      catalog: catalog(1),
      existing,
      targetOpts: {
        removeSemantics: 'all-occurrences',
        playlists: [{ playlist: playlist('spotify', 'tgt'), entries: existing }],
      },
    });
    const done = await run(newJob({}, { removeDuplicates: true }), deps);

    expect(summarizeJob(done)).toEqual({
      ...zeros,
      added: 1,
      alreadyPresent: 0,
      duplicatesRemoved: 2,
    });
  });

  it('does not count tracks added to a playlist that was then deleted', async () => {
    const { deps, target } = newTarget(smallBatches());
    const add = target.addTracks.bind(target);
    vi.spyOn(target, 'addTracks')
      .mockImplementationOnce(add)
      .mockImplementationOnce(async (id) => {
        destroy(target, id);
        throw providerError('not_found');
      });
    const done = await run(newJob(), deps);

    expect(done.notFoundRestarted).toBe(true);
    expect(summarizeJob(done)).toEqual({ ...zeros, added: 7, alreadyPresent: 0 });
  });

  it('keeps its own tracks as added when the same playlist is wrongly reported gone', async () => {
    const { deps, target } = newTarget(smallBatches());
    const add = target.addTracks.bind(target);
    vi.spyOn(target, 'addTracks')
      .mockImplementationOnce(add)
      .mockRejectedValueOnce(providerError('not_found'));
    vi.spyOn(target, 'getPlaylist').mockRejectedValueOnce(providerError('not_found'));
    const done = await run(newJob(), deps);

    expect(done.notFoundRestarted).toBe(true);
    expect(await playlistsNamed(target)).toHaveLength(1);
    expect(summarizeJob(done)).toEqual({ ...zeros, added: 7, alreadyPresent: 0 });
  });

  it('counts two source tracks that match one song once', async () => {
    const { deps } = setup({
      source: [...sources(2), { ...track('apple-music', 'again', 0), isrc: undefined }],
      catalog: catalog(2),
    });
    const done = await run(newJob(), deps);

    expect(summarizeJob(done)).toEqual({ ...zeros, added: 2, alreadyPresent: 0, sameSong: 1 });
  });

  it('tells apart tracks that never arrived', async () => {
    const { deps, target } = newTarget(smallBatches());
    vi.spyOn(target, 'addTracks').mockImplementation(async () => ({}));
    const done = await run(newJob(), deps);

    expect(done.phase).toBe('completed');
    expect(summarizeJob(done)).toEqual({ ...zeros, added: 0, alreadyPresent: 0, notAdded: 7 });
  });

  it('keeps the old counting for a job planned without the new fields', async () => {
    const { deps } = newTarget(smallBatches());
    const { after } = await stepUntil(newJob(), deps, (j) => j.addCursor === 4);
    const { plannedAdds, targetSizeBefore, countedTargetId, ...old } = after;
    const done = await run(resume(old, true), deps);

    expect(done.phase).toBe('completed');
    expect(done.plannedAdds).toBeUndefined();
    expect(summarizeJob(done)).toMatchObject({ sameSong: 0, notAdded: 0 });
  });
});

// Randomized: a Spotify-like target, with one or more interruptions anywhere.

/** mulberry32 */
function random(seed: number) {
  let a = seed;
  return (below: number) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) % below) as number;
  };
}

function scenario(seed: number) {
  const rand = random(seed);
  const all = catalog(8);
  const extras = range(3).map((i) => extra('spotify', i));
  const pool = [...all, ...extras];
  const kind = (['existing', 'existing', 'existing', 'new', 'new-beside'] as const)[rand(5)]!;
  const existing =
    kind === 'new' ? [] : range(1 + rand(12)).map(() => pool[rand(3 + rand(pool.length - 2))]!);
  return {
    kind,
    existing,
    wanted: range(1 + rand(8)),
    removeDuplicates: rand(2) === 0,
    maxAddBatch: 1 + rand(3),
    maxRemoveBatch: 1 + rand(3),
    pageSize: 2 + rand(4),
  };
}

interface Fault {
  /** Index among all provider calls, or all store writes. */
  at: number;
  of: 'call' | 'write';
  when: 'before' | 'after';
  how: 'error' | 'abort' | 'kill';
  code: SyncErrorCode;
}

const CODES: SyncErrorCode[] = [
  'network',
  'timeout',
  'upstream_error',
  'rate_limited',
  'quota_exceeded',
  'auth_expired',
  'forbidden',
  'unknown',
  'not_found',
];

const METHODS = [
  'getPlaylist',
  'getEntries',
  'findPlaylistsByName',
  'createPlaylist',
  'addTracks',
  'removeEntries',
  'searchBatch',
] as const;

interface Choice {
  /** The provider call before which the chosen playlist is deleted. */
  deleteAt?: number;
}

/** With `choice`, the user chose `tgt`, and another playlist has the same name. */
async function runScenario(
  seed: number,
  faults: Fault[],
  cancel: boolean,
  stale: boolean,
  choice?: Choice,
) {
  const s = choice ? { ...scenario(seed), kind: 'existing' as const } : scenario(seed);
  const lag = random(seed + 3000);
  const time = { now: () => NOW };
  const { source, target, store, deps, clock } = setup({
    source: s.wanted.map((i) => track('apple-music', `a${i}`, i)),
    catalog: catalog(8),
    targetOpts: {
      capabilities: { maxAddBatch: s.maxAddBatch, maxRemoveBatch: s.maxRemoveBatch },
      pageSize: s.pageSize,
      removeSemantics: 'all-occurrences',
      staleReads: stale ? { now: () => time.now(), lagMs: () => lag(5000) } : undefined,
      playlists:
        s.kind === 'new'
          ? []
          : [
              { playlist: playlist('spotify', 'tgt'), entries: s.existing },
              ...(choice ? [{ playlist: playlist('spotify', 'other'), entries: [] }] : []),
            ],
    },
  });
  time.now = () => clock.now;
  let controller = new AbortController();
  let dead = false;
  let deleted = false;
  const counts = { call: 0, write: 0 };

  async function intercept<T>(of: Fault['of'], run: () => Promise<T>, method?: string): Promise<T> {
    // Time passes between calls.
    clock.now += 10;
    const n = counts[of]++;
    if (of === 'call' && n === choice?.deleteAt) {
      destroy(target, 'tgt');
      deleted = true;
    }
    const fault = faults.find((f) => f.of === of && f.at === n);
    if (dead) throw new Error('dead');
    if (!fault) return run();
    if (fault.when === 'after') await run();
    if (fault.how === 'kill') {
      dead = true;
      throw new Error('killed');
    }
    if (fault.how === 'abort') {
      controller.abort();
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    // Only where "gone" is a possible answer: a create or a name search cannot say that.
    const gone = method === 'createPlaylist' || method === 'findPlaylistsByName';
    throw providerError(gone && fault.code === 'not_found' ? 'unknown' : fault.code);
  }

  for (const fake of [source, target]) {
    for (const method of METHODS) {
      const original = (fake[method] as (...args: unknown[]) => Promise<unknown>).bind(fake);
      Object.assign(fake, {
        [method]: (...args: unknown[]) => intercept('call', () => original(...args), method),
      });
    }
  }
  const set = store.set.bind(store);
  store.set = (key, value) => intercept('write', () => set(key, value));
  const sleep = deps.sleep!;
  deps.sleep = (ms, signal) => intercept('call', () => sleep(ms, signal));

  const initial = newJob(
    choice
      ? { playlistId: 'tgt', create: false, resolvedBy: 'user' }
      : s.kind === 'new-beside'
        ? { resolvedBy: 'user' }
        : {},
    { removeDuplicates: s.removeDuplicates },
  );
  let job = initial;
  let cancelled = false;
  let failures = 0;
  for (let turn = 0; job.phase !== 'completed' && job.phase !== 'cancelled'; turn++) {
    if (turn > 30) throw new Error(`stuck in ${job.phase}: ${job.error?.message}`);
    try {
      controller = new AbortController();
      if (turn > 0) {
        if (cancel && !cancelled) {
          job = await cancelJob(job, deps);
          cancelled = true;
        } else job = resumeJob(job, clock.now, { afterRestart: true });
      }
      job = await run(job, deps, controller.signal);
      // A deleted playlist never completes: stop after one retry.
      if (deleted && job.phase === 'failed' && ++failures === 2) break;
    } catch (e) {
      // A killed app starts again from what it had stored.
      if (!dead) throw e;
      dead = false;
      job = (await createJobsRepo(store).get('job')) ?? initial;
    }
  }
  // What `check` reads must not be interrupted.
  const total = { ...counts };
  faults = [];
  dead = false;
  clock.now += 60_000;
  return { s, job, target, deleted, counts: total };
}

/** Only `tgt` is ever written to, whatever happens to it. */
function checkChosen({ job, target, deleted }: Awaited<ReturnType<typeof runScenario>>) {
  expect(callsTo(target, 'createPlaylist')).toHaveLength(0);
  for (const method of ['addTracks', 'removeEntries']) {
    for (const { args } of callsTo(target, method)) expect(args[0]).toBe('tgt');
  }
  expect(idsOf(target, 'other')).toEqual([]);
  expect(job.target).toMatchObject({ playlistId: 'tgt', resolvedBy: 'user', create: false });
  if (!deleted) expect(['completed', 'cancelled']).toContain(job.phase);
}

async function check({ s, job, target }: Awaited<ReturnType<typeof runScenario>>) {
  const count = (ids: string[], id: string) => ids.filter((other) => other === id).length;
  const before = s.existing.map((t) => t.id);
  const wanted = s.wanted.map((i) => `t${i}`);
  const named = await playlistsNamed(target);

  if (s.kind === 'new-beside') {
    expect(idsOf(target, 'tgt')).toEqual(before);
    expect(named.length).toBeLessThanOrEqual(2);
  } else expect(named.length).toBeLessThanOrEqual(1);
  if (job.phase === 'completed') expect(job.target.playlistId).toBeDefined();
  if (!job.target.playlistId) return;

  const original = s.kind === 'existing' ? before : [];
  const after = idsOf(target, job.target.playlistId);
  for (const id of new Set([...original, ...wanted, ...after])) {
    const had = count(original, id);
    const has = count(after, id);
    if (job.phase === 'completed') {
      const planned = had === 0 ? Number(wanted.includes(id)) : s.removeDuplicates ? 1 : had;
      expect([id, has]).toEqual([id, planned]);
    } else {
      // Cancelled: nothing lost, nothing twice.
      if (had > 0) expect(has).toBeGreaterThanOrEqual(1);
      expect(has).toBeLessThanOrEqual(Math.max(had, 1));
    }
  }

  const put = after.filter((id) => !original.includes(id)).length;
  if (job.phase !== 'completed') {
    // Cancelled without another read: a write whose reply was lost is not counted.
    expect(job.stats.added).toBeLessThanOrEqual(put);
    return;
  }
  expect(summarizeJob(job)).toEqual({
    added: put,
    alreadyPresent: wanted.filter((id) => original.includes(id)).length,
    notFound: 0,
    skipped: 0,
    sameSong: 0,
    notAdded: 0,
    duplicatesRemoved: original.length + put - after.length,
  });
}

async function attempt(seed: number, faults: Fault[], cancel: boolean, stale: boolean) {
  try {
    await check(await runScenario(seed, faults, cancel, stale));
  } catch (e) {
    const detail = JSON.stringify({ seed, cancel, stale, faults, scenario: scenario(seed).kind });
    throw new Error(`failed with ${detail}`, { cause: e });
  }
}

describe.each([false, true])('randomized, chosen playlist (stale reads: %s)', (stale) => {
  it.each(range(60))('deleted at every point (seed %i)', async (seed) => {
    const rand = random(seed + 4000);
    const clean = await runScenario(seed, [], false, stale, {});
    checkChosen(clean);
    for (let deleteAt = 0; deleteAt < clean.counts.call; deleteAt++) {
      // Alone, then with an interruption somewhere and perhaps a cancel.
      const fault: Fault = {
        of: 'call',
        at: rand(clean.counts.call * 2),
        when: (['before', 'after'] as const)[rand(2)]!,
        how: (['error', 'abort', 'kill'] as const)[rand(3)]!,
        code: CODES[rand(CODES.length)]!,
      };
      for (const faults of [[], [fault]]) {
        const cancel = faults.length > 0 && rand(2) === 0;
        try {
          checkChosen(await runScenario(seed, faults, cancel, stale, { deleteAt }));
        } catch (e) {
          const detail = JSON.stringify({ seed, cancel, stale, faults, deleteAt });
          throw new Error(`failed with ${detail}`, { cause: e });
        }
      }
    }
  });
});

describe.each([false, true])('randomized interruptions (stale reads: %s)', (stale) => {
  const SEEDS = range(60);

  it.each(SEEDS)('one interruption at every point (seed %i)', async (seed) => {
    const rand = random(seed + 1000);
    const clean = await runScenario(seed, [], false, stale);
    await check(clean);
    for (const of of ['call', 'write'] as const) {
      for (let at = 0; at < clean.counts[of]; at++) {
        for (const when of ['before', 'after'] as const) {
          // A failing store is only meaningful as a kill.
          const hows = of === 'call' ? (['error', 'abort', 'kill'] as const) : (['kill'] as const);
          for (const how of hows) {
            const fault: Fault = { of, at, when, how, code: CODES[rand(CODES.length)]! };
            await attempt(seed, [fault], rand(4) === 0, stale);
          }
        }
      }
    }
  });

  it.each(SEEDS)('several interruptions (seed %i)', async (seed) => {
    const rand = random(seed + 2000);
    const { counts } = await runScenario(seed, [], false, stale);
    for (const _ of range(60)) {
      const faults: Fault[] = range(2 + rand(3)).map(() => ({
        of: 'call',
        // Later calls only happen because of earlier faults.
        at: rand(counts.call * 2),
        when: (['before', 'after'] as const)[rand(2)]!,
        how: (['error', 'abort', 'kill'] as const)[rand(3)]!,
        code: CODES[rand(CODES.length)]!,
      }));
      await attempt(seed, faults, rand(4) === 0, stale);
    }
  });
});
