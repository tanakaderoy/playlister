import { findTargetDuplicates, recordingLookup } from '../dedupe';
import type { MatchResult } from '../match/types';
import type { PlaylistEntry, ProviderId, Track } from '../model';
import type { RemoveTarget } from '../providers/types';
import type { SyncPlan } from './types';

export interface BuildSyncPlanInput {
  /** Deduped, in order, including the unplayable ones that were looked for. */
  sourceTracks: Track[];
  /** By source track id; also contains the tracks that were not looked for. */
  matches: Record<string, MatchResult>;
  /** [] if the target will be created. */
  targetEntries: PlaylistEntry[];
  targetProvider: ProviderId;
  aggressiveDedupe: boolean;
  /** D4: false => no removals. */
  removeDuplicates: boolean;
  /** D24: left over from an interrupted run. */
  pendingReinserts?: SyncPlan['reinserts'];
  /** Tracks in the target that the running job put there; they were not already present. */
  ownAdds?: ReadonlySet<string>;
}

interface Removals {
  toRemove: RemoveTarget[];
  reinserts: SyncPlan['reinserts'];
  /** How many occurrences disappear from the playlist, before any reinsert. */
  removedCount: number;
}

/**
 * Spotify deletes every occurrence of a URI, so each duplicated id is removed once and, unless all
 * of its occurrences are extras, one copy is put back where the first one was.
 */
function removeByUri(entries: PlaylistEntry[], extras: PlaylistEntry[]): Removals {
  const extraEntries = new Set(extras);
  const duplicated = new Set(extras.map((e) => e.track.id));
  const seen = new Set<string>();
  const toRemove: RemoveTarget[] = [];
  const reinserts: SyncPlan['reinserts'] = [];
  let removedCount = 0;
  // Occurrences before the current one that are not coming back.
  let gone = 0;

  for (const entry of [...entries].sort((a, b) => a.position - b.position)) {
    const trackId = entry.track.id;
    if (!duplicated.has(trackId)) continue;
    removedCount += 1;
    if (seen.has(trackId)) {
      gone += 1;
      continue;
    }
    seen.add(trackId);
    toRemove.push({ trackId, position: entry.position });
    if (extraEntries.has(entry)) gone += 1;
    else reinserts.push({ trackId, position: entry.position - gone });
  }
  return { toRemove, reinserts, removedCount };
}

/**
 * Soft duplicates are different ids, so removing one that a source track matches would make the
 * next sync add it again. Its first occurrence is kept instead.
 */
function keepMatched(
  entries: PlaylistEntry[],
  extras: PlaylistEntry[],
  matches: Record<string, MatchResult>,
): PlaylistEntry[] {
  const matched = new Set(Object.values(matches).map((m) => m.target?.id));
  const extraEntries = new Set(extras);
  const kept = new Set(entries.filter((e) => !extraEntries.has(e)).map((e) => e.track.id));
  return extras.filter(({ track: { id } }) => {
    if (!matched.has(id) || kept.has(id)) return true;
    kept.add(id);
    return false;
  });
}

function planRemovals(input: BuildSyncPlanInput): Removals {
  const { targetEntries } = input;
  if (!input.removeDuplicates || targetEntries.length === 0) {
    return { toRemove: [], reinserts: [], removedCount: 0 };
  }
  const extras = keepMatched(
    targetEntries,
    findTargetDuplicates(targetEntries, { soft: input.aggressiveDedupe }),
    input.matches,
  );
  if (input.targetProvider === 'spotify') return removeByUri(targetEntries, extras);
  const toRemove = extras.map((e) => ({
    trackId: e.track.id,
    entryId: e.entryId,
    position: e.position,
  }));
  return { toRemove, reinserts: [], removedCount: toRemove.length };
}

/** D24: pending reinserts whose track is missing from the target, one per id, ascending. */
function missingReinserts(
  pending: SyncPlan['reinserts'],
  present: Set<string>,
): SyncPlan['reinserts'] {
  const byId = new Map<string, number>();
  for (const { trackId, position } of [...pending].sort((a, b) => a.position - b.position)) {
    if (!present.has(trackId) && !byId.has(trackId)) byId.set(trackId, position);
  }
  return [...byId].map(([trackId, position]) => ({ trackId, position }));
}

export function buildSyncPlan(input: BuildSyncPlanInput): SyncPlan {
  const { sourceTracks, matches, targetEntries } = input;
  const present = new Set(targetEntries.map((e) => e.track.id));
  const restores = missingReinserts(input.pendingReinserts ?? [], present);
  for (const { trackId } of restores) present.add(trackId);
  // Without the job's own adds, so that an interrupted run ends like an uninterrupted one.
  const hasRecording = recordingLookup(
    targetEntries.map((e) => e.track).filter((t) => !input.ownAdds?.has(t.id)),
  );

  // A greyed-out track that the user has already replaced in the source is one song, not two.
  const copied = recordingLookup(
    sourceTracks.flatMap((source) => {
      const match = matches[source.id];
      const used =
        source.playable && match?.target && !match.skipped && match.confidence !== 'none';
      return used && match.target ? [source, match.target] : [];
    }),
  );

  const toAdd = new Set<string>();
  const unmatched: MatchResult[] = [];
  const flagged: MatchResult[] = [];
  let alreadyPresent = 0;

  for (const source of sourceTracks) {
    const match = matches[source.id];
    if (match?.reason === 'unplayable' && !match.skipped) {
      if (hasRecording(source)) {
        alreadyPresent += 1;
        continue;
      }
      if (copied(source)) continue;
    }
    if (!match || match.skipped || !match.target || match.confidence === 'none') {
      unmatched.push(
        match ?? {
          sourceTrackId: source.id,
          source,
          score: 0,
          method: 'fuzzy',
          confidence: 'none',
          candidates: [],
          reason: 'not_found',
        },
      );
      continue;
    }
    const { id } = match.target;
    // A cached match was already shown for review in an earlier sync; don't ask again once added.
    // When the target holds the source's own recording, there is nothing to decide either.
    const sourcePresent = !present.has(id) && hasRecording(source);
    const sameSong = !source.playable && (copied(source) || copied(match.target));
    const settled =
      match.method === 'manual' ||
      (match.method === 'cache' && present.has(id)) ||
      sourcePresent ||
      sameSong;
    if (match.confidence === 'medium' && !settled) flagged.push(match);
    if (present.has(id)) {
      if (!input.ownAdds?.has(id)) alreadyPresent += 1;
    } else if (sourcePresent || hasRecording(match.target)) alreadyPresent += 1;
    else if (!sameSong) toAdd.add(id);
  }
  const listed = new Set(sourceTracks.map((t) => t.id));
  unmatched.push(
    ...Object.values(matches).filter(
      (m) => m.reason === 'unplayable' && !listed.has(m.sourceTrackId),
    ),
  );

  const { toRemove, reinserts, removedCount } = planRemovals(input);
  // From the positions, because items the provider had to skip still take up a place.
  const targetLength = targetEntries.reduce((max, e) => Math.max(max, e.position + 1), 0);
  const remaining = targetLength - removedCount;
  for (const { trackId, position } of restores) {
    reinserts.push({ trackId, position: Math.min(position, remaining + reinserts.length) });
  }

  return {
    toAdd: [...toAdd],
    toRemove,
    reinserts,
    unmatched,
    flagged,
    alreadyPresent,
    sourceCount: sourceTracks.length,
  };
}

export function needsReviewCount(plan: SyncPlan): number {
  return (
    plan.flagged.length +
    plan.unmatched.filter((m) => m.reason !== 'unplayable' && !m.skipped).length
  );
}
