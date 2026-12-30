import type { Track } from '../model';

export type MatchMethod = 'isrc' | 'fuzzy' | 'cache' | 'manual';
export type MatchConfidence = 'exact' | 'high' | 'medium' | 'none';

export interface MatchResult {
  sourceTrackId: string;
  source: Track;
  /** Chosen target track; undefined when unmatched or user-skipped. */
  target?: Track;
  score: number; // 0..1
  method: MatchMethod;
  confidence: MatchConfidence;
  /** Up to 3 best alternatives (for the review screen). */
  candidates: Array<{ track: Track; score: number }>;
  /** User chose "skip this track". */
  skipped?: boolean;
  /** Why the track is unmatched. 'unplayable' = local file / unavailable in source. */
  reason?: 'unplayable' | 'not_found';
}

export interface MatchCacheEntry {
  t: string; // target track id ('' = user said skip)
  s: number; // score
  m: MatchMethod;
  at: number; // epoch ms
}
/** Persisted under `match:<sourceProvider>:<targetProvider>` as Record<sourceTrackId, MatchCacheEntry>. */
export type MatchCache = Record<string, MatchCacheEntry>;
