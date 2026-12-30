import { describe, expect, it } from 'vitest';
import {
  formatCount,
  formatElapsed,
  formatEta,
  formatRelativeDays,
  formatResumeAt,
  formatTrackDuration,
  percent,
} from './format';

describe('formatCount', () => {
  it('groups thousands', () => {
    expect(formatCount(1204)).toBe('1,204');
  });
});

describe('formatTrackDuration', () => {
  it('formats minutes, hours and missing values', () => {
    expect(formatTrackDuration(222_000)).toBe('3:42');
    expect(formatTrackDuration(3_725_000)).toBe('1:02:05');
    expect(formatTrackDuration(undefined)).toBe('');
  });
});

describe('formatEta', () => {
  it('rounds to a coarse estimate', () => {
    expect(formatEta(undefined)).toBe('Estimating…');
    expect(formatEta(89)).toBe('about 1 min');
    expect(formatEta(90)).toBe('about 2 min');
    expect(formatEta(240)).toBe('about 4 min');
    expect(formatEta(3600)).toBe('about 1 h');
    expect(formatEta(7200)).toBe('about 2 h');
  });
});

describe('formatElapsed', () => {
  it('shows the two largest units', () => {
    expect(formatElapsed(221_000)).toBe('3 min 41 s');
    expect(formatElapsed(45_000)).toBe('45 s');
    expect(formatElapsed(3_900_000)).toBe('1 h 5 min');
  });
});

describe('formatResumeAt', () => {
  const now = new Date(2026, 11, 29, 14, 0).getTime();

  it('names only the time on the same day', () => {
    const later = new Date(2026, 11, 29, 21, 5).getTime();
    expect(formatResumeAt(later, now)).toBe('continues at 21:05');
  });

  it('says tomorrow for the next day', () => {
    const tomorrow = new Date(2026, 11, 30, 9, 0).getTime();
    expect(formatResumeAt(tomorrow, now)).toBe('continues tomorrow at 09:00');
  });

  it('says tomorrow across a year boundary', () => {
    const newYearsEve = new Date(2026, 11, 31, 14, 0).getTime();
    const newYear = new Date(2027, 0, 1, 9, 0).getTime();
    expect(formatResumeAt(newYear, newYearsEve)).toBe('continues tomorrow at 09:00');
  });

  it('names the date further out', () => {
    const later = new Date(2027, 0, 2, 9, 0).getTime();
    expect(formatResumeAt(later, now)).toBe('continues on 2 Jan at 09:00');
  });
});

describe('formatRelativeDays', () => {
  const now = new Date(2026, 11, 29, 14, 0).getTime();
  const hours = (n: number) => n * 3_600_000;

  it('counts whole elapsed days', () => {
    expect(formatRelativeDays(now - hours(23), now)).toBe('today');
    expect(formatRelativeDays(now - hours(24), now)).toBe('1 d ago');
    expect(formatRelativeDays(now - hours(24 * 5), now)).toBe('5 d ago');
  });
});

describe('percent', () => {
  it('rounds a ratio', () => {
    expect(percent(0.523)).toBe('52%');
  });
});
