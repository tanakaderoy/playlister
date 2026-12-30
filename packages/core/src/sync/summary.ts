import { notFoundRows } from './export';
import type { SyncJob } from './types';

/**
 * What a completed job did. Every source track is in exactly one of `added`, `alreadyPresent`,
 * `sameSong`, `notAdded` and `notFound`.
 */
export interface JobSummary {
  added: number;
  alreadyPresent: number;
  /** The rows of `notFoundRows`: not found, unavailable and skipped. */
  notFound: number;
  /** How many of `notFound` the user skipped. */
  skipped: number;
  /** Tracks matched to a song that another source track already added. */
  sameSong: number;
  /** Tracks that were sent but are not in the target. */
  notAdded: number;
  /** Copies removed from the target. */
  duplicatesRemoved: number;
}

export function summarizeJob(job: SyncJob): JobSummary {
  const rows = notFoundRows(job);
  const added = job.stats.added;
  const alreadyPresent = job.plan?.alreadyPresent ?? 0;

  // A completed job holds the last read of its target.
  const present = new Set(job.targetEntries.map((e) => e.track.id));
  const missing = new Set(job.plan?.toAdd.filter((id) => !present.has(id)));
  const notAdded = job.sourceTracks.filter((track) => {
    const match = job.matches[track.id];
    if (!match?.target || match.skipped || match.confidence === 'none') return false;
    return missing.has(match.target.id);
  }).length;

  // Tracks that were not looked for are not among the source tracks, so `sourceCount` lacks them.
  const listed = new Set(job.sourceTracks.map((t) => t.id));
  const unlisted = job.plan?.unmatched.filter((m) => !listed.has(m.sourceTrackId)).length ?? 0;
  const total = (job.plan?.sourceCount ?? 0) + unlisted;
  // Older jobs may have counted `added` short, so the rest would not mean anything.
  const sameSong =
    job.plannedAdds === undefined
      ? 0
      : Math.max(0, total - rows.length - added - alreadyPresent - notAdded);

  return {
    added,
    alreadyPresent,
    notFound: rows.length,
    skipped: rows.filter((row) => row.reason === 'skipped').length,
    sameSong,
    notAdded,
    duplicatesRemoved: job.stats.removed,
  };
}
