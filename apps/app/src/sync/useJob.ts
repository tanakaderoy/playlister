import {
  createEtaEstimator,
  getJobProgress,
  type JobProgress,
  type SyncJob,
} from '@playlister/core';
import { useEffect, useMemo, useRef } from 'react';
import { useJobs } from '../state/jobs';
import { jobsRepo } from '../storage';

export function useJob(jobId: string): {
  /** undefined while loading, null when there is no such job. */
  job: SyncJob | null | undefined;
  progress: JobProgress | null;
  etaSeconds: number | undefined;
  /** Running in this app or tab. An active job that is not running is waiting. */
  running: boolean;
} {
  const stored = useJobs((state) => state.jobs[jobId]);
  const loaded = useJobs((state) => state.loaded);
  const running = useJobs((state) => state.running[jobId] ?? false);
  const job = stored ?? (loaded ? null : undefined);
  const progress = useMemo(() => (stored ? getJobProgress(stored) : null), [stored]);

  // Another tab may have created the job after the list was loaded.
  useEffect(() => {
    if (stored) return;
    jobsRepo
      .get(jobId)
      .then((found) => found && useJobs.getState().upsert(found))
      .catch((error: unknown) => console.warn('Could not load the job.', error));
  }, [jobId, stored]);

  const estimator = useRef<{ jobId: string; eta: ReturnType<typeof createEtaEstimator> }>(null);
  const etaSeconds = useMemo(() => {
    // Time spent stopped must not count towards the rate.
    if (!running || !progress) {
      estimator.current = null;
      return undefined;
    }
    if (estimator.current?.jobId !== jobId) {
      estimator.current = { jobId, eta: createEtaEstimator() };
    }
    return estimator.current.eta.update(progress.overall, Date.now());
  }, [jobId, progress, running]);

  return { job, progress, etaSeconds, running };
}
