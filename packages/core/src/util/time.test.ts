import { describe, expect, it } from 'vitest';
import { nextPacificMidnight, pacificDay } from './time';

describe('pacificDay', () => {
  it('uses the Los Angeles date', () => {
    expect(pacificDay(Date.UTC(2026, 11, 30, 7, 59, 0))).toBe('2026-12-29');
    expect(pacificDay(Date.UTC(2026, 11, 30, 8, 0, 0))).toBe('2026-12-30');
  });
});

describe('nextPacificMidnight', () => {
  it.each([
    ['standard time', Date.UTC(2026, 11, 29, 20, 0, 0), Date.UTC(2026, 11, 30, 8, 0, 0)],
    ['DST start', Date.UTC(2026, 2, 8, 9, 0, 0), Date.UTC(2026, 2, 9, 7, 0, 0)],
    ['DST end', Date.UTC(2026, 10, 1, 12, 0, 0), Date.UTC(2026, 10, 2, 8, 0, 0)],
    ['exactly midnight', Date.UTC(2026, 11, 30, 8, 0, 0), Date.UTC(2026, 11, 31, 8, 0, 0)],
    ['sub-second input', Date.UTC(2026, 11, 30, 7, 59, 59, 999), Date.UTC(2026, 11, 30, 8, 0, 0)],
  ])('handles %s', (_name, ts, expected) => {
    expect(nextPacificMidnight(ts)).toBe(expected);
  });
});
