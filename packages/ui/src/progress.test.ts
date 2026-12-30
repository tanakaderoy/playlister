import { describe, expect, it } from 'vitest';
import {
  createAnnouncer,
  heroNote,
  overallFraction,
  type PhaseProgress,
  phaseCount,
  phaseRowLabel,
  phaseStatus,
  quotaBody,
  type SyncPhase,
} from './progress';

const phases = (
  reading: PhaseProgress,
  matching: PhaseProgress,
  writing: PhaseProgress,
): Record<SyncPhase, PhaseProgress> => ({ reading, matching, writing });

const full = { done: 812, total: 812 };
const unknown = { done: 0, total: null };

describe('overallFraction', () => {
  it('weighs the finished phases and the current one', () => {
    const value = overallFraction(phases(full, { done: 406, total: 812 }, unknown), 'matching');
    expect(value).toBeCloseTo(0.325);
  });

  it('counts a null or zero total of the current phase as 0', () => {
    expect(overallFraction(phases(unknown, unknown, unknown), 'reading')).toBe(0);
    expect(overallFraction(phases(full, full, { done: 0, total: 0 }), 'writing')).toBeCloseTo(0.55);
  });

  it('ignores later phases and never exceeds a phase weight', () => {
    expect(overallFraction(phases({ done: 9, total: 3 }, full, full), 'reading')).toBeCloseTo(0.1);
  });
});

describe('phaseStatus', () => {
  it('splits phases around the current one', () => {
    expect(phaseStatus('reading', 'matching', 'running')).toBe('done');
    expect(phaseStatus('matching', 'matching', 'running')).toBe('active');
    expect(phaseStatus('writing', 'matching', 'running')).toBe('upcoming');
  });

  it('pauses the current phase when the run is stopped', () => {
    for (const runState of ['pausedQuota', 'pausedUser', 'pausedOffline', 'error'] as const) {
      expect(phaseStatus('writing', 'writing', runState)).toBe('paused');
    }
  });

  it('marks every phase done when the run is done', () => {
    expect(phaseStatus('writing', 'reading', 'done')).toBe('done');
  });
});

describe('createAnnouncer', () => {
  it('announces at most once per interval', () => {
    const announce = createAnnouncer();
    expect(announce('a', 'matching', 0)).toBe('a');
    expect(announce('b', 'matching', 5_000)).toBeNull();
    expect(announce('c', 'matching', 11_000)).toBe('c');
  });

  it('announces a phase change at once', () => {
    const announce = createAnnouncer();
    announce('a', 'matching', 0);
    expect(announce('b', 'writing', 5_000)).toBe('b');
  });
});

describe('phase row text', () => {
  it('shows counts, with a dash for an unknown total', () => {
    expect(phaseCount({ done: 1204, total: 2000 })).toBe('1,204 / 2,000');
    expect(phaseCount(unknown)).toBe('0 / —');
  });

  it('labels the row for screen readers', () => {
    expect(phaseRowLabel('Match tracks', 'active', { done: 312, total: 812 })).toBe(
      'Match tracks, in progress, 312 of 812',
    );
    expect(phaseRowLabel('Read playlist', 'upcoming', unknown)).toBe('Read playlist, not started');
  });
});

describe('quotaBody', () => {
  const now = new Date(2026, 0, 10, 15, 0).getTime();
  const tomorrow = new Date(2026, 0, 11, 9, 0).getTime();

  it('matches the documented microcopy', () => {
    expect(quotaBody({ done: 190, total: 812 }, 190, tomorrow, now)).toBe(
      'Google allows about 190 adds per day. 190 added today. The remaining 622 continue tomorrow at 09:00.',
    );
  });

  it('leaves out what it does not know', () => {
    expect(quotaBody(unknown, undefined, tomorrow, now)).toBe(
      'Google allows about 190 adds per day.',
    );
  });
});

describe('heroNote', () => {
  it('shows a time estimate only while running', () => {
    expect(heroNote('running', undefined, undefined, 0)).toMatch(/^Estimating/);
    expect(heroNote('running', 180, undefined, 0)).toMatch(/3 min left$/);
    expect(heroNote('pausedUser', 180, undefined, 0)).toBe('Paused');
    expect(heroNote('pausedOffline', 180, undefined, 0)).toBe('Paused');
    expect(heroNote('error', 180, undefined, 0)).toBe('Stopped');
    expect(heroNote('done', 180, undefined, 0)).toBeUndefined();
  });

  it('says when a quota pause ends', () => {
    const now = new Date(2026, 0, 5, 12).getTime();
    expect(heroNote('pausedQuota', undefined, now + 86_400_000, now)).toMatch(/^Continues /);
    expect(heroNote('pausedQuota', undefined, undefined, now)).toBe('Paused');
  });
});
