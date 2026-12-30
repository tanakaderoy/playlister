import { matchCacheKey } from '../match/matcher';
import type { MatchCacheEntry, MatchResult } from '../match/types';
import type { Track } from '../model';

export type ReviewDecision =
  { kind: 'accept' } | { kind: 'skip' } | { kind: 'pick'; track: Track; score?: number };

function decide(match: MatchResult, decision: ReviewDecision): MatchResult | null {
  const manual = { method: 'manual' as const, skipped: false };
  switch (decision.kind) {
    case 'accept':
      return match.target ? { ...match, ...manual, confidence: 'high' } : null;
    case 'skip':
      return { ...match, ...manual, target: undefined, skipped: true, confidence: 'none' };
    case 'pick':
      return {
        ...match,
        ...manual,
        target: decision.track,
        score: decision.score ?? 1,
        confidence: 'high',
        reason: undefined,
      };
  }
}

/** Folds the user's review choices into the matches. Neither argument is mutated. */
export function applyReviewDecisions(
  matches: Record<string, MatchResult>,
  decisions: Record<string, ReviewDecision>,
  now: number,
): { matches: Record<string, MatchResult>; cacheUpdates: Record<string, MatchCacheEntry> } {
  const next = { ...matches };
  const cacheUpdates: Record<string, MatchCacheEntry> = {};

  for (const [sourceId, decision] of Object.entries(decisions)) {
    const match = matches[sourceId];
    if (!match) continue;
    const decided = decide(match, decision);
    if (!decided) continue;
    next[sourceId] = decided;
    cacheUpdates[matchCacheKey(match.source)] = decided.target
      ? { t: decided.target.id, s: decided.score, m: 'manual', at: now }
      : { t: '', s: 0, m: 'manual', at: now };
  }
  return { matches: next, cacheUpdates };
}
