import { describe, expect, it } from 'vitest';
import { chipLabel, statusForConfidence } from './status';

describe('statusForConfidence', () => {
  it.each([
    ['exact', 'matched'],
    ['high', 'matched'],
    ['medium', 'low'],
    ['none', 'notFound'],
  ] as const)('maps %s to %s', (confidence, status) => {
    expect(statusForConfidence(confidence)).toBe(status);
  });
});

describe('chipLabel', () => {
  it('appends the confidence to matched and low', () => {
    expect(chipLabel('matched', 0.97)).toBe('Matched · 97%');
    expect(chipLabel('low', 0.64)).toBe('Check · 64%');
  });

  it('omits the confidence when it is not given or not relevant', () => {
    expect(chipLabel('matched')).toBe('Matched');
    expect(chipLabel('added', 0.97)).toBe('Added');
  });

  it('labels the other statuses', () => {
    expect(chipLabel('notFound')).toBe('Not found');
    expect(chipLabel('skipped')).toBe('Skipped');
    expect(chipLabel('duplicate')).toBe('Already there');
    expect(chipLabel('pending')).toBe('Waiting');
  });
});
