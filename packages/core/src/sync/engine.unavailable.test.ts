import { describe, expect, it } from 'vitest';
import type { Playlist, ProviderId, Track } from '../model';
import { FakeProvider } from '../providers/fake';
import type { TrackQuery } from '../providers/types';
import { createMatchCacheStore } from '../storage/matchCache';
import { MemoryStore } from '../storage/memory';
import { confirmReview, runJob } from './engine';
import { notFoundRows } from './export';
import { createJob } from './job';
import { getJobProgress } from './progress';
import { summarizeJob } from './summary';
import type { EngineDeps, SyncJob } from './types';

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

/** As the Spotify provider maps a local file: the id is its position, and it has no ISRC. */
const file = (position: number, n: number, extra?: Partial<Track>) =>
  track('spotify', `local:${position}`, n, { isrc: undefined, playable: false, ...extra });

const gone = (id: string, n: number, extra?: Partial<Track>) =>
  track('spotify', id, n, { playable: false, ...extra });

/** Close enough to `file(_, n)` to be matched, not close enough to be taken without asking. */
const uncertain = (provider: ProviderId, id: string, n: number) =>
  track(provider, id, n, { isrc: undefined, durationMs: 260_000 });

const playlist = (provider: ProviderId, id: string): Playlist => ({
  id,
  provider,
  name: id === 'src' ? 'Mix' : 'Other',
  isOwned: true,
});

interface Setup {
  source: Track[];
  catalog?: Track[];
  existing?: Track[];
  /** The target's service. Spotify by default, so that the copy is within one service. */
  to?: ProviderId;
  pageSize?: number;
}

function setup(cfg: Setup) {
  const to = cfg.to ?? 'spotify';
  const playlists = [{ playlist: playlist(to, 'tgt'), entries: cfg.existing ?? [] }];
  const src = { playlist: playlist('spotify', 'src'), entries: cfg.source };
  const spotify = new FakeProvider({
    id: 'spotify',
    pageSize: cfg.pageSize,
    catalog: cfg.catalog,
    playlists: to === 'spotify' ? [src, ...playlists] : [src],
  });
  const target =
    to === 'spotify'
      ? spotify
      : new FakeProvider({ id: to, catalog: cfg.catalog, pageSize: cfg.pageSize, playlists });
  const store = new MemoryStore();
  const deps: EngineDeps = {
    getProvider: (id) => (id === 'spotify' ? spotify : target),
    store,
    matchCache: createMatchCacheStore(store),
    now: () => NOW,
    sleep: async () => {},
    canSwitchToDataApi: async () => false,
  };
  const job = (id = 'job'): SyncJob =>
    createJob({
      id,
      now: NOW,
      source: { provider: 'spotify', playlistId: 'src', name: 'Mix' },
      target: {
        provider: to,
        playlistId: 'tgt',
        name: 'Other',
        create: false,
        resolvedBy: 'user',
      },
      options: { reviewBeforeApply: true, aggressiveDedupe: false, removeDuplicates: false },
    });
  const run = (start = job()) =>
    runJob(start, deps, { signal: new AbortController().signal, onProgress: () => {} });
  const ids = () => target.entriesOf('tgt').map((e) => e.track.id);
  const searched = () =>
    target.calls
      .filter((c) => c.method === 'searchBatch')
      .flatMap((c) => (c.args[0] as TrackQuery[]).map((q) => q.key));
  return { spotify, target, deps, job, run, ids, searched };
}

describe.each(['spotify', 'apple-music'] as const)('unplayable tracks, to %s', (to) => {
  it.each([
    ['another release', true],
    ['nothing', false],
  ])('does not add a song twice that the source also has playable (%s found)', async (_, found) => {
    // The user replaced a greyed-out track and a file by a release with its own ISRC.
    const working = track('spotify', 'working', 1, { isrc: 'NEW1' });
    const match = to === 'spotify' ? working : track(to, 'match', 1, { isrc: 'NEW1' });
    const other = track(to, 'other', 1, { isrc: 'OTHER' });
    const t = setup({
      to,
      source: [gone('g', 1), working, file(2, 1)],
      catalog: found ? [match, other] : [match],
    });
    const job = await t.run();

    expect(job.phase).toBe('completed');
    expect(t.ids()).toHaveLength(1);
    expect(summarizeJob(job)).toMatchObject({ added: 1, notFound: 0, sameSong: 2 });

    const again = await t.run(t.job('again'));
    expect(again.phase).toBe('completed');
    expect(t.ids()).toHaveLength(1);
    expect(again.stats.added).toBe(0);
  });

  it('adds another release of a greyed-out track and of a local file', async () => {
    const other = track(to, 'other', 1);
    const fromFile = track(to, 'fromFile', 2);
    const t = setup({ to, source: [gone('g', 1), file(1, 2)], catalog: [other, fromFile] });
    const job = await t.run();

    expect(job.phase).toBe('completed');
    expect(t.ids()).toEqual(['other', 'fromFile']);
    expect(summarizeJob(job)).toMatchObject({ added: 2, notFound: 0, sameSong: 0 });
  });

  it('leaves one without a match out, without asking', async () => {
    const t = setup({ to, source: [gone('g', 1), file(1, 2)] });
    const job = await t.run();

    expect(job.phase).toBe('completed');
    expect(t.ids()).toEqual([]);
    expect(job.plan?.unmatched.map((m) => m.reason)).toEqual(['unplayable', 'unplayable']);
    expect(notFoundRows(job).map((r) => r.reason)).toEqual(['unavailable', 'local_file']);
    expect(summarizeJob(job)).toMatchObject({ added: 0, alreadyPresent: 0, notFound: 2 });
    expect(getJobProgress(job).counts).toMatchObject({ needsReview: 0, notFound: 2 });
  });

  it('does not search for a file without an artist', async () => {
    const nameless = file(0, 1, { artists: ['Unknown Artist'] });
    const t = setup({ to, source: [nameless], catalog: [track(to, 'a', 1)] });
    const job = await t.run();

    expect(t.searched()).toEqual([]);
    expect(t.ids()).toEqual([]);
    expect(job.plan?.unmatched.map((m) => m.reason)).toEqual(['unplayable']);
    expect(summarizeJob(job)).toMatchObject({ notFound: 1, sameSong: 0 });
  });

  it('counts another release in the target as already there, with or without a match', async () => {
    const inTarget = track(to, 'mine', 1);
    const fileInTarget = track(to, 'mine2', 2);
    // Nothing in the catalog, so neither is found by the search.
    const t = setup({ to, source: [gone('g', 1), file(1, 2)], existing: [inTarget, fileInTarget] });
    const job = await t.run();

    expect(t.ids()).toEqual(['mine', 'mine2']);
    expect(summarizeJob(job)).toMatchObject({ added: 0, alreadyPresent: 2, notFound: 0 });
  });

  it('asks about an uncertain match once, and adds it once', async () => {
    const t = setup({ to, source: [file(0, 1)], catalog: [uncertain(to, 'u', 1)] });
    const first = await t.run();
    expect(first.phase).toBe('awaiting_review');
    expect(first.plan?.flagged.map((m) => m.sourceTrackId)).toEqual(['local:0']);

    const done = await t.run(await confirmReview(first, {}, t.deps));
    expect(t.ids()).toEqual(['u']);
    expect(summarizeJob(done)).toMatchObject({ added: 1 });

    const again = await t.run(t.job('again'));
    expect(again.phase).toBe('completed');
    expect(t.ids()).toEqual(['u']);
    expect(summarizeJob(again)).toMatchObject({ added: 0, alreadyPresent: 1 });
  });

  it('remembers a choice about a file after it has moved', async () => {
    const source = [file(0, 1)];
    const chosen = track(to, 'chosen', 9);
    const t = setup({ to, source, catalog: [uncertain(to, 'u', 1), chosen] });
    const first = await t.run();
    const decisions = { 'local:0': { kind: 'pick', track: chosen } } as const;
    await t.run(await confirmReview(first, decisions, t.deps));
    expect(t.ids()).toEqual(['chosen']);

    // The file is now second, and another one has its old position.
    const moved = setup({
      to,
      source: [file(0, 2), file(1, 1)],
      catalog: [uncertain(to, 'u', 1), track(to, 'two', 2), chosen],
      existing: [chosen],
    });
    await moved.deps.matchCache.save('spotify', to, await t.deps.matchCache.load('spotify', to));
    const again = await moved.run(moved.job('again'));
    expect(again.phase).toBe('completed');
    expect(again.matches['local:1']?.target?.id).toBe('chosen');
    expect(again.matches['local:0']?.target?.id).toBe('two');
  });
});

describe('unplayable tracks within one service', () => {
  it('does not take the track itself for another release', async () => {
    // The search offers the greyed-out track as if it could be played.
    const t = setup({ source: [gone('g', 1)], catalog: [track('spotify', 'g', 1)] });
    const job = await t.run();

    expect(t.searched()).toEqual(['g']);
    expect(t.ids()).toEqual([]);
    expect(job.plan?.unmatched.map((m) => m.reason)).toEqual(['unplayable']);
  });

  it('searches only for the unplayable tracks', async () => {
    const t = setup({ source: [track('spotify', 'a', 1), gone('g', 2)] });
    await t.run();
    expect(t.searched()).toEqual(['g']);
    expect(t.ids()).toEqual(['a']);
  });

  it('adds a song once when a playable and an unplayable track share an ISRC', async () => {
    const here = track('spotify', 'a', 1);
    const t = setup({ source: [gone('g', 1), here] });
    const job = await t.run();

    expect(t.searched()).toEqual([]);
    expect(t.ids()).toEqual(['a']);
    expect(summarizeJob(job)).toMatchObject({ added: 1, notFound: 0, sameSong: 0 });
  });

  it('ends the same when stopped after every step', async () => {
    const source = [
      track('spotify', 'a', 1),
      gone('g', 2),
      file(2, 3),
      file(3, 4),
      file(4, 5, { artists: ['Unknown Artist'] }),
    ];
    const catalog = [track('spotify', 'other', 2), track('spotify', 'three', 3)];
    const straight = setup({ source, catalog, pageSize: 2 });
    const expected = await straight.run();

    const t = setup({ source, catalog, pageSize: 2 });
    const stopAfterStep = (start: SyncJob) => {
      const stop = new AbortController();
      return runJob(start, t.deps, { signal: stop.signal, onProgress: () => stop.abort() });
    };
    let job = await stopAfterStep(t.job());
    while (job.phase === 'paused') {
      // As stored on the device.
      const stored = JSON.parse(JSON.stringify(job)) as SyncJob;
      job = await stopAfterStep({ ...stored, phase: stored.resumePhase! });
    }

    expect(job.phase).toBe('completed');
    expect(t.ids()).toEqual(straight.ids());
    expect(summarizeJob(job)).toEqual(summarizeJob(expected));
    expect(summarizeJob(job)).toMatchObject({ added: 3, notFound: 2 });
  });

  it('finishes a job stored before unplayable tracks were looked for', async () => {
    const t = setup({ source: [track('spotify', 'a', 1), gone('g', 2)] });
    const old = gone('g', 2);
    const stored: SyncJob = {
      ...t.job(),
      phase: 'reading_target',
      sourceTracks: [track('spotify', 'a', 1)],
      matches: {
        a: {
          sourceTrackId: 'a',
          source: track('spotify', 'a', 1),
          target: track('spotify', 'a', 1),
          score: 1,
          method: 'isrc',
          confidence: 'exact',
          candidates: [],
        },
        g: {
          sourceTrackId: 'g',
          source: old,
          score: 0,
          method: 'fuzzy',
          confidence: 'none',
          candidates: [],
          reason: 'unplayable',
        },
      },
    };
    const job = await t.run(stored);

    expect(job.phase).toBe('completed');
    expect(t.ids()).toEqual(['a']);
    expect(summarizeJob(job)).toMatchObject({ added: 1, notFound: 1, sameSong: 0 });
  });
});
