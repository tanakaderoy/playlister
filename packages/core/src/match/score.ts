import type { Track } from '../model';
import { dice, normalizeArtists, type ParsedTitle, parseTitle } from './normalize';
import type { MatchConfidence, MatchMethod } from './types';

export const THRESHOLDS = { high: 0.85, medium: 0.7 } as const;

const VERSION_PENALTY = -0.35;
const SONG_BONUS = 0.03;
/** Word sets must be this long, and this close in size, for `tokenSet` to count. */
const TOKEN_SET_MIN_WORDS = 2;
const TOKEN_SET_MIN_RATIO = 0.6;
const MIN_ARTIST_SCORE = 0.5;
/** Below this, names are only alike, such as "Mas Musiq" and "IV Musiq". */
const SAME_ARTIST_SCORE = 0.8;
const MIN_TITLE_SCORE = 0.6;
/** How far below a threshold a capped score lands. */
const CAP_MARGIN = 0.001;

const wordSet = (s: string): Set<string> => new Set(s.split(/\s+/).filter(Boolean));

const sameSet = <T>(a: Set<T>, b: Set<T>): boolean =>
  a.size === b.size && [...a].every((item) => b.has(item));

/** |A∩B| / min(|A|,|B|) over whitespace-separated word sets; 0 if either is empty. */
export function tokenSet(a: string, b: string): number {
  const left = wordSet(a);
  const right = wordSet(b);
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

/** All names as one string, the same however a provider split or spelled "&", "and" and "the". */
const joinArtists = (names: string[]): string =>
  names
    .join(' ')
    .split(' ')
    .filter((word) => word !== 'and' && word !== 'the')
    .join(' ');

function titleScore(a: string, b: string): number {
  const sizes = [wordSet(a).size, wordSet(b).size];
  const smaller = Math.min(...sizes);
  const comparable =
    smaller >= TOKEN_SET_MIN_WORDS && smaller / Math.max(...sizes) >= TOKEN_SET_MIN_RATIO;
  return comparable ? Math.max(dice(a, b), tokenSet(a, b) * 0.95) : dice(a, b);
}

/** Both are remixes or edits, but not evidently the same one. */
function differentRemix(a: ParsedTitle, b: ParsedTitle): boolean {
  const shared = (['remix', 'edit'] as const).some((tag) => a.tags.has(tag) && b.tags.has(tag));
  return shared && !sameSet(wordSet(a.core), wordSet(b.core));
}

export function scoreCandidate(source: Track, candidate: Track): ScoreBreakdown {
  if (source.isrc && source.isrc === candidate.isrc) {
    return { score: 1, method: 'isrc', title: 1, artist: 1, duration: 1, penalty: 0 };
  }

  const s = parseTitle(source.title, source.artists, source.provider);
  const c = parseTitle(candidate.title, candidate.artists, candidate.provider);
  const title = titleScore(s.core, c.core);

  const sourceArtists = normalizeArtists(source.artists, source.provider);
  const candidateArtists = [
    ...new Set([...normalizeArtists(candidate.artists, candidate.provider), ...c.featured]),
  ];
  // A band name such as "Earth, Wind & Fire" may be split on one side only, so compare it whole too.
  const sourceJoined = joinArtists(sourceArtists);
  const candidateJoined = joinArtists(normalizeArtists(candidate.artists, candidate.provider));
  const similarity = Math.max(
    dice(sourceJoined, candidateJoined),
    ...sourceArtists.map((x) => dice(x, candidateJoined)),
    ...candidateArtists.map((y) => dice(sourceJoined, y)),
    ...sourceArtists.flatMap((x) => candidateArtists.map((y) => dice(x, y))),
  );
  const samePrimary =
    (sourceArtists[0] !== undefined && sourceArtists[0] === candidateArtists[0]) ||
    (sourceJoined !== '' && sourceJoined === candidateJoined);
  const artist = Math.min(1, similarity + (samePrimary ? 0.1 : 0));

  const duration = durationScore(source.durationMs, candidate.durationMs);
  const sameVersion = sameSet(s.tags, c.tags) && sameSet(s.numbers, c.numbers);
  const penalty = sameVersion ? 0 : VERSION_PENALTY;
  const kindBonus = candidate.ytKind === 'song' ? SONG_BONUS : 0;

  const total = 0.5 * title + 0.3 * artist + 0.2 * duration + penalty + kindBonus;
  const looseArtist = artist < SAME_ARTIST_SCORE;
  const different =
    title < MIN_TITLE_SCORE || artist < MIN_ARTIST_SCORE || (looseArtist && duration === 0);
  const uncertain = looseArtist || s.dropped !== c.dropped || differentRemix(s, c);
  const cap = Math.min(
    1,
    different ? THRESHOLDS.medium - CAP_MARGIN : 1,
    uncertain ? THRESHOLDS.high - CAP_MARGIN : 1,
  );
  const score = Math.min(cap, Math.max(0, total));
  return { score, method: 'fuzzy', title, artist, duration, penalty };
}

/** A manual pick is the user's own choice, so it is `high` whatever its score. */
export function confidenceFor(score: number, method: MatchMethod): MatchConfidence {
  if (method === 'isrc') return 'exact';
  if (method === 'manual' || score >= THRESHOLDS.high) return 'high';
  return score >= THRESHOLDS.medium ? 'medium' : 'none';
}
