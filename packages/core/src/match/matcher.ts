import { hasPositionalId } from '../dedupe';
import type { ProviderId, Track } from '../model';
import type { TrackQuery } from '../providers/types';
import { confidenceFor, scoreCandidate, THRESHOLDS } from './score';
import type { MatchCacheEntry, MatchResult } from './types';

const MAX_ALTERNATIVES = 3;

export function toTrackQuery(t: Track): TrackQuery {
  return {
    key: t.id,
    title: t.title,
    artists: t.artists,
    album: t.album,
    durationMs: t.durationMs,
    isrc: t.isrc,
    sourceProvider: t.provider,
  };
}

/**
 * The key of a track in the match cache. A positional id would hand one file's match to whatever
 * takes its place, so such a track is remembered by what it is.
 */
export function matchCacheKey(t: Track): string {
  return hasPositionalId(t) ? `file:${JSON.stringify([t.title, t.artists, t.durationMs])}` : t.id;
}

/** Returns a MatchResult from a cache entry, or null if the entry must not be reused. */
export function matchFromCache(
  source: Track,
  entry: MatchCacheEntry | undefined,
  targetProvider: ProviderId,
): MatchResult | null {
  if (!entry) return null;
  const base = {
    sourceTrackId: source.id,
    source,
    score: entry.s,
    method: 'cache' as const,
    candidates: [],
  };
  if (entry.t === '') return { ...base, confidence: 'none', skipped: true };
  if (entry.m !== 'manual' && entry.m !== 'isrc' && entry.s < THRESHOLDS.medium) return null;
  return {
    ...base,
    confidence: confidenceFor(entry.s, entry.m),
    // The plan only needs the target id.
    target: {
      id: entry.t,
      provider: targetProvider,
      title: '',
      artists: ['Unknown Artist'],
      playable: true,
    },
  };
}

function durationDelta(a: Track, b: Track): number {
  if (a.durationMs === undefined || b.durationMs === undefined) return Number.POSITIVE_INFINITY;
  return Math.abs(a.durationMs - b.durationMs);
}

export function pickBestMatch(source: Track, candidates: Track[]): MatchResult {
  const ranked = candidates
    .filter((track) => track.playable)
    .map((track) => ({
      track,
      ...scoreCandidate(source, track),
      delta: durationDelta(source, track),
    }))
    // The sort is stable, so full ties keep the provider's order. Two unknown deltas give NaN,
    // which also counts as a tie.
    .sort((a, b) => b.score - a.score || a.delta - b.delta || 0);

  const best = ranked[0];
  const confidence = best ? confidenceFor(best.score, best.method) : 'none';
  const matched = confidence !== 'none';
  return {
    sourceTrackId: source.id,
    source,
    target: matched ? best?.track : undefined,
    score: best?.score ?? 0,
    method: best?.method ?? 'fuzzy',
    confidence,
    candidates: ranked
      .slice(matched ? 1 : 0)
      .slice(0, MAX_ALTERNATIVES)
      .map(({ track, score }) => ({ track, score })),
    reason: matched ? undefined : 'not_found',
  };
}

export function cacheEntryFor(result: MatchResult, now: number): MatchCacheEntry | null {
  // Writing a cache hit back would turn a manual pick into one that can be rejected.
  if (result.method === 'cache') return null;
  if (result.skipped) {
    return result.method === 'manual' ? { t: '', s: 0, m: 'manual', at: now } : null;
  }
  if (result.confidence === 'none' || !result.target) return null;
  return { t: result.target.id, s: result.score, m: result.method, at: now };
}
