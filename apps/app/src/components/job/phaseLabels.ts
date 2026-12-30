import { isRunnable, type JobProgress, type ProviderId, type SyncJob } from '@playlister/core';
import { formatResumeAt, SERVICE_META, type SyncRunState } from '@playlister/ui';
import { toServiceId } from '../../lib/services';

export const serviceName = (provider: ProviderId) => SERVICE_META[toServiceId(provider)].name;

const UNKNOWN_ERROR = 'Something went wrong on our side.';

/** The panel's error banner (issue #42, design: principles "Errors"). */
export function errorMessage(job: SyncJob): string | undefined {
  const { error } = job;
  if (!error) return undefined;
  switch (error.code) {
    case 'auth_expired':
    case 'auth_invalid': {
      const service = serviceName(error.provider ?? job.target.provider);
      return `Your ${service} sign-in expired. Reconnect to continue. Progress is saved.`;
    }
    case 'not_found':
      return "We couldn't find that playlist. It may have been deleted or made private.";
    case 'forbidden':
      return error.message;
    default:
      return UNKNOWN_ERROR;
  }
}

/** The job stopped for a reason that only its details can tell. */
export const hasUnknownError = (job: SyncJob) =>
  (job.phase === 'failed' && errorMessage(job) === UNKNOWN_ERROR) ||
  (job.phase === 'paused' && job.error?.code === 'upstream_error');

export interface JobNotice {
  tone: 'info' | 'warning';
  title: string;
  body?: string;
  action?: 'reconnect' | 'retry';
}

/** "Continues tomorrow at 09:00" */
function continuesAt(resumeAt: number): string {
  const text = formatResumeAt(resumeAt, Date.now());
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * What the panel is told about the run. The engine's phase alone can mislead: an active job may not
 * be running, a job awaiting review is not working, and some pauses are not the user's.
 *
 * `waiting`: the job is in an active phase but does not run here.
 */
export function runStateFor(job: SyncJob, progress: JobProgress, waiting: boolean): SyncRunState {
  if (waiting || job.phase === 'awaiting_review') return 'pausedUser';
  // The panel's quota banner is about Google's limits only.
  if (job.phase === 'waiting_quota' && job.target.provider !== 'youtube-music') return 'pausedUser';
  return progress.runState;
}

/** Banners above the panel, for what the panel cannot say itself. */
export function noticesFor(job: SyncJob, waiting: boolean): JobNotice[] {
  const notices: JobNotice[] = [];
  const service = serviceName(job.error?.provider ?? job.target.provider);

  if (job.cancelRequested && job.phase !== 'cancelled') {
    notices.push({
      tone: 'info',
      title: 'Restoring removed tracks',
      body:
        isRunnable(job) && !waiting
          ? 'The transfer stops once they are back in the playlist.'
          : 'Resume to put them back. The transfer stops after that.',
    });
  }

  if (waiting) {
    notices.push({
      tone: 'info',
      title: 'Waiting to run',
      body: `Another transfer to ${serviceName(job.target.provider)} may be running, or this one is running in another tab.`,
    });
  } else if (job.phase === 'needs_auth') {
    notices.push({ tone: 'warning', title: `Reconnect ${service}`, action: 'reconnect' });
  } else if (job.phase === 'failed') {
    notices.push({ tone: 'warning', title: "The transfer didn't finish", action: 'retry' });
  } else if (job.error?.code === 'rate_limited') {
    notices.push({
      tone: 'warning',
      title: `${service} asked us to slow down`,
      body:
        job.resumeAt === undefined
          ? 'Wait a little, then resume. Progress is saved.'
          : `${continuesAt(job.resumeAt)}. Progress is saved.`,
    });
  } else if (job.phase === 'waiting_quota' && job.target.provider !== 'youtube-music') {
    notices.push({
      tone: 'warning',
      title: `${service}'s limit was reached`,
      body: job.resumeAt === undefined ? undefined : `${continuesAt(job.resumeAt)}.`,
    });
  } else if (job.phase === 'paused' && job.error?.code === 'upstream_error') {
    notices.push({
      tone: 'warning',
      title: UNKNOWN_ERROR,
      body: 'Resume to try again. Progress is saved.',
    });
  }
  return notices;
}
