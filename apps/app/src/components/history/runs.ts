import {
  getJobProgress,
  type HistoryEntry,
  isRunnable,
  type PlaylistLink,
  type SyncJob,
  TERMINAL_PHASES,
} from '@playlister/core';
import { formatCount } from '@playlister/ui';

export interface Run {
  jobId: string;
  linkId?: string;
  name: string;
  startedAt: number;
  state: 'done' | 'stopped' | 'paused' | 'running' | 'waiting';
  subtitle: string;
}

const counts = (added: number, notFound: number) =>
  `+${formatCount(added)} added · ${formatCount(notFound)} not found`;

/** How far a cancelled job got. Undefined when it had not begun to match. */
function stoppedAt(job: SyncJob): string | undefined {
  if (!job.plan && !job.matchQueue.length && !Object.keys(job.matches).length) return undefined;
  // A cancelled job no longer says which phase it was in.
  const { matching, writing } = getJobProgress({ ...job, phase: 'matching' }).phases;
  const { done, total } = writing.total ? writing : matching;
  return total ? `Stopped at ${formatCount(done)} / ${formatCount(total)}` : undefined;
}

/** `job` is missing once it has been pruned. */
export function runFromEntry(entry: HistoryEntry, job: SyncJob | undefined): Run {
  const done = entry.outcome === 'completed';
  const summary = counts(entry.stats.added, entry.stats.unmatched);
  return {
    jobId: entry.jobId,
    linkId: entry.linkId,
    name: entry.source.name,
    startedAt: entry.startedAt,
    state: done ? 'done' : 'stopped',
    subtitle: done ? summary : ((job && stoppedAt(job)) ?? summary),
  };
}

function runFromJob(job: SyncJob, running: boolean): Run {
  return {
    jobId: job.id,
    linkId: job.linkId,
    name: job.source.name,
    startedAt: job.createdAt,
    state: running ? 'running' : isRunnable(job) ? 'waiting' : 'paused',
    subtitle: counts(job.stats.added, getJobProgress(job).counts.notFound),
  };
}

/** The unfinished job to open for this link: a running one, else the most recently updated. */
export function unfinishedJob(
  link: PlaylistLink,
  jobs: SyncJob[],
  running: Record<string, true> = {},
): SyncJob | undefined {
  return jobs
    .filter((job) => !TERMINAL_PHASES.has(job.phase) && usesLink(job, link))
    .sort(
      (a, b) => Number(!!running[b.id]) - Number(!!running[a.id]) || b.updatedAt - a.updatedAt,
    )[0];
}

/** The finished runs and every unfinished job, newest first. */
export function allRuns(
  history: HistoryEntry[],
  jobs: Record<string, SyncJob>,
  running: Record<string, true>,
): Run[] {
  const runs = new Map(
    history.map((entry) => [entry.jobId, runFromEntry(entry, jobs[entry.jobId])]),
  );
  for (const job of Object.values(jobs)) {
    if (!TERMINAL_PHASES.has(job.phase)) {
      runs.set(job.id, runFromJob(job, running[job.id] ?? false));
    }
  }
  return [...runs.values()].sort((a, b) => b.startedAt - a.startedAt);
}

/** Whether this job copies the pair that the link stands for. */
export function usesLink({ linkId, source, target }: SyncJob, link: PlaylistLink): boolean {
  return (
    linkId === link.id ||
    (source.provider === link.source.provider &&
      source.playlistId === link.source.playlistId &&
      target.provider === link.target.provider &&
      target.playlistId === link.target.playlistId)
  );
}
