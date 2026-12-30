import { describe, expect, it } from 'vitest';
import type { MatchConfidence, MatchResult } from '../match/types';
import type { PlaylistEntry, ProviderId, Track } from '../model';
import { type BuildSyncPlanInput, buildSyncPlan, needsReviewCount } from './plan';
import type { SyncPlan } from './types';

const tr = (id: string, extra?: Partial<Track>): Track => ({
  id,
  provider: 'spotify',
  title: `Song ${id}`,
  artists: ['Artist'],
  playable: true,
  ...extra,
});

const match = (
  sourceId: string,
  targetId: string | undefined,
  confidence: MatchConfidence = 'high',
  extra?: Partial<MatchResult>,
): MatchResult => ({
  sourceTrackId: sourceId,
  source: tr(sourceId),
  target: targetId === undefined ? undefined : tr(targetId),
  score: confidence === 'medium' ? 0.75 : 0.9,
  method: 'fuzzy',
  confidence,
  candidates: [],
  ...extra,
});

const entries = (ids: string[]): PlaylistEntry[] =>
  ids.map((id, position) => ({ track: tr(id), position, entryId: `e${position}` }));

/** Source tracks `s0…` whose matches are the given target ids, all high. */
function sourceFor(targetIds: string[]) {
  const sourceTracks = targetIds.map((_, i) => tr(`s${i}`));
  const matches = Object.fromEntries(targetIds.map((id, i) => [`s${i}`, match(`s${i}`, id)]));
  return { sourceTracks, matches };
}

const plan = (input: Partial<BuildSyncPlanInput> = {}): SyncPlan =>
  buildSyncPlan({
    sourceTracks: [],
    matches: {},
    targetEntries: [],
    targetProvider: 'spotify',
    aggressiveDedupe: false,
    removeDuplicates: true,
    ...input,
  });

/** Fake Spotify delete: every occurrence of each uri goes. */
function removeAll(ids: string[], toRemove: SyncPlan['toRemove']): string[] {
  const uris = new Set(toRemove.map((r) => r.trackId));
  return ids.filter((id) => !uris.has(id));
}

function insert(ids: string[], reinserts: SyncPlan['reinserts']): string[] {
  const out = [...ids];
  for (const { trackId, position } of reinserts) {
    // splice would silently append an out-of-range insert, which the real API rejects.
    expect(position).toBeGreaterThanOrEqual(0);
    expect(position).toBeLessThanOrEqual(out.length);
    out.splice(position, 0, trackId);
  }
  return out;
}

/** Runs a whole plan against a fake playlist. */
function apply(ids: string[], p: SyncPlan, provider: ProviderId = 'spotify'): string[] {
  const positions = new Set(p.toRemove.map((r) => r.position));
  const kept =
    provider === 'spotify'
      ? removeAll(ids, p.toRemove)
      : ids.filter((_, position) => !positions.has(position));
  return [...insert(kept, p.reinserts), ...p.toAdd];
}

const firstOccurrences = (ids: string[]): string[] => [...new Set(ids)];

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** `size` ids of which `duplicates` are repeats of others, shuffled. */
function randomPlaylist(seed: number, size: number, duplicates: number): string[] {
  const random = seeded(seed);
  const unique = Array.from({ length: size - duplicates }, (_, i) => `t${i}`);
  const ids = [...unique];
  for (let i = 0; i < duplicates; i++) {
    ids.push(unique[Math.floor(random() * unique.length)] as string);
  }
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j] as string, ids[i] as string];
  }
  return ids;
}

const SAME_IDS = ['A', 'B', 'A', 'C', 'B', 'A'];
const LATE_DUPES = ['C', 'A', 'D', 'A', 'B', 'B'];

describe('buildSyncPlan additions', () => {
  it('splits source tracks into add, present, flagged and unmatched', () => {
    const c = match('c', undefined, 'none', { reason: 'not_found' });
    const result = plan({
      sourceTracks: [tr('a'), tr('b'), tr('c')],
      matches: { a: match('a', 'X'), b: match('b', 'Y', 'medium'), c },
      targetEntries: entries(['X']),
    });
    expect(result).toEqual({
      toAdd: ['Y'],
      toRemove: [],
      reinserts: [],
      unmatched: [c],
      flagged: [match('b', 'Y', 'medium')],
      alreadyPresent: 1,
      sourceCount: 3,
    });
    expect(needsReviewCount(result)).toBe(2);
  });

  it('adds a target matched by two source tracks once', () => {
    const result = plan(sourceFor(['X', 'Y', 'X']));
    expect(result.toAdd).toEqual(['X', 'Y']);
    expect(result.alreadyPresent).toBe(0);
  });

  it('never adds a song that is already in the target', () => {
    const result = plan({ ...sourceFor(['X', 'X']), targetEntries: entries(['X']) });
    expect(result.toAdd).toEqual([]);
    expect(result.alreadyPresent).toBe(2);
  });

  describe('with another release of the song in the target', () => {
    const album = tr('album', { isrc: 'ZA1' });
    const single: PlaylistEntry = { track: tr('single', { isrc: 'ZA1' }), position: 0 };

    it('counts it as present', () => {
      const result = plan({
        sourceTracks: [tr('a')],
        matches: { a: match('a', 'album', 'high', { target: album }) },
        targetEntries: [single],
      });
      expect(result).toMatchObject({ toAdd: [], alreadyPresent: 1 });
    });

    it('goes by the source track for a cached match, and does not ask about it', () => {
      const source = tr('a', { isrc: 'ZA1' });
      const cached = match('a', 'album', 'medium', {
        method: 'cache',
        target: tr('album', { title: '', artists: ['Unknown Artist'] }),
      });
      const result = plan({
        sourceTracks: [source],
        matches: { a: cached },
        targetEntries: [single],
      });
      expect(result).toMatchObject({ toAdd: [], alreadyPresent: 1, flagged: [] });
    });

    it('still adds it when that release was added by the job itself', () => {
      const result = plan({
        sourceTracks: [tr('a')],
        matches: { a: match('a', 'album', 'high', { target: album }) },
        targetEntries: [single],
        ownAdds: new Set(['single']),
      });
      expect(result).toMatchObject({ toAdd: ['album'], alreadyPresent: 0 });
    });
  });

  it('does not flag a manual medium match', () => {
    const result = plan({
      sourceTracks: [tr('a')],
      matches: { a: match('a', 'X', 'medium', { method: 'manual' }) },
    });
    expect(result.flagged).toEqual([]);
    expect(result.toAdd).toEqual(['X']);
  });

  it('asks about a cached medium match only until its target was added', () => {
    const sourceTracks = [tr('a')];
    const matches = { a: match('a', 'X', 'medium', { method: 'cache' }) };
    expect(plan({ sourceTracks, matches }).flagged).toHaveLength(1);
    expect(plan({ sourceTracks, matches, targetEntries: entries(['X']) }).flagged).toEqual([]);
  });

  it('treats missing, skipped, target-less and none-confidence matches as unmatched', () => {
    const result = plan({
      sourceTracks: [tr('a'), tr('b'), tr('c'), tr('d')],
      matches: {
        b: match('b', 'X', 'high', { skipped: true }),
        c: match('c', undefined),
        d: match('d', 'Y', 'none'),
      },
    });
    expect(result.toAdd).toEqual([]);
    expect(result.unmatched.map((m) => m.sourceTrackId)).toEqual(['a', 'b', 'c', 'd']);
    expect(result.unmatched[0]).toEqual({
      sourceTrackId: 'a',
      source: tr('a'),
      score: 0,
      method: 'fuzzy',
      confidence: 'none',
      candidates: [],
      reason: 'not_found',
    });
    expect(needsReviewCount(result)).toBe(3);
  });

  it('lists unplayable tracks as unmatched without asking for review', () => {
    const local = match('local', undefined, 'none', { reason: 'unplayable' });
    const result = plan({ matches: { local } });
    expect(result.unmatched).toEqual([local]);
    expect(result.sourceCount).toBe(0);
    expect(needsReviewCount(result)).toBe(0);
  });
});

describe('buildSyncPlan removals', () => {
  it.each(['spotify', 'youtube-music'] as const)(
    'removes nothing on %s when removeDuplicates is off',
    (targetProvider) => {
      for (const aggressiveDedupe of [false, true]) {
        const result = plan({
          targetEntries: entries(SAME_IDS),
          targetProvider,
          aggressiveDedupe,
          removeDuplicates: false,
        });
        expect(result.toRemove).toEqual([]);
        expect(result.reinserts).toEqual([]);
      }
    },
  );

  it('removes only the extra occurrences by entry id outside Spotify', () => {
    const result = plan({ targetEntries: entries(SAME_IDS), targetProvider: 'youtube-music' });
    expect(result.toRemove).toEqual([
      { trackId: 'A', entryId: 'e2', position: 2 },
      { trackId: 'B', entryId: 'e4', position: 4 },
      { trackId: 'A', entryId: 'e5', position: 5 },
    ]);
    expect(result.reinserts).toEqual([]);
  });

  it('removes each Spotify uri once and reinserts the first occurrence', () => {
    const result = plan({ targetEntries: entries(SAME_IDS) });
    expect(result.toRemove).toEqual([
      { trackId: 'A', position: 0 },
      { trackId: 'B', position: 1 },
    ]);
    expect(result.reinserts).toEqual([
      { trackId: 'A', position: 0 },
      { trackId: 'B', position: 1 },
    ]);
  });

  it('shifts Spotify reinsert positions past removed occurrences', () => {
    const result = plan({ targetEntries: entries(LATE_DUPES) });
    expect(result.toRemove).toEqual([
      { trackId: 'A', position: 1 },
      { trackId: 'B', position: 4 },
    ]);
    expect(result.reinserts).toEqual([
      { trackId: 'A', position: 1 },
      { trackId: 'B', position: 3 },
    ]);
  });

  it.each([
    ['interleaved', SAME_IDS],
    ['late duplicates', LATE_DUPES],
    ['adjacent groups', ['A', 'A', 'A', 'B', 'B', 'C', 'D', 'D', 'E']],
    ['nested groups', ['A', 'B', 'C', 'C', 'B', 'A', 'X']],
    ['adjacent and interleaved', ['X', 'A', 'A', 'B', 'C', 'B', 'C', 'C', 'Y', 'A', 'D', 'D']],
    ['one track only', ['A', 'A', 'A']],
    ['random 30 with 10 duplicates', randomPlaylist(42, 30, 10)],
    ...Array.from({ length: 50 }, (_, i): [string, string[]] => [
      `random seed ${i + 1}`,
      randomPlaylist(i + 1, 30, 1 + (i % 25)),
    ]),
  ])('keeps the first of each track, in order, on a fake Spotify playlist: %s', (_, ids) => {
    const result = plan({ targetEntries: entries(ids) });
    expect(apply(ids, result)).toEqual(firstOccurrences(ids));
  });

  it('does not reinsert a soft duplicate whose occurrences are all extras', () => {
    const isrc: Record<string, string> = { A: '1', A2: '1', B: '2', B2: '2' };
    const ids = ['A', 'A2', 'B', 'A2', 'C', 'B2', 'B', 'A'];
    const targetEntries = ids.map((id, position) => ({
      track: tr(id, { isrc: isrc[id] }),
      position,
    }));
    const result = plan({ targetEntries, aggressiveDedupe: true });
    expect(result.reinserts.map((r) => r.trackId)).toEqual(['A', 'B']);
    expect(apply(ids, result)).toEqual(['A', 'B', 'C']);
  });

  it.each(['spotify', 'youtube-music'] as const)(
    'keeps one copy of a soft duplicate that a source track matches (%s)',
    (provider) => {
      const withIsrc = (ids: string[]) =>
        entries(ids).map((e) => ({ ...e, track: { ...e.track, isrc: '1' } }));
      const options = { ...sourceFor(['A2']), targetProvider: provider, aggressiveDedupe: true };
      const before = ['A', 'A2', 'A', 'A2'];
      const first = plan({ ...options, targetEntries: withIsrc(before) });
      const after = apply(before, first, provider);
      expect(after).toEqual(['A', 'A2']);

      const second = plan({ ...options, targetEntries: withIsrc(after) });
      expect(second).toMatchObject({ toAdd: [], toRemove: [], reinserts: [] });
    },
  );

  it.each([
    ['spotify', false],
    ['youtube-music', false],
    ['spotify', true],
    ['youtube-music', true],
  ] as const)('changes nothing when re-run on its own result (%s, remove: %s)', (provider, rm) => {
    const before = ['A', 'B', 'A', 'B', 'B', 'C', 'A'];
    const source = sourceFor(['C', 'N', 'A', 'M', 'N']);
    const options = { ...source, targetProvider: provider, removeDuplicates: rm };
    const first = plan({ ...options, targetEntries: entries(before) });
    const after = apply(before, first, provider);
    expect(after).toEqual([...(rm ? ['A', 'B', 'C'] : before), 'N', 'M']);

    const second = plan({ ...options, targetEntries: entries(after) });
    expect(second).toMatchObject({ toAdd: [], toRemove: [], reinserts: [], alreadyPresent: 5 });
  });
});

describe('buildSyncPlan restores (D24)', () => {
  const pendingReinserts = [
    { trackId: 'B', position: 1 },
    { trackId: 'A', position: 0 },
  ];

  it('restores a missing track even when removeDuplicates is off and it left the source', () => {
    const result = plan({
      targetEntries: entries(['B']),
      pendingReinserts,
      removeDuplicates: false,
    });
    expect(result.reinserts).toEqual([{ trackId: 'A', position: 0 }]);
    expect(result.toRemove).toEqual([]);
  });

  it('does not also add a restored track', () => {
    const result = plan({
      ...sourceFor(['A']),
      targetEntries: entries(['B']),
      pendingReinserts,
      removeDuplicates: false,
    });
    expect(result.toAdd).toEqual([]);
    expect(result.alreadyPresent).toBe(1);
  });

  it('restores one copy per id and clamps positions to the playlist length', () => {
    const result = plan({
      pendingReinserts: [
        { trackId: 'B', position: 9 },
        { trackId: 'A', position: 4 },
        { trackId: 'B', position: 7 },
      ],
    });
    expect(result.reinserts).toEqual([
      { trackId: 'A', position: 0 },
      { trackId: 'B', position: 1 },
    ]);
  });

  it('counts items the provider skipped when clamping', () => {
    const result = plan({
      targetEntries: [{ track: tr('X'), position: 3 }],
      pendingReinserts: [{ trackId: 'A', position: 3 }],
    });
    expect(result.reinserts).toEqual([{ trackId: 'A', position: 3 }]);
  });

  it('counts removed occurrences when clamping', () => {
    const ids = ['X', 'X', 'X', 'Y'];
    const result = plan({
      targetEntries: entries(ids),
      pendingReinserts: [{ trackId: 'A', position: 9 }],
    });
    expect(apply(ids, result)).toEqual(['X', 'Y', 'A']);
  });

  it.each(Array.from({ length: 30 }, (_, i) => i + 1))(
    'recovers the expected list from an interruption at any step (seed %i)',
    (seed) => {
      const ids = randomPlaylist(seed, 20, 8);
      const expected = firstOccurrences(ids);
      const original = plan({ targetEntries: entries(ids) });
      const states: Array<[string[], SyncPlan['reinserts']]> = [];
      // Only some uris deleted (the removal is batched), so nothing was reinserted yet.
      for (let k = 0; k <= original.toRemove.length; k++) {
        states.push([removeAll(ids, original.toRemove.slice(0, k)), original.reinserts]);
      }
      // All deleted, and the first j reinserts done and dropped from pending.
      const removed = removeAll(ids, original.toRemove);
      for (let j = 0; j <= original.reinserts.length; j++) {
        states.push([insert(removed, original.reinserts.slice(0, j)), original.reinserts.slice(j)]);
      }
      for (const [current, pending] of states) {
        const rebuilt = plan({ targetEntries: entries(current), pendingReinserts: pending });
        expect(apply(current, rebuilt)).toEqual(expected);
      }
    },
  );
});
