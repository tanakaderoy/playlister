import type { SyncJob, SyncPhase } from './types';

// The literals equal `@playlister/ui`'s SyncPhase and SyncRunState (D18).
export type ProgressPhase = 'reading' | 'matching' | 'writing';
export type ProgressRunState =
  'running' | 'pausedQuota' | 'pausedUser' | 'pausedOffline' | 'error' | 'done';

export interface PhaseCount {
  done: number;
  total: number | null;
}

export interface JobProgress {
  currentPhase: ProgressPhase;
  phases: Record<ProgressPhase, PhaseCount>;
  /** 0..1 */
  overall: number;
  runState: ProgressRunState;
  /** D3 */
  awaitingReview: boolean;
  counts: { added: number; duplicates: number; needsReview: number; notFound: number };
  resumeAt?: number;
}

const PHASE_ORDER: ProgressPhase[] = ['reading', 'matching', 'writing'];
const WEIGHTS: Record<ProgressPhase, number> = { reading: 0.1, matching: 0.45, writing: 0.45 };

/** Interrupted phases carry no position of their own; they map to 'reading' here. */
export function uiPhaseOf(phase: SyncPhase): ProgressPhase {
  switch (phase) {
    case 'matching':
    case 'planning':
    case 'awaiting_review':
      return 'matching';
    case 'removing':
    case 'adding':
    case 'verifying':
    case 'completed':
      return 'writing';
    default:
      return 'reading';
  }
}

function effectivePhase(job: SyncJob): ProgressPhase {
  switch (job.phase) {
    case 'paused':
    case 'waiting_quota':
    case 'needs_auth':
    case 'failed':
    case 'cancelled':
      return uiPhaseOf(job.resumePhase ?? 'resolving_target');
    default:
      return uiPhaseOf(job.phase);
  }
}

function runStateOf(job: SyncJob): ProgressRunState {
  switch (job.phase) {
    case 'completed':
      return 'done';
    case 'waiting_quota':
      return 'pausedQuota';
    case 'paused':
      return job.error?.code === 'network' || job.error?.code === 'timeout'
        ? 'pausedOffline'
        : 'pausedUser';
    case 'needs_auth':
    case 'failed':
    case 'cancelled':
      return 'error';
    default:
      return 'running';
  }
}

function countsOf(job: SyncJob): JobProgress['counts'] {
  const { plan } = job;
  const added = job.stats.added;
  const duplicates = plan?.alreadyPresent ?? 0;
  if (plan) {
    return {
      added,
      duplicates,
      needsReview:
        plan.flagged.length +
        plan.unmatched.filter((m) => m.reason !== 'unplayable' && !m.skipped).length,
      notFound: plan.unmatched.filter((m) => !m.skipped).length,
    };
  }
  const matches = Object.values(job.matches);
  return {
    added,
    duplicates,
    needsReview: matches.filter(
      (m) => (m.confidence === 'medium' || m.confidence === 'none') && m.reason !== 'unplayable',
    ).length,
    notFound: matches.filter((m) => m.confidence === 'none').length,
  };
}

export function getJobProgress(job: SyncJob, opts?: { sourceTrackCount?: number }): JobProgress {
  const currentPhase = effectivePhase(job);
  const past = (phase: ProgressPhase) =>
    PHASE_ORDER.indexOf(currentPhase) > PHASE_ORDER.indexOf(phase);
  const completed = job.phase === 'completed';
  const sourceCount = job.sourceTracks.length;

  const reading: PhaseCount = {
    done: sourceCount,
    total: past('reading') ? sourceCount : (opts?.sourceTrackCount ?? null),
  };

  const matching: PhaseCount = past('reading')
    ? { done: Math.max(0, sourceCount - job.matchQueue.length), total: sourceCount }
    : { done: 0, total: null };

  const writeTotal = job.plan
    ? job.plan.toRemove.length + job.plan.reinserts.length + job.plan.toAdd.length
    : null;
  const written = job.removeCursor + job.reinsertCursor + job.addCursor;
  const writing: PhaseCount = {
    done: completed ? (writeTotal ?? 0) : Math.min(written, writeTotal ?? 0),
    total: writeTotal,
  };

  const phases = { reading, matching, writing };
  const weighted = PHASE_ORDER.reduce((sum, phase) => {
    const { done, total } = phases[phase];
    const fraction = total ? done / total : past(phase) ? 1 : 0;
    return sum + WEIGHTS[phase] * fraction;
  }, 0);

  return {
    currentPhase,
    phases,
    overall: completed ? 1 : Math.min(1, Math.max(0, weighted)),
    runState: runStateOf(job),
    awaitingReview: job.phase === 'awaiting_review' || job.resumePhase === 'awaiting_review',
    counts: countsOf(job),
    resumeAt: job.resumeAt,
  };
}

const MIN_ETA_SPAN_MS = 5_000;

/** Returns the remaining seconds, or undefined while there is too little data. */
export function createEtaEstimator(windowMs = 60_000): {
  update(overall: number, now: number): number | undefined;
} {
  let samples: Array<{ overall: number; now: number }> = [];
  return {
    update(overall, now) {
      const last = samples.at(-1);
      // A drop means a phase got a new total, so the old rate no longer applies.
      if (last && overall < last.overall) samples = [];
      samples.push({ overall, now });
      samples = samples.filter((s) => now - s.now <= windowMs);

      const oldest = samples[0];
      if (!oldest || now - oldest.now < MIN_ETA_SPAN_MS || overall <= oldest.overall) {
        return undefined;
      }
      const ratePerSec = (overall - oldest.overall) / ((now - oldest.now) / 1000);
      return Math.round((1 - overall) / ratePerSec);
    },
  };
}
