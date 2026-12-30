// Pure data and helpers for MatchReviewRow (docs/design/components.md). No react-native imports.
import { percent } from './format';

export interface MatchCandidate {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  artworkUrl?: string;
  confidence: number;
}

export type MatchDecision = 'accepted' | 'skipped' | { pickedId: string };

const DURATION_TOLERANCE_MS = 5000;

const normalize = (artist: string) => artist.trim().toLowerCase();

/** Which parts of the candidate differ from the source (shown in warning color, weight 600). */
export function diffFields(
  source: { artist: string; durationMs?: number },
  cand: { artist: string; durationMs?: number },
): { artist: boolean; duration: boolean } {
  return {
    artist: normalize(source.artist) !== normalize(cand.artist),
    duration:
      source.durationMs !== undefined &&
      cand.durationMs !== undefined &&
      Math.abs(source.durationMs - cand.durationMs) > DURATION_TOLERANCE_MS,
  };
}

/** The accessibility label of the whole card. The position is left out unless both parts are known. */
export function reviewLabel(
  source: { title: string; artist: string },
  candidate?: { title: string; artist: string; confidence: number },
  index?: number,
  total?: number,
): string {
  const position = index !== undefined && total !== undefined ? `Track ${index} of ${total}: ` : '';
  const match = candidate
    ? `Best match: ${candidate.title}${candidate.artist ? ` by ${candidate.artist}` : ''}, ${percent(candidate.confidence).replace('%', ' percent')}.`
    : 'No match found.';
  return `${position}${source.title} by ${source.artist}. ${match}`;
}

/** The candidate a decision refers to, if it is one of the known ones. */
export function chosenCandidate(
  decision: Exclude<MatchDecision, 'skipped'>,
  candidate?: MatchCandidate,
  alternatives: MatchCandidate[] = [],
): MatchCandidate | undefined {
  if (decision === 'accepted') return candidate;
  return [candidate, ...alternatives].find((c) => c?.id === decision.pickedId);
}
