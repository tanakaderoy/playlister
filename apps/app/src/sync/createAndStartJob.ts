import { createJob, type SyncJob, type SyncOptions, type SyncTarget } from '@playlister/core';
import { useJobs } from '../state/jobs';
import { jobsRepo, linksRepo } from '../storage';
import { runner } from './runner';

export interface StartJobInput {
  source: SyncJob['source'];
  target: SyncTarget;
  options: SyncOptions;
  sourceUrl?: string;
  ytBackend?: 'innertube' | 'data-api';
  linkId?: string;
}

/** Stores a new job and starts it without waiting for it. Returns its id. */
export async function createAndStartJob(input: StartJobInput): Promise<string> {
  const { sourceUrl } = input;
  // The job keeps `sourceUrl`: a playlist that is still to be created gets its link from the engine.
  const job = createJob({ ...input, now: Date.now() });
  await jobsRepo.save(job);
  useJobs.getState().upsert(job);

  const { source, target, options } = job;
  if (sourceUrl && target.playlistId) {
    await linksRepo.upsert({
      id: job.linkId,
      source: { provider: source.provider, playlistId: source.playlistId },
      target: { provider: target.provider, playlistId: target.playlistId },
      name: source.name,
      targetName: target.name,
      sourceUrl,
      options,
    });
  }

  // When it cannot start, for example because the target is busy, it stays stored and not running.
  runner.start(job.id).catch((error: unknown) => console.warn('Could not start the job.', error));
  return job.id;
}
