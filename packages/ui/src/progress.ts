// Logic for SyncProgressPanel (docs/design/components.md). No react-native imports, so it stays testable in Node.
import { formatCount, formatEta, formatResumeAt } from './format';

export type SyncPhase = 'reading' | 'matching' | 'writing';
export type SyncRunState =
  'running' | 'pausedQuota' | 'pausedUser' | 'pausedOffline' | 'error' | 'done';
export interface PhaseProgress {
  done: number;
  total: number | null;
} // null total => indeterminate

export const PHASE_WEIGHTS = { reading: 0.1, matching: 0.45, writing: 0.45 } as const;

const PHASE_ORDER: SyncPhase[] = ['reading', 'matching', 'writing'];

/** Phases before `current` count as 1, `current` as done/total, later ones as 0. */
export function overallFraction(
  phases: Record<SyncPhase, PhaseProgress>,
  current: SyncPhase,
): number {
  const currentIndex = PHASE_ORDER.indexOf(current);
  return PHASE_ORDER.reduce((sum, phase, index) => {
    if (index < currentIndex) return sum + PHASE_WEIGHTS[phase];
    if (index > currentIndex) return sum;
    const { done, total } = phases[phase];
    return sum + PHASE_WEIGHTS[phase] * (total ? Math.min(done / total, 1) : 0);
  }, 0);
}

/** The line next to the percent, or undefined when there is nothing left to wait for. */
export function heroNote(
  runState: SyncRunState,
  etaSeconds: number | undefined,
  resumeAt: number | undefined,
  now: number,
): string | undefined {
  if (runState === 'done') return undefined;
  if (runState === 'running') {
    return etaSeconds === undefined ? formatEta() : `${formatEta(etaSeconds)} left`;
  }
  if (runState === 'pausedQuota' && resumeAt !== undefined) {
    const resume = formatResumeAt(resumeAt, now);
    return resume.charAt(0).toUpperCase() + resume.slice(1);
  }
  return runState === 'error' ? 'Stopped' : 'Paused';
}

export type PhaseStatus = 'done' | 'active' | 'paused' | 'upcoming';

/** A stopped run, including one with an error, shows its current phase as paused. */
export function phaseStatus(
  phase: SyncPhase,
  current: SyncPhase,
  runState: SyncRunState,
): PhaseStatus {
  const offset = PHASE_ORDER.indexOf(phase) - PHASE_ORDER.indexOf(current);
  if (runState === 'done' || offset < 0) return 'done';
  if (offset > 0) return 'upcoming';
  return runState === 'running' ? 'active' : 'paused';
}

/** Throttles screen reader announcements. */
export function createAnnouncer(minIntervalMs = 10_000) {
  let last: { phaseKey: string; at: number } | undefined;
  return (text: string, phaseKey: string, now: number): string | null => {
    if (last && last.phaseKey === phaseKey && now - last.at < minIntervalMs) return null;
    last = { phaseKey, at: now };
    return text;
  };
}

const STATUS_WORDS: Record<PhaseStatus, string> = {
  done: 'done',
  active: 'in progress',
  paused: 'paused',
  upcoming: 'not started',
};

/** "812 / 812", with "—" for an unknown total. */
export function phaseCount({ done, total }: PhaseProgress): string {
  return `${formatCount(done)} / ${total === null ? '—' : formatCount(total)}`;
}

export function phaseRowLabel(
  label: string,
  status: PhaseStatus,
  { done, total }: PhaseProgress,
): string {
  const base = `${label}, ${STATUS_WORDS[status]}`;
  return total === null ? base : `${base}, ${formatCount(done)} of ${formatCount(total)}`;
}

/** Sentences whose numbers or time are unknown are left out. */
export function quotaBody(
  writing: PhaseProgress,
  usedToday: number | undefined,
  resumeAt: number | undefined,
  now: number,
): string {
  const sentences = ['Google allows about 190 adds per day.'];
  if (usedToday !== undefined) sentences.push(`${formatCount(usedToday)} added today.`);
  if (writing.total !== null && resumeAt !== undefined) {
    const remaining = formatCount(Math.max(0, writing.total - writing.done));
    // `formatResumeAt` says "continues …"; the subject here is plural.
    const when = formatResumeAt(resumeAt, now).replace(/^continues/, 'continue');
    sentences.push(`The remaining ${remaining} ${when}.`);
  }
  return sentences.join(' ');
}
