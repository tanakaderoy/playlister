import { describe, expect, it } from 'vitest';
import { newId } from './ids';

describe('newId', () => {
  it('is 20 base36 chars', () => {
    expect(newId()).toMatch(/^[0-9a-z]{20}$/);
  });

  it('is built from the time and the random source', () => {
    expect(newId(36, () => 0)).toBe('00000001000000000000');
    expect(newId(0, () => 0.999)).toBe('000000000zzzzzzzzzzz');
  });

  it('sorts by time', () => {
    expect(newId(1000) < newId(2000)).toBe(true);
  });
});
