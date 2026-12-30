import { describe, expect, it, vi } from 'vitest';
import { ProviderError } from '../errors';
import type { Playlist, ProviderId, Track } from '../model';
import { FakeProvider, type FakeProviderOptions } from '../providers/fake';
import type { TrackQuery } from '../providers/types';
import { createMatchCacheStore } from '../storage/matchCache';
import { MemoryStore } from '../storage/memory';
import { createJobsRepo, createLinksRepo } from '../storage/repos';
import { confirmReview, runJob, step } from './engine';
import { createJob, findExistingTarget, isRunnable } from './job';
import { needsReviewCount } from './plan';
import { getJobProgress } from './progress';
import type { ReviewDecision } from './review';
import type { EngineDeps, SyncJob, SyncOptions, SyncPhase, SyncTarget } from './types';

const NOW = 1_700_000_000_000;

const track = (provider: ProviderId, id: string, n: number, extra?: Partial<Track>): Track => ({
  id,
  provider,
  title: `Song number ${n}`,
  artists: [`Artist ${n}`],
  durationMs: 200_000,
  isrc: `ISRC${String(n).padStart(8, '0')}`,
  playable: true,
  ...extra,
});
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const sources = (n: number) => range(n).map((i) => track('apple-music', `a${i}`, i));
const catalog = (n: number) => range(n).map((i) => track('spotify', `s${i}`, i));
const localFile = (i: number): Track => ({
  id: `local-${i}`,
  provider: 'apple-music',
  title: 'Local file',
  artists: ['Unknown Artist'],
  playable: false,
});

const playlist = (provider: ProviderId, id: string, name = 'Mix'): Playlist => ({
  id,
  provider,
  name,
  isOwned: true,
});

interface Setup {
  source: Track[];
  catalog?: Track[];
  sourceOpts?: Partial<FakeProviderOptions>;
  targetOpts?: Partial<FakeProviderOptions>;
}

function setup(cfg: Setup) {
  const source = new FakeProvider({
    id: 'apple-music',
    playlists: [{ playlist: playlist('apple-music', 'src'), entries: cfg.source }],
    ...cfg.sourceOpts,
  });
  const target = new FakeProvider({ id: 'spotify', catalog: cfg.catalog, ...cfg.targetOpts });
  return { source, target, ...makeDeps([source, target]) };
}

function makeDeps(providers: FakeProvider[], store = new MemoryStore()) {
  const deps: EngineDeps = {
    getProvider: (id) => providers.find((p) => p.id === id)!,
    store,
    matchCache: createMatchCacheStore(store),
    now: () => NOW,
    sleep: async () => {},
    canSwitchToDataApi: async () => false,
  };
  return { store, deps };
}

function newJob(
  target: Partial<SyncTarget> = {},
  options: Partial<SyncOptions> = {},
  from: ProviderId = 'apple-music',
): SyncJob {
  return createJob({
    id: 'job',
    now: NOW,
    source: { provider: from, playlistId: 'src', name: 'Mix' },
    target: { provider: 'spotify', name: 'Mix', create: true, ...target },
    options: {
      reviewBeforeApply: true,
      aggressiveDedupe: false,
      removeDuplicates: false,
      ...options,
    },
  });
}

const run = (job: SyncJob, deps: EngineDeps, signal = new AbortController().signal) =>
  runJob(job, deps, { signal, onProgress: () => {} });

/** Runs `steps` steps, then aborts. */
function runFor(steps: number, job: SyncJob, deps: EngineDeps) {
  const controller = new AbortController();
  let done = 0;
  return runJob(job, deps, {
    signal: controller.signal,
    onProgress: () => {
      done += 1;
      if (done === steps) controller.abort();
    },
  });
}

const callsTo = (fake: FakeProvider, method: string) =>
  fake.calls.filter((c) => c.method === method);
const searchedKeys = (fake: FakeProvider) =>
  callsTo(fake, 'searchBatch').flatMap((c) => (c.args[0] as TrackQuery[]).map((q) => q.key));

/** The parts of the outcome that must not depend on how often the job was interrupted. */
function outcome(job: SyncJob) {
  const plan = job.plan!;
  return {
    phase: job.phase,
    sources: job.sourceTracks.map((t) => t.id),
    targets: job.targetEntries.map((e) => e.track.id),
    toAdd: plan.toAdd,
    toRemove: plan.toRemove,
    reinserts: plan.reinserts,
    pending: job.pendingReinserts,
    unmatched: plan.unmatched.map((m) => m.sourceTrackId),
    flagged: plan.flagged.map((m) => m.sourceTrackId),
    alreadyPresent: plan.alreadyPresent,
  };
}

const bigSource = () => {
  const tracks = sources(800);
  return [...tracks, ...tracks.slice(0, 3), localFile(1), localFile(2)];
};
const bigRun = () => setup({ source: bigSource(), catalog: catalog(780) });

describe('800-track run', () => {
  it('stops for review with a full plan', async () => {
    const { deps, target, source } = bigRun();
    const job = await run(newJob(), deps);

    expect(job.phase).toBe('awaiting_review');
    expect(job.target.create).toBe(true);
    expect(job.sourceTracks).toHaveLength(800);
    expect(Object.values(job.matches).filter((m) => m.reason === 'unplayable')).toHaveLength(2);
    expect(job.plan?.toAdd).toHaveLength(780);
    expect(needsReviewCount(job.plan!)).toBe(20);
    expect(callsTo(target, 'searchBatch')).toHaveLength(80);
    expect(job.stats.requests).toBe(source.calls.length + target.calls.length);
    expect(await createJobsRepo(deps.store).get('job')).toEqual(job);
  });

  it('goes straight to the writes without review', async () => {
    const { deps } = bigRun();
    const job = await run(newJob({}, { reviewBeforeApply: false }), deps);

    expect(job.phase).toBe('completed');
    expect(job.stats).toMatchObject({ added: 780, unmatched: 22 });
  });

  it('searches a cached uncertain match again unless it is already in the target', async () => {
    const setupRun = async (inTarget: boolean) => {
      const cfg = setup({
        source: sources(1),
        catalog: catalog(1),
        targetOpts: {
          playlists: [
            { playlist: playlist('spotify', 'tgt'), entries: inTarget ? catalog(1) : [] },
          ],
        },
      });
      const entry = { t: 's0', s: 0.75, m: 'fuzzy' as const, at: NOW };
      await cfg.deps.matchCache.save('apple-music', 'spotify', { a0: entry });
      const job = await run(newJob(), cfg.deps);
      return { job, searches: searchedKeys(cfg.target) };
    };

    const missing = await setupRun(false);
    expect(missing.searches).toEqual(['a0']);
    expect(missing.job.matches.a0?.target?.title).toBe('Song number 0');

    const present = await setupRun(true);
    expect(present.searches).toEqual([]);
    expect(present.job.plan?.alreadyPresent).toBe(1);
  });

  it('does not search cached tracks again', async () => {
    const { deps, target } = bigRun();
    const first = await run(newJob(), deps);
    target.calls = [];
    const second = await run(newJob(), deps);

    expect(searchedKeys(target)).toEqual(range(20).map((i) => `a${780 + i}`));
    expect(second.plan?.toAdd).toEqual(first.plan?.toAdd);
  });

  it('applies review decisions', async () => {
    const { deps } = bigRun();
    const job = await run(newJob(), deps);
    const picked = track('spotify', 'picked', 9999);
    const decisions: Record<string, ReviewDecision> = {
      a785: { kind: 'pick', track: picked },
    };
    for (const i of range(5)) decisions[`a${780 + i}`] = { kind: 'skip' };

    const next = await confirmReview(job, decisions, deps);

    expect(next).toMatchObject({ phase: 'removing', reviewDone: true });
    expect(next.plan?.toAdd).toHaveLength(781);
    expect(needsReviewCount(next.plan!)).toBe(14);
    const cache = await deps.matchCache.load('apple-music', 'spotify');
    expect(cache.a780).toEqual({ t: '', s: 0, m: 'manual', at: NOW });
    expect(cache.a785).toEqual({ t: 'picked', s: 1, m: 'manual', at: NOW });
    expect(await createJobsRepo(deps.store).get('job')).toEqual(next);
  });

  it('ignores confirmReview outside awaiting_review', async () => {
    const { deps } = bigRun();
    const job = newJob();
    expect(await confirmReview(job, {}, deps)).toBe(job);
  });
});

describe('unplayable entries', () => {
  it('keeps one match per entry', async () => {
    const local = range(4).map(localFile);
    const { deps } = setup({
      source: [local[0]!, ...sources(2), ...local.slice(1)],
      catalog: catalog(2),
    });
    const job = await run(newJob({}, { reviewBeforeApply: false }), deps);

    expect(job.plan?.unmatched.map((m) => m.sourceTrackId)).toEqual(local.map((t) => t.id));
    expect(job.plan?.sourceCount).toBe(2);
  });
});

/** Existing Spotify target with duplicates, so the plan has removals and reinserts. */
function updateRun() {
  const existing = catalog(12);
  return setup({
    source: [...sources(25), localFile(1), localFile(2)],
    catalog: catalog(23),
    sourceOpts: { pageSize: 10 },
    targetOpts: {
      pageSize: 5,
      removeSemantics: 'all-occurrences',
      playlists: [
        {
          playlist: playlist('spotify', 'tgt'),
          entries: [...existing, existing[0]!, existing[1]!],
        },
      ],
    },
  });
}
const updateJob = () => newJob({ create: false }, { removeDuplicates: true });

describe('resumability', () => {
  it('continues from the stored job after stopping at every step', async () => {
    const straight = updateRun();
    const expected = await run(updateJob(), straight.deps);
    expect(expected.phase).toBe('awaiting_review');
    expect(expected.plan?.reinserts).toHaveLength(2);

    const { deps, source, target } = updateRun();
    let job = await runFor(1, updateJob(), deps);
    while (job.phase === 'paused') {
      const stored = (await createJobsRepo(deps.store).get('job'))!;
      job = await runFor(1, { ...stored, phase: stored.resumePhase! }, deps);
    }

    expect(outcome(job)).toEqual(outcome(expected));
    expect(searchedKeys(target)).toEqual(searchedKeys(straight.target));
    expect(callsTo(source, 'getEntries')).toHaveLength(
      callsTo(straight.source, 'getEntries').length,
    );
    expect(callsTo(target, 'getEntries')).toHaveLength(
      callsTo(straight.target, 'getEntries').length,
    );
  });

  it('repeats nothing harmful when killed before any save', async () => {
    const straight = updateRun();
    let saves = 0;
    const expected = await runJob(updateJob(), straight.deps, {
      signal: new AbortController().signal,
      onProgress: () => {
        saves += 1;
      },
    });
    expect(saves).toBeGreaterThan(8);

    for (let killAt = 0; killAt < saves; killAt++) {
      const { deps, store } = updateRun();
      const set = store.set.bind(store);
      let jobWrites = 0;
      const spy = vi.spyOn(store, 'set').mockImplementation(async (key, value) => {
        if (key === 'job:job' && jobWrites++ === killAt) throw new Error('killed');
        await set(key, value);
      });
      await expect(run(updateJob(), deps)).rejects.toThrow('killed');
      spy.mockRestore();

      const stored = (await createJobsRepo(store).get('job')) ?? updateJob();
      expect(outcome(await run(stored, deps))).toEqual(outcome(expected));
      expect(await createLinksRepo(store).list()).toHaveLength(1);
    }
  });

  it('does not modify the job passed to step', async () => {
    const { deps } = updateRun();
    let job = updateJob();
    while (isRunnable(job)) {
      const before = structuredClone(job);
      const next = await step(job, deps, new AbortController().signal);
      expect(job).toEqual(before);
      job = next;
    }
  });
});

describe('pause', () => {
  const phases: SyncPhase[] = [
    'reading_source',
    'reading_target',
    'matching',
    'matching',
    'planning',
    'removing',
  ];

  it.each(phases.map((phase, i) => [i + 1, phase] as const))(
    'aborting after %i steps resumes at %s',
    async (steps, phase) => {
      const { deps } = setup({
        source: sources(15),
        catalog: catalog(15),
        targetOpts: { playlists: [{ playlist: playlist('spotify', 'tgt'), entries: [] }] },
      });
      const job = await runFor(steps, newJob({}, { reviewBeforeApply: false }), deps);

      expect(job).toMatchObject({ phase: 'paused', resumePhase: phase });
      expect(job.error).toBeUndefined();
      expect(await createJobsRepo(deps.store).get('job')).toEqual(job);
    },
  );

  it('pauses, not fails, when a call is cut off by the abort', async () => {
    const { deps, target } = setup({ source: sources(3) });
    const controller = new AbortController();
    vi.spyOn(target, 'searchBatch').mockImplementation(async () => {
      controller.abort();
      throw new TypeError('connection closed');
    });
    const job = await run(newJob(), deps, controller.signal);

    expect(job).toMatchObject({ phase: 'paused', resumePhase: 'matching' });
    expect(job.matchQueue).toHaveLength(3);
  });

  it('leaves a job that needs no work unchanged', async () => {
    const { deps } = setup({ source: [] });
    const job: SyncJob = { ...newJob(), phase: 'completed' };
    expect(await run(job, deps, AbortSignal.abort())).toBe(job);
  });

  it('keeps awaiting_review when aborted on the step that reaches it', async () => {
    const { deps } = setup({ source: sources(1) });
    const job = await runFor(4, newJob(), deps);
    expect(job.phase).toBe('awaiting_review');
  });

  it('pauses on a retryable provider error', async () => {
    const error = new ProviderError({ code: 'network', provider: 'apple-music', message: 'down' });
    const { deps } = setup({
      source: sources(1),
      sourceOpts: { failures: [{ method: 'getEntries', times: 1, error }] },
    });
    const job = await run(newJob(), deps);

    expect(job).toMatchObject({ phase: 'paused', resumePhase: 'reading_source' });
    expect(job.error?.code).toBe('network');
    expect(getJobProgress(job).phases.reading.total).toBeNull();
  });
});

describe('remaining keys', () => {
  it('searches them again in the next step', async () => {
    const { deps, target } = setup({ source: sources(12), catalog: catalog(12) });
    const search = target.searchBatch.bind(target);
    vi.spyOn(target, 'searchBatch').mockImplementationOnce(async (queries, signal) => {
      const { results } = await search(queries, signal);
      return { results: results.slice(0, -1), remaining: [queries.at(-1)!.key] };
    });
    const job = await run(newJob(), deps);

    expect(searchedKeys(target).slice(10)).toEqual(['a9', 'a10', 'a11']);
    expect(job.plan?.toAdd).toHaveLength(12);
  });
});

describe('target resolution', () => {
  const owned = (id: string, size: number) => ({
    playlist: playlist('spotify', id),
    entries: catalog(size),
  });
  const resolve = async (deps: EngineDeps, job = newJob()) =>
    step(job, deps, new AbortController().signal);
  const link = (deps: EngineDeps, targetId: string) =>
    createLinksRepo(deps.store).upsert({
      source: { provider: 'apple-music', playlistId: 'src' },
      target: { provider: 'spotify', playlistId: targetId },
      name: 'Mix',
    });

  it('uses an existing link', async () => {
    const { deps } = setup({
      source: [],
      targetOpts: { playlists: [owned('small', 1), owned('big', 3)] },
    });
    const saved = await link(deps, 'small');
    const job = await resolve(deps);

    expect(job.target).toMatchObject({ playlistId: 'small', resolvedBy: 'link', create: false });
    expect(job.linkId).toBe(saved.id);
    expect(job.phase).toBe('reading_source');
  });

  it('tries the next link when the first playlist is gone', async () => {
    const { deps } = setup({
      source: [],
      targetOpts: { playlists: [owned('big', 3), owned('live', 1)] },
    });
    // A dead link on either side, whatever order they are stored in.
    await link(deps, 'deleted');
    await link(deps, 'live');
    await link(deps, 'deleted2');
    const job = await resolve(deps);

    expect(job.target).toMatchObject({ playlistId: 'live', resolvedBy: 'link' });
  });

  it('falls back to the name when the linked playlist is gone', async () => {
    const { deps } = setup({ source: [], targetOpts: { playlists: [owned('other', 1)] } });
    await link(deps, 'deleted');
    const job = await resolve(deps);

    expect(job.target).toMatchObject({ playlistId: 'other', resolvedBy: 'name' });
  });

  it('prefers the bigger of two playlists with the same name', async () => {
    const { deps } = setup({
      source: [],
      targetOpts: { playlists: [owned('small', 1), owned('big', 3)] },
    });
    const job = await resolve(deps);

    expect(job.target).toMatchObject({ playlistId: 'big', resolvedBy: 'name' });
    expect(await createLinksRepo(deps.store).list()).toMatchObject([
      { id: job.linkId, targetName: 'Mix', options: job.options },
    ]);
  });

  it('counts an unknown trackCount as 0', async () => {
    const { byName } = await findExistingTarget({
      links: [],
      source: { provider: 'apple-music', playlistId: 'src', name: 'Mix' },
      target: {
        id: 'spotify',
        getPlaylist: () => Promise.reject(new Error('unused')),
        isInLibrary: () => Promise.reject(new Error('unused')),
        findPlaylistsByName: async () => [
          playlist('spotify', 'unknown'),
          { ...playlist('spotify', 'one'), trackCount: 1 },
        ],
      },
    });
    expect(byName.map((p) => p.id)).toEqual(['one', 'unknown']);
  });

  it('only notes same-name playlists when the user chose a new one', async () => {
    const { deps, target } = setup({ source: [], targetOpts: { playlists: [owned('tgt', 1)] } });
    const job = await resolve(deps, newJob({ resolvedBy: 'user' }));

    expect(job.target).toEqual({
      provider: 'spotify',
      name: 'Mix',
      create: true,
      resolvedBy: 'user',
      sameNameIds: ['tgt'],
    });
    expect(callsTo(target, 'findPlaylistsByName')).toHaveLength(1);
  });

  it('does not offer a linked playlist that was removed from the library', async () => {
    const { deps, target } = setup({
      source: [],
      targetOpts: { playlists: [owned('removed', 3), owned('kept', 1)] },
    });
    await link(deps, 'removed');
    target.unfollow('removed');
    const job = await resolve(deps);

    // Still readable, as on Spotify.
    await expect(target.getPlaylist({ provider: 'spotify', id: 'removed' })).resolves.toBeDefined();
    expect(job.target).toMatchObject({ playlistId: 'kept', resolvedBy: 'name' });
  });

  it('keeps the playlist chosen by the user', async () => {
    const make = () =>
      setup({ source: [], targetOpts: { playlists: [owned('small', 1), owned('big', 3)] } }).deps;
    const chosen = { playlistId: 'small', create: false, resolvedBy: 'user' } as const;
    expect((await resolve(make(), newJob(chosen))).target).toMatchObject(chosen);
  });

  it.each(['name lookup', 'link'])('never uses the source as its own target (%s)', async (via) => {
    const spotify = new FakeProvider({
      id: 'spotify',
      playlists: [{ playlist: playlist('spotify', 'src'), entries: catalog(2) }],
    });
    const { deps } = makeDeps([spotify]);
    if (via === 'link') {
      await createLinksRepo(deps.store).upsert({
        source: { provider: 'spotify', playlistId: 'src' },
        target: { provider: 'spotify', playlistId: 'src' },
        name: 'Mix',
      });
    }
    const job = await resolve(deps, newJob({}, {}, 'spotify'));

    expect(job.target.playlistId).toBeUndefined();
    expect(job.target.create).toBe(true);
  });

  it('copies within one service without searching', async () => {
    const tracks = catalog(130);
    const spotify = new FakeProvider({
      id: 'spotify',
      catalog: tracks,
      playlists: [
        {
          playlist: playlist('spotify', 'src'),
          entries: [...tracks, tracks[0]!, { ...localFile(1), provider: 'spotify' }],
        },
        { playlist: playlist('spotify', 'tgt', 'Other'), entries: tracks.slice(5, 7) },
      ],
    });
    const { deps } = makeDeps([spotify]);
    const chosen = { playlistId: 'tgt', create: false, resolvedBy: 'user' } as const;
    const job = await run(newJob(chosen, {}, 'spotify'), deps);

    expect(job.phase).toBe('completed');
    expect(callsTo(spotify, 'searchBatch')).toHaveLength(0);
    expect(job.stats.added).toBe(128);
    expect(job.plan?.alreadyPresent).toBe(2);
    expect(job.plan?.unmatched.map((m) => m.reason)).toEqual(['unplayable']);
    expect(spotify.entriesOf('tgt').map((e) => e.track.id)).toEqual(
      [...tracks.slice(5, 7), ...tracks.slice(0, 5), ...tracks.slice(7)].map((t) => t.id),
    );
  });

  it('fails when the user chose the source as its own target', async () => {
    const spotify = new FakeProvider({
      id: 'spotify',
      playlists: [{ playlist: playlist('spotify', 'src'), entries: catalog(2) }],
    });
    const { deps } = makeDeps([spotify]);
    const chosen = { playlistId: 'src', create: false, resolvedBy: 'user' } as const;
    const job = await runJob(newJob(chosen, {}, 'spotify'), deps, {
      signal: new AbortController().signal,
      onProgress: () => {},
    });

    expect(job).toMatchObject({ phase: 'failed', error: { code: 'invalid_input' } });
    expect(job.target).toMatchObject(chosen);
    expect(callsTo(spotify, 'createPlaylist')).toHaveLength(0);
    expect(callsTo(spotify, 'addTracks')).toHaveLength(0);
  });
});
