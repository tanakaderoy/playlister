import type { Track } from '../model';
import { dice, normalizeArtists, parseTitle } from './normalize';
import type { MatchConfidence, MatchMethod } from './types';

export const THRESHOLDS = { high: 0.85, medium: 0.7 } as const;

const VERSION_PENALTY = -0.35;
const SONG_BONUS = 0.03;

/** |A∩B| / min(|A|,|B|) over whitespace-separated word sets; 0 if either is empty. */
export function tokenSet(a: string, b: string): number {
  const left = new Set(a.split(/\s+/).filter(Boolean));
  const right = new Set(b.split(/\s+/).filter(Boolean));
  if (left.size === 0 || right.size === 0) return 0;
  const shared = [...left].filter((token) => right.has(token)).length;
  return shared / Math.min(left.size, right.size);
}

export function durationScore(a?: number, b?: number): number {
  if (a === undefined || b === undefined) return 0.5;
  const delta = Math.abs(a - b);
  if (delta <= 2000) return 1;
  if (delta <= 5000) return 0.8;
  if (delta <= 10000) return 0.5;
  if (delta <= 20000) return 0.2;
  return 0;
}

export interface ScoreBreakdown {
  score: number;
  method: 'isrc' | 'fuzzy';
  title: number;
  artist: number;
  duration: number;
  penalty: number;
}

export function scoreCandidate(source: Track, candidate: Track): ScoreBreakdown {
  if (source.isrc && source.isrc === candidate.isrc) {
    return { score: 1, method: 'isrc', title: 1, artist: 1, duration: 1, penalty: 0 };
  }

  const s = parseTitle(source.title, source.artists, source.provider);
  const c = parseTitle(candidate.title, candidate.artists, candidate.provider);
  const title = Math.max(dice(s.core, c.core), tokenSet(s.core, c.core) * 0.95);

  const sourceArtists = normalizeArtists(source.artists, source.provider);
  const candidateArtists = [
    ...new Set([...normalizeArtists(candidate.artists, candidate.provider), ...c.featured]),
  ];
  const similarity = Math.max(
    0,
    ...sourceArtists.flatMap((x) => candidateArtists.map((y) => dice(x, y))),
  );
  const samePrimary =
    sourceArtists[0] !== undefined && sourceArtists[0] === candidateArtists[0] ? 0.1 : 0;
  const artist = Math.min(1, similarity + samePrimary);

  const duration = durationScore(source.durationMs, candidate.durationMs);
  const sameTags = s.tags.size === c.tags.size && [...s.tags].every((tag) => c.tags.has(tag));
  const penalty = sameTags ? 0 : VERSION_PENALTY;
  const kindBonus = candidate.ytKind === 'song' ? SONG_BONUS : 0;

  const total = 0.5 * title + 0.3 * artist + 0.2 * duration + penalty + kindBonus;
  const score = Math.min(1, Math.max(0, total));
  return { score, method: 'fuzzy', title, artist, duration, penalty };
}

/** A manual pick is the user's own choice, so it is `high` whatever its score. */
export function confidenceFor(score: number, method: MatchMethod): MatchConfidence {
  if (method === 'isrc') return 'exact';
  if (method === 'manual' || score >= THRESHOLDS.high) return 'high';
  return score >= THRESHOLDS.medium ? 'medium' : 'none';
}
