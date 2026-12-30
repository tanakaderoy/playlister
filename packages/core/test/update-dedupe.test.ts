import { describe, expect, it } from 'vitest';
import { ProviderError } from '../src/errors';
import type { ProviderId, Track } from '../src/model';
import { FakeProvider, type FakeProviderOptions } from '../src/providers/fake';
import { createMatchCacheStore } from '../src/storage/matchCache';
import { MemoryStore } from '../src/storage/memory';
import { createJobsRepo, createLinksRepo } from '../src/storage/repos';
import { resumeJob, runJob, step } from '../src/sync/engine';
import { createJob, isRunnable } from '../src/sync/job';
import type { EngineDeps, SyncJob, SyncOptions, SyncTarget } from '../src/sync/types';
import { createSpotifyFake, type SpotifyFakeOptions } from './helpers/spotifyFake';

const NOW = 1_700_000_000_000;

const track = (id: string, n: number, extra: Partial<Track> = {}): Track => ({
  id,
  provider: 'spotify',
  title: `Song number ${n}`,
  artists: [`Artist ${n}`],
  durationMs: 200_000,
  isrc: `ISRC${String(n).padStart(8, '0')}`,
  playable: true,
  ...extra,
});
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const songs = (n: number) => range(n).map((i) => track(`t${i}`, i));
const ids = (tracks: Track[]) => tracks.map((t) => t.id);

interface Setup {
  /** `provider` defaults to Spotify, where the source playlist `S` sits next to the targets. */
  source: { provider?: ProviderId; tracks: Track[] };
  catalog: Track[];
  /** Entries of the playlist `T`; without it there is none. */
  target?: Track[];
  spotify?: SpotifyFakeOptions;
}

function setup(cfg: Setup) {
  const sourceProvider = cfg.source.provider ?? 'spotify';
  const spotify = createSpotifyFake(cfg.spotify);
  spotify.seedCatalog(cfg.catalog);
  if (cfg.target) spotify.seedPlaylist('T', 'Mix', cfg.target);
  let apple: FakeProvider | undefined;
  if (sourceProvider === 'spotify') spotify.seedPlaylist('S', 'Mix', cfg.source.tracks);
  else {
    apple = new FakeProvider({
      id: 'apple-music',
      capabilities: { canWrite: false, canRemove: false, canSearch: false },
      playlists: [
        {
          playlist: { id: 'S', provider: 'apple-music', name: 'Mix', isOwned: false },
          entries: cfg.source.tracks,
        },
      ],
    });
  }
  const target = spotify.provider();
  const store = new MemoryStore();
  const clock = { now: NOW };
  const deps: EngineDeps = {
    getProvider: (id) => (id === 'apple-music' && apple ? apple : target),
    store,
    matchCache: createMatchCacheStore(store),
    now: () => clock.now,
    sleep: async (ms) => {
      clock.now += ms;
    },
    canSwitchToDataApi: async () => false,
  };
  const newJob = (to: Partial<SyncTarget> = {}, options: Partial<SyncOptions> = {}) =>
    createJob({
      now: NOW,
      source: { provider: sourceProvider, playlistId: 'S', name: 'Mix' },
      target: { provider: 'spotify', name: 'Mix', create: true, ...to },
      options: {
        reviewBeforeApply: false,
        aggressiveDedupe: false,
        removeDuplicates: true,
        ...options,
      },
    });
  return { target, store, deps, newJob };
}

type Env = ReturnType<typeof setup>;

const run = (job: SyncJob, deps: EngineDeps) =>
  runJob(job, deps, { signal: new AbortController().signal, onProgress: () => {} });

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

const idsOf = (fake: FakeProvider, playlistId: string) =>
  fake.entriesOf(playlistId).map((e) => e.track.id);
const WRITES: ReadonlySet<string> = new Set(['createPlaylist', 'addTracks', 'removeEntries']);
const writesOf = (fake: FakeProvider) => fake.calls.filter((c) => WRITES.has(c.method));
const callsTo = (fake: FakeProvider, method: string) =>
  fake.calls.filter((c) => c.method === method);
const sorted = (values: Iterable<string>) => [...values].sort();

/** Syncs the same source again, as a new job, and requires that it writes nothing. */
async function expectNoopRerun({ target, deps, newJob }: Env, done: SyncJob): Promise<SyncJob> {
  const playlistId = done.target.playlistId!;
  const before = idsOf(target, playlistId);
  target.calls = [];

  const again = await run(newJob({ name: done.target.name }, done.options), deps);

  expect(again).toMatchObject({ phase: 'completed', target: { playlistId } });
  expect(writesOf(target)).toEqual([]);
  expect(again.stats).toMatchObject({ added: 0, removed: 0 });
  expect(idsOf(target, playlistId)).toEqual(before);
  return again;
}

describe('1. Spotify → Spotify copy (D22)', () => {
  const tracks = songs(50);
  const COPY = { name: 'Mix (copy)' };

  it('creates "S (copy)" in source order, and a rerun with the same link writes nothing', async () => {
    const env = setup({ source: { tracks }, catalog: tracks });
    const job = await run(env.newJob(COPY), env.deps);

    expect(job.phase).toBe('completed');
    expect(job.target.playlistId).not.toBe('S');
    expect(
      await env.target.getPlaylist({ provider: 'spotify', id: job.target.playlistId! }),
    ).toMatchObject({ name: 'Mix (copy)', trackCount: 50 });
    expect(idsOf(env.target, job.target.playlistId!)).toEqual(ids(tracks));

    const again = await expectNoopRerun(env, job);
    expect(again.linkId).toBe(job.linkId);
    expect(again.target.resolvedBy).toBe('link');
  });

  it('never takes the source for the target, not even under its own name', async () => {
    const env = setup({ source: { tracks }, catalog: tracks });
    const job = await run(env.newJob(), env.deps);

    expect(job.phase).toBe('completed');
    expect(callsTo(env.target, 'findPlaylistsByName').length).toBeGreaterThan(0);
    expect(job.target.playlistId).not.toBe('S');
    expect(idsOf(env.target, 'S')).toEqual(ids(tracks));
    // The name now matches S and the copy; the copy must still be found without the link.
    const links = createLinksRepo(env.deps.store);
    for (const link of await links.list()) await links.remove(link.id);
    await expectNoopRerun(env, job);
  });
});

/** 50 source tracks; `T` holds 30 of them in another order, with t3 three times and t7 twice. */
function merge(removeDuplicates: boolean, lone: Track[] = []) {
  const all = songs(50);
  const originals = range(30).map((i) => all[(i * 7) % 30]!);
  const existing = [
    ...originals.slice(0, 12),
    all[3]!,
    ...originals.slice(12, 25),
    all[7]!,
    ...lone,
    ...originals.slice(25),
    all[3]!,
    ...lone,
  ];
  const env = setup({
    source: { tracks: all },
    catalog: [...all, ...lone],
    target: existing,
  });
  const job = env.newJob(
    { playlistId: 'T', create: false, resolvedBy: 'user' },
    {
      removeDuplicates,
    },
  );
  return { ...env, job, all, originals, existing };
}

describe('2. merge into an existing playlist', () => {
  it('removes later duplicates, keeps the order and appends the new tracks', async () => {
    const env = merge(true);
    // Each duplicated id stays where it first was.
    const expected = [...new Set(ids(env.existing))];
    expect(expected).toHaveLength(30);

    const done = await run(env.job, env.deps);

    expect(done.phase).toBe('completed');
    expect(idsOf(env.target, 'T')).toEqual([...expected, ...ids(env.all.slice(30))]);
    expect(done.stats.added).toBe(20);
    await expectNoopRerun(env, done);
  });
});

describe('3. removeDuplicates: false', () => {
  it('leaves the duplicates and only adds the new tracks', async () => {
    const env = merge(false);
    const done = await run(env.job, env.deps);

    expect(done.phase).toBe('completed');
    expect(callsTo(env.target, 'removeEntries')).toHaveLength(0);
    expect(done.stats).toMatchObject({ added: 20, removed: 0 });
    expect(idsOf(env.target, 'T')).toEqual([...ids(env.existing), ...ids(env.all.slice(30))]);
    await expectNoopRerun(env, done);
  });
});

describe('4. aggressiveDedupe', () => {
  // The same song twice under different ids and ISRCs, 1 s apart.
  const first = track('first', 1);
  const second = track('second', 1, { durationMs: 201_000, isrc: 'OTHER0000001' });
  const other = track('other', 2);
  const added = track('added', 3);

  it.each([true, false])('is %s: removes the later id only when on', async (aggressive) => {
    const env = setup({
      source: { tracks: [first, other, added] },
      catalog: [first, second, other, added],
      target: [first, other, second],
    });
    const done = await run(env.newJob({}, { aggressiveDedupe: aggressive }), env.deps);

    expect(done.phase).toBe('completed');
    expect(idsOf(env.target, 'T')).toEqual(
      aggressive ? ['first', 'other', 'added'] : ['first', 'other', 'second', 'added'],
    );
    expect(done.plan?.toRemove.map((r) => r.trackId)).toEqual(aggressive ? ['second'] : []);
    expect(done.plan?.reinserts).toEqual([]);
    await expectNoopRerun(env, done);
  });
});

describe('5. Apple Music → Spotify by ISRC', () => {
  it('matches all 40 exactly, although the titles differ', async () => {
    const source = songs(40).map((t, i): Track => ({ ...t, id: `a${i}`, provider: 'apple-music' }));
    const catalog = songs(40).map((t, i) => ({ ...t, title: `Renamed ${i}`, artists: ['Else'] }));
    const env = setup({ source: { provider: 'apple-music', tracks: source }, catalog });
    const done = await run(env.newJob(), env.deps);

    expect(done.phase).toBe('completed');
    expect(Object.values(done.matches).map((m) => m.confidence)).toEqual(Array(40).fill('exact'));
    expect(done.stats).toMatchObject({ added: 40, unmatched: 0 });
    expect(callsTo(env.target, 'searchBatch')).toHaveLength(40);
    expect(idsOf(env.target, done.target.playlistId!)).toEqual(ids(catalog));
    await expectNoopRerun(env, done);
  });
});

describe('6. crash between the reinsert steps (D24)', () => {
  const lone = track('lone', 90);

  it.each(
    [
      { extra: [] as Track[], label: 'duplicates of source tracks' },
      { extra: [lone], label: 'also a duplicated track that is not in the source' },
    ].flatMap((c) =>
      [0, 1].flatMap((reinserted) =>
        (['before', 'after'] as const).map((stored) => ({ ...c, reinserted, stored })),
      ),
    ),
  )(
    '$label: stopped after $reinserted reinserts, job from $stored that step',
    async ({ extra, reinserted, stored }) => {
      const env = merge(true, extra);
      const jobs = await stepUntil(
        env.job,
        env.deps,
        (j) => callsTo(env.target, 'removeEntries').length > 0 && j.reinsertCursor === reinserted,
      );
      // At least one track is out of the playlist right now.
      expect(jobs.after.pendingReinserts!.length).toBeGreaterThan(0);

      const done = await run(resumeJob(jobs[stored], NOW, { afterRestart: true }), env.deps);

      expect(done.phase).toBe('completed');
      expect(sorted(idsOf(env.target, 'T'))).toEqual(sorted(ids([...env.all, ...extra])));
      await expectNoopRerun(env, done);
    },
  );
});

describe('7. double add after a crash', () => {
  it('loses nothing, and the next run removes the duplicates', async () => {
    const all = songs(10);
    const env = setup({ source: { tracks: all }, catalog: all, target: all.slice(0, 4) });
    const { after: adding } = await stepUntil(env.newJob(), env.deps, (j) => j.phase === 'adding');

    // The add is applied, but the app dies before storing the job, so the same step runs again.
    await step(adding, env.deps, new AbortController().signal);
    const done = await run(adding, env.deps);

    expect(done.phase).toBe('completed');
    expect(idsOf(env.target, 'T')).toEqual([...ids(all), ...ids(all.slice(4))]);

    const cleaned = await run(env.newJob(), env.deps);
    expect(cleaned).toMatchObject({ phase: 'completed', stats: { added: 0 } });
    expect(idsOf(env.target, 'T')).toEqual(ids(all));
    await expectNoopRerun(env, cleaned);
  });
});

/** mulberry32 */
function random(seed: number) {
  let a = seed;
  return (below: number): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** How a source track relates to the catalog. */
const KINDS = ['isrc', 'high', 'medium', 'unmatched', 'unplayable'] as const;

function song(i: number, kind: (typeof KINDS)[number]) {
  const isrc = kind === 'isrc' ? undefined : null;
  const bare = (id: string, extra: Partial<Track> = {}) =>
    track(id, i, { ...(isrc === null ? { isrc: undefined } : {}), ...extra });
  const source = bare(`a${i}`, { provider: 'apple-music', playable: kind !== 'unplayable' });
  // A medium match has the right title and artist and a very different length.
  const found = bare(`t${i}`, { durationMs: kind === 'medium' ? 260_000 : 200_000 });
  return { kind, source, found: kind === 'unmatched' || kind === 'unplayable' ? undefined : found };
}

function scenario(seed: number) {
  const rand = random(seed);
  const all = range(rand(101)).map((i) => song(i, KINDS[rand(KINDS.length)]!));
  // Source duplicates: the same track listed again, up to 120 entries.
  const source = all.map((s) => s.source);
  for (let n = all.length > 0 ? rand(21) : 0; n > 0; n--) {
    source.splice(rand(source.length + 1), 0, source[rand(source.length)]!);
  }
  const extras = range(30).map((i) => track(`x${i}`, 1000 + i));
  const catalog = all.flatMap((s) => s.found ?? []);
  const pool = [...catalog, ...extras];
  // Drawing from a small part of the pool makes for many duplicates.
  const span = 1 + rand(pool.length);
  const offset = rand(pool.length);
  const target = range(rand(121)).map(() => pool[(offset + rand(span)) % pool.length]!);
  return {
    source,
    catalog: [...catalog, ...extras],
    target,
    matched: ids(catalog),
    removeDuplicates: rand(2) === 0,
    pageSize: 5 + rand(100),
    // A write whose reply is lost, so that the run is interrupted and resumed.
    lost: rand(2) === 0 ? (['addTracks', 'removeEntries'] as const)[rand(2)]! : undefined,
    skip: rand(3),
  };
}

describe('8. random scenarios', () => {
  it.each(range(20))('seed %i', async (seed) => {
    const s = scenario(seed);
    const failures: FakeProviderOptions['failures'] = s.lost
      ? [
          {
            method: s.lost,
            times: 1,
            // One removeEntries call covers every duplicate; addTracks is also called per reinsert.
            skip: s.lost === 'addTracks' ? s.skip : 0,
            when: 'after',
            error: new ProviderError({ code: 'timeout', provider: 'spotify', message: 'lost' }),
          },
        ]
      : [];
    const env = setup({
      source: { provider: 'apple-music', tracks: s.source },
      catalog: s.catalog,
      target: s.target,
      spotify: { failures, pageSize: s.pageSize },
    });

    let done = await run(env.newJob({}, { removeDuplicates: s.removeDuplicates }), env.deps);
    for (let turn = 0; done.phase === 'paused' && turn < 3; turn++) {
      done = await run(resumeJob(done, NOW, { afterRestart: false }), env.deps);
    }

    expect(done.phase).toBe('completed');
    const after = idsOf(env.target, 'T');
    const original = ids(s.target);
    expect(sorted(new Set(after))).toEqual(sorted(new Set([...s.matched, ...original])));
    // New tracks arrive once; what was there is either single or left as it was.
    const count = (list: string[], id: string) => list.filter((other) => other === id).length;
    for (const id of new Set(after)) {
      const had = count(original, id);
      expect([id, count(after, id)]).toEqual([id, s.removeDuplicates || had === 0 ? 1 : had]);
    }
    await expectNoopRerun(env, done);
  });
});
