import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type HistoryEntry, type SyncJob, type SyncPhase } from '../sync/types';
import { MemoryStore } from './memory';
import {
  createHistoryRepo,
  createJobsRepo,
  createLinksRepo,
  createSettingsRepo,
  TERMINAL_PHASES,
} from './repos';

const DAY = 24 * 60 * 60 * 1000;

const pair = (sourceId: string, targetId = 't1') => ({
  source: { provider: 'spotify' as const, playlistId: sourceId },
  target: { provider: 'youtube-music' as const, playlistId: targetId },
  name: sourceId,
});

function entry(jobId: string, linkId?: string): HistoryEntry {
  return {
    jobId,
    linkId,
    source: { provider: 'spotify', playlistId: 's', name: 'S' },
    target: { provider: 'youtube-music', name: 'T' },
    startedAt: 0,
    finishedAt: 1,
    outcome: 'completed',
    stats: { added: 0, removed: 0, unmatched: 0, requests: 0 },
    alreadyPresent: 0,
    created: false,
  };
}

function job(id: string, phase: SyncPhase, createdAt = 0, updatedAt = createdAt): SyncJob {
  return {
    v: 1,
    id,
    createdAt,
    updatedAt,
    phase,
    source: { provider: 'spotify', playlistId: 's', name: 'S' },
    target: { provider: 'youtube-music', name: 'T', create: true },
    options: { reviewBeforeApply: true, aggressiveDedupe: false, removeDuplicates: false },
    sourceCursor: null,
    sourceTracks: [],
    targetCursor: null,
    targetEntries: [],
    matchQueue: [],
    matches: {},
    removeCursor: 0,
    reinsertCursor: 0,
    addCursor: 0,
    consecutiveBackendFailures: 0,
    stats: { added: 0, removed: 0, unmatched: 0, requests: 0 },
  };
}

describe('invalid stored data', () => {
  it.each(['{oops', 'null', '42', '"x"'])('reads %s as empty or default', async (raw) => {
    const store = new MemoryStore();
    for (const key of ['settings', 'links', 'history', 'jobs:index', 'job:x']) {
      await store.set(key, raw);
    }
    expect(await createSettingsRepo(store).get()).toEqual(DEFAULT_SETTINGS);
    expect(await createLinksRepo(store).list()).toEqual([]);
    expect(await createHistoryRepo(store).list()).toEqual([]);
    expect(await createJobsRepo(store).list()).toEqual([]);
    expect(await createJobsRepo(store).get('x')).toBeNull();
  });
});

describe('settings repo', () => {
  it('returns the defaults for an empty store', async () => {
    expect(await createSettingsRepo(new MemoryStore()).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('persists an update', async () => {
    const store = new MemoryStore();
    await createSettingsRepo(store).update({ theme: 'dark' });
    expect(await createSettingsRepo(store).get()).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark' });
  });

  it('merges defaults into stored settings missing a field', async () => {
    const store = new MemoryStore();
    await store.set('settings', '{"v":1,"theme":"light"}');
    expect(await createSettingsRepo(store).get()).toEqual({ ...DEFAULT_SETTINGS, theme: 'light' });
  });
});

describe('links repo', () => {
  it('keeps one link with the same id and merged fields for the same pair', async () => {
    const repo = createLinksRepo(new MemoryStore());
    const first = await repo.upsert({ ...pair('a'), sourceUrl: 'https://example.com/a' });
    const second = await repo.upsert({ ...pair('a'), sourceUrl: undefined, lastSyncedAt: 5 });
    expect(first.id).toBeTruthy();
    expect(second).toEqual({ ...first, lastSyncedAt: 5 });
    expect(await repo.list()).toEqual([second]);
    expect(await repo.get(first.id)).toEqual(second);
  });

  it('gives different pairs different ids', async () => {
    const repo = createLinksRepo(new MemoryStore());
    const a = await repo.upsert(pair('a', 't1'));
    const b = await repo.upsert(pair('a', 't2'));
    expect(b.id).not.toBe(a.id);
    expect(await repo.list()).toHaveLength(2);
  });

  it('updates the link with the given id when its pair changed', async () => {
    const repo = createLinksRepo(new MemoryStore());
    const first = await repo.upsert(pair('a', 't1'));
    await repo.upsert({ ...pair('a', 't2'), id: first.id });
    expect(await repo.list()).toEqual([{ ...pair('a', 't2'), id: first.id }]);
  });

  it('finds by source and target provider, and removes', async () => {
    const repo = createLinksRepo(new MemoryStore());
    const link = await repo.upsert(pair('a'));
    const source = { provider: 'spotify' as const, playlistId: 'a' };
    expect(await repo.findForSource(source, 'youtube-music')).toEqual(link);
    expect(await repo.findForSource(source, 'apple-music')).toBeNull();
    expect(
      await repo.findForSource({ ...source, provider: 'apple-music' }, 'youtube-music'),
    ).toBeNull();
    await repo.remove(link.id);
    expect(await repo.get(link.id)).toBeNull();
  });

  it('lists the most recently synced first and never synced last', async () => {
    const repo = createLinksRepo(new MemoryStore());
    await repo.upsert({ ...pair('old'), lastSyncedAt: 1 });
    await repo.upsert(pair('never'));
    await repo.upsert({ ...pair('new'), lastSyncedAt: 2 });
    await repo.upsert(pair('never2'));
    expect((await repo.list()).map((l) => l.name)).toEqual(['new', 'old', 'never2', 'never']);
  });
});

describe('history repo', () => {
  it('drops the oldest entry on the 51st add', async () => {
    const repo = createHistoryRepo(new MemoryStore());
    for (let i = 0; i <= 50; i++) await repo.add(entry(`j${i}`));
    const list = await repo.list();
    expect(list).toHaveLength(50);
    expect(list[0]?.jobId).toBe('j50');
    expect(list.at(-1)?.jobId).toBe('j1');
  });

  it('replaces an entry with the same jobId, filters by link and clears', async () => {
    const repo = createHistoryRepo(new MemoryStore());
    await repo.add(entry('a', 'l1'));
    await repo.add(entry('b', 'l2'));
    await repo.add({ ...entry('a', 'l1'), outcome: 'failed' });
    expect((await repo.list()).map((e) => e.jobId)).toEqual(['a', 'b']);
    expect((await repo.forLink('l1'))[0]?.outcome).toBe('failed');
    for (let i = 0; i < 12; i++) await repo.add(entry(`x${i}`, 'l3'));
    expect(await repo.forLink('l3')).toHaveLength(10);
    expect(await repo.forLink('l3', 2)).toHaveLength(2);
    await repo.clear();
    expect(await repo.list()).toEqual([]);
  });
});

describe('jobs repo', () => {
  it('treats only completed and cancelled as terminal', () => {
    expect([...TERMINAL_PHASES].sort()).toEqual(['cancelled', 'completed']);
  });

  it('saves, gets, lists newest first and lists active', async () => {
    const store = new MemoryStore();
    const repo = createJobsRepo(store);
    await repo.save(job('a', 'matching', 1));
    await repo.save(job('b', 'completed', 3));
    await repo.save(job('c', 'failed', 2));
    await repo.save(job('a', 'paused', 1));
    expect((await repo.get('a'))?.phase).toBe('paused');
    expect(await store.get('jobs:index')).toBe('["a","b","c"]');
    expect((await repo.list()).map((j) => j.id)).toEqual(['b', 'c', 'a']);
    expect((await repo.listActive()).map((j) => j.id)).toEqual(['a']);

    await store.remove('job:c');
    expect((await repo.list()).map((j) => j.id)).toEqual(['b', 'a']);

    await repo.remove('a');
    expect(await repo.get('a')).toBeNull();
    expect(await store.get('jobs:index')).toBe('["b","c"]');
  });

  it('returns null for corrupted or unknown-version jobs', async () => {
    const store = new MemoryStore();
    const repo = createJobsRepo(store);
    await store.set('job:x', '{"v":1,');
    expect(await repo.get('x')).toBeNull();
    await store.set('job:x', JSON.stringify({ ...job('x', 'paused'), v: 2 }));
    expect(await repo.get('x')).toBeNull();
  });

  it('keeps an old failed job that still has tracks to reinsert', async () => {
    const repo = createJobsRepo(new MemoryStore());
    const pendingReinserts = [{ trackId: 'a', position: 0 }];
    await repo.save({ ...job('failed', 'failed', 0), pendingReinserts });
    expect(await repo.prune(30 * DAY)).toBe(0);
  });

  it('keeps a cancelled job that gave up on tracks to reinsert', async () => {
    const repo = createJobsRepo(new MemoryStore());
    const pendingReinserts = [{ trackId: 'a', position: 0 }];
    await repo.save({ ...job('cancelled', 'cancelled', 0), pendingReinserts });
    expect(await repo.prune(30 * DAY)).toBe(0);
  });

  it('keeps a job that another repo saves while old ones are pruned', async () => {
    const store = new MemoryStore();
    const repo = createJobsRepo(store);
    await repo.save(job('done', 'completed', 0));
    await Promise.all([repo.prune(30 * DAY), createJobsRepo(store).save(job('new', 'paused', 0))]);
    expect((await repo.list()).map((j) => j.id)).toEqual(['new']);
  });

  it('prunes only old terminal or failed jobs', async () => {
    const store = new MemoryStore();
    const repo = createJobsRepo(store);
    const now = 30 * DAY;
    await repo.save(job('done', 'completed', 0));
    await repo.save(job('cancelled', 'cancelled', 0));
    await repo.save(job('failed', 'failed', 0));
    await repo.save(job('paused', 'paused', 0));
    await repo.save(job('recent', 'completed', 0, now - 7 * DAY));
    expect(await repo.prune(now)).toBe(3);
    expect((await repo.list()).map((j) => j.id).sort()).toEqual(['paused', 'recent']);
    expect(store.keys().sort()).toEqual(['job:paused', 'job:recent', 'jobs:index']);
    expect(await repo.prune(now, DAY)).toBe(1);
  });
});
