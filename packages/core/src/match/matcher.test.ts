import { describe, expect, it } from 'vitest';
import type { Track } from '../model';
import { cacheEntryFor, matchFromCache, pickBestMatch, toTrackQuery } from './matcher';
import type { MatchCacheEntry, MatchResult } from './types';

const track = (overrides: Partial<Track> = {}): Track => ({
  id: 'source',
  provider: 'spotify',
  title: 'Song',
  artists: ['Artist'],
  durationMs: 200000,
  playable: true,
  ...overrides,
});

const entry = (overrides: Partial<MatchCacheEntry> = {}): MatchCacheEntry => ({
  t: 'target',
  s: 0.9,
  m: 'fuzzy',
  at: 1,
  ...overrides,
});

describe('toTrackQuery', () => {
  it('copies the searchable fields', () => {
    expect(toTrackQuery(track({ album: 'Album', isrc: 'GBARL9300135' }))).toEqual({
      key: 'source',
      title: 'Song',
      artists: ['Artist'],
      album: 'Album',
      durationMs: 200000,
      isrc: 'GBARL9300135',
      sourceProvider: 'spotify',
    });
  });
});

describe('matchFromCache', () => {
  const from = (e?: MatchCacheEntry) => matchFromCache(track(), e, 'youtube-music');

  it('returns null without an entry', () => {
    expect(from(undefined)).toBeNull();
  });

  it('reuses a manual pick as high whatever its score', () => {
    expect(from(entry({ m: 'manual', s: 0 }))).toMatchObject({
      method: 'cache',
      confidence: 'high',
      target: { id: 'target', provider: 'youtube-music', playable: true },
    });
  });

  it.each([
    [entry({ m: 'isrc', s: 1 }), 'exact'],
    [entry({ s: 0.9 }), 'high'],
    [entry({ s: 0.7 }), 'medium'],
  ])('keeps the original confidence of %o', (cached, confidence) => {
    expect(from(cached)).toMatchObject({ confidence, score: cached.s, method: 'cache' });
  });

  it('ignores a weak score', () => {
    expect(from(entry({ s: 0.5 }))).toBeNull();
  });

  it('returns a skip', () => {
    const result = from(entry({ t: '', s: 0, m: 'manual' }));
    expect(result).toMatchObject({ skipped: true, method: 'cache', confidence: 'none' });
    expect(result?.target).toBeUndefined();
  });
});

describe('pickBestMatch', () => {
  it('breaks ties by duration delta, then by rank', () => {
    const result = pickBestMatch(track(), [
      track({ id: 'unknown', durationMs: undefined, title: 'Nope' }),
      track({ id: 'further', durationMs: 201500 }),
      track({ id: 'closer', durationMs: 200500 }),
      track({ id: 'same-as-closer', durationMs: 199500 }),
    ]);
    expect(result.target?.id).toBe('closer');
    expect(result.confidence).toBe('high');
    expect(result.method).toBe('fuzzy');
    expect(result.reason).toBeUndefined();
    expect(result.candidates.map((c) => c.track.id)).toEqual([
      'same-as-closer',
      'further',
      'unknown',
    ]);
  });

  it('ignores unplayable candidates', () => {
    const result = pickBestMatch(track({ isrc: 'GBARL9300135' }), [
      track({ id: 'gone', isrc: 'GBARL9300135', playable: false }),
      track({ id: 'here' }),
    ]);
    expect(result.target?.id).toBe('here');
    expect(result.candidates).toEqual([]);
  });

  it('keeps the top 3 overall when unmatched', () => {
    const result = pickBestMatch(
      track(),
      ['a', 'b', 'c', 'd'].map((id) => track({ id, title: 'Song (Live)' })),
    );
    expect(result).toMatchObject({ confidence: 'none', reason: 'not_found' });
    expect(result.target).toBeUndefined();
    expect(result.score).toBeGreaterThan(0);
    expect(result.candidates.map((c) => c.track.id)).toEqual(['a', 'b', 'c']);
  });

  it('reports not_found without candidates', () => {
    expect(pickBestMatch(track(), [])).toMatchObject({
      score: 0,
      confidence: 'none',
      reason: 'not_found',
      candidates: [],
    });
  });
});

describe('cacheEntryFor', () => {
  const result = (overrides: Partial<MatchResult> = {}): MatchResult => ({
    sourceTrackId: 'source',
    source: track(),
    target: track({ id: 'target' }),
    score: 0.75,
    method: 'fuzzy',
    confidence: 'medium',
    candidates: [],
    ...overrides,
  });

  it('stores a medium match', () => {
    expect(cacheEntryFor(result(), 5)).toEqual({ t: 'target', s: 0.75, m: 'fuzzy', at: 5 });
  });

  it('stores nothing for an unmatched track', () => {
    expect(cacheEntryFor(result({ confidence: 'none', target: undefined }), 5)).toBeNull();
  });

  it('does not write a cache hit back', () => {
    const hit = matchFromCache(track(), entry({ m: 'manual', s: 0.4 }), 'spotify');
    expect(hit && cacheEntryFor(hit, 5)).toBeNull();
    const skip = matchFromCache(track(), entry({ t: '', s: 0, m: 'manual' }), 'spotify');
    expect(skip && cacheEntryFor(skip, 5)).toBeNull();
  });

  it('stores a manual skip', () => {
    const skip = result({
      skipped: true,
      method: 'manual',
      confidence: 'none',
      target: undefined,
    });
    expect(cacheEntryFor(skip, 5)).toEqual({ t: '', s: 0, m: 'manual', at: 5 });
  });
});
