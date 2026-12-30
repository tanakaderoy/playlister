import type { MatchResult, ProviderId, ReviewDecision, SyncJob, Track } from '@playlister/core';
import {
  type MatchCandidate,
  type MatchReviewRowProps,
  type MatchStatus,
  statusForConfidence,
} from '@playlister/ui';
import { toServiceId } from '../../lib/services';
import type { Decisions } from '../../state/review';

/** D11 */
const MAX_ALTERNATIVES = 3;

export interface ReviewItem {
  /** The source track's id, which decisions are keyed by. */
  id: string;
  source: Track;
  /** Undefined while the track has not been matched yet. */
  match?: MatchResult;
  /** Set on the tracks that are to be reviewed. */
  review?: 'low' | 'notFound';
}

export interface ReviewItems {
  all: ReviewItem[];
  /** Low-confidence and not-found tracks, in source order. */
  review: ReviewItem[];
}

/**
 * At the review these are the plan's flagged and unmatched tracks. At any other time there is no
 * current plan, so they are read from the matches.
 */
export function reviewItems(job: SyncJob): ReviewItems {
  const kinds = new Map<string, 'low' | 'notFound'>();
  if (job.phase === 'awaiting_review' && job.plan) {
    for (const match of job.plan.flagged) kinds.set(match.sourceTrackId, 'low');
    for (const match of job.plan.unmatched) {
      // A skip remembered from an earlier transfer is not asked about again.
      if (match.reason !== 'unplayable' && !match.skipped) {
        kinds.set(match.sourceTrackId, 'notFound');
      }
    }
  } else {
    for (const match of Object.values(job.matches)) {
      if (match.reason === 'unplayable' || match.skipped || match.method === 'manual') continue;
      if (match.confidence === 'medium') kinds.set(match.sourceTrackId, 'low');
      if (match.confidence === 'none') kinds.set(match.sourceTrackId, 'notFound');
    }
  }

  const item = (source: Track): ReviewItem => ({
    id: source.id,
    source,
    match: job.matches[source.id],
    review: kinds.get(source.id),
  });
  const all = job.sourceTracks.map(item);
  // Tracks that cannot be played are not kept among the source tracks.
  const listed = new Set(all.map((entry) => entry.id));
  for (const match of Object.values(job.matches)) {
    if (!listed.has(match.sourceTrackId)) all.push(item(match.source));
  }
  return { all, review: all.filter((entry) => entry.review) };
}

export const artistsOf = (track: Track) => track.artists.join(', ');

/** A cached match carries only the id of its track, so there is no title to show. */
const isFromCache = (track: Track) => track.title === '';

export function toCandidate(track: Track, score: number): MatchCandidate {
  const cached = isFromCache(track);
  return {
    id: track.id,
    title: cached ? 'Matched in an earlier transfer' : track.title,
    artist: cached ? '' : artistsOf(track),
    album: track.album,
    durationMs: track.durationMs,
    confidence: score,
  };
}

/** The match on offer: the chosen track, or else the closest one that was found. */
export function bestOf(
  match: MatchResult | undefined,
): { track: Track; score: number } | undefined {
  if (match?.target) return { track: match.target, score: match.score };
  return match?.candidates[0];
}

export function toRowProps(
  result: MatchResult,
  decision: ReviewDecision | undefined,
  target: ProviderId,
): Pick<MatchReviewRowProps, 'source' | 'target' | 'candidate' | 'alternatives' | 'decision'> {
  const { source } = result;
  const best = bestOf(result);
  const candidate = best && toCandidate(best.track, best.score);
  const alternatives = result.candidates
    .slice(0, MAX_ALTERNATIVES)
    .map(({ track, score }) => toCandidate(track, score));
  if (decision?.kind === 'pick') {
    // A pick from the live search is not one of the known alternatives.
    alternatives.push(toCandidate(decision.track, decision.score ?? 1));
  }

  return {
    source: {
      title: source.title,
      artist: artistsOf(source),
      album: source.album,
      durationMs: source.durationMs,
      service: toServiceId(source.provider),
    },
    target: toServiceId(target),
    candidate,
    alternatives,
    decision:
      decision === undefined
        ? undefined
        : decision.kind === 'accept'
          ? 'accepted'
          : decision.kind === 'skip'
            ? 'skipped'
            : { pickedId: decision.track.id },
  };
}

/**
 * Accepting a match that core did not choose by itself has to say which track: core ignores
 * `accept` for a match without a target.
 */
export function acceptDecision(match: MatchResult | undefined): ReviewDecision | undefined {
  if (match?.target) return { kind: 'accept' };
  const best = bestOf(match);
  return best && { kind: 'pick', track: best.track, score: best.score };
}

/** The status chip of a track, taking the decision about it into account. */
export function trackStatus(
  item: ReviewItem,
  decision: ReviewDecision | undefined,
): { status: MatchStatus; confidence?: number } {
  if (decision) return { status: decision.kind === 'skip' ? 'skipped' : 'matched' };
  const { match, review } = item;
  if (!match) return { status: 'pending' };
  if (match.skipped) return { status: 'skipped' };
  if (review === 'notFound' || match.reason === 'unplayable') return { status: 'notFound' };
  const status = review === 'low' ? 'low' : statusForConfidence(match.confidence);
  return { status, confidence: match.method === 'manual' ? undefined : match.score };
}

/** Whether a job that has left the review did so with these choices. */
export function wasApplied(job: SyncJob, decisions: Decisions): boolean {
  return Object.entries(decisions).every(([id, decision]) => {
    const match = job.matches[id];
    if (!match) return true;
    if (match.method !== 'manual') return false;
    if (decision.kind === 'skip') return !!match.skipped;
    return decision.kind === 'accept' ? !!match.target : match.target?.id === decision.track.id;
  });
}
