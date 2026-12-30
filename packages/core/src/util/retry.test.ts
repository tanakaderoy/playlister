import { describe, expect, it, vi } from 'vitest';
import { ProviderError, type SyncErrorCode } from '../errors';
import { type RetryOptions, withRetry } from './retry';

const fail = (code: SyncErrorCode, retryAfterMs?: number) =>
  new ProviderError({ code, message: code, retryAfterMs });

function setup(overrides: Partial<RetryOptions> = {}) {
  const sleeps: number[] = [];
  const opts: RetryOptions = {
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0.5,
    ...overrides,
  };
  return { sleeps, opts };
}

describe('withRetry', () => {
  it('succeeds on the 3rd attempt after sleeping twice', async () => {
    const { sleeps, opts } = setup();
    const fn = vi
      .fn<(attempt: number) => Promise<string>>()
      .mockRejectedValueOnce(fail('network'))
      .mockRejectedValueOnce(fail('upstream_error'))
      .mockResolvedValue('ok');

    await expect(withRetry(fn, opts)).resolves.toBe('ok');
    expect(fn.mock.calls).toEqual([[0], [1], [2]]);
    expect(sleeps).toEqual([500, 1000]);
  });

  it('caps the backoff at maxMs', async () => {
    const { sleeps, opts } = setup({ baseMs: 1000, maxMs: 1500, maxAttempts: 4 });
    await expect(withRetry(() => Promise.reject(fail('network')), opts)).rejects.toThrow();
    expect(sleeps).toEqual([500, 750, 750]);
  });

  it.each([
    ['a non-retryable ProviderError', fail('forbidden')],
    ['a plain Error', new Error('boom')],
    ['an AbortError', new DOMException('Aborted', 'AbortError')],
    ['a long rate limit', fail('rate_limited', 120_000)],
  ])('rethrows %s immediately', async (_name, error) => {
    const { sleeps, opts } = setup();
    const fn = vi.fn(() => Promise.reject(error));

    await expect(withRetry(fn, opts)).rejects.toBe(error);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it('waits for retryAfterMs when set', async () => {
    const { sleeps, opts } = setup();
    const fn = vi.fn().mockRejectedValueOnce(fail('rate_limited', 2000)).mockResolvedValue(1);

    await expect(withRetry(fn, opts)).resolves.toBe(1);
    expect(sleeps).toEqual([2000]);
  });

  it('throws the last error after 5 attempts', async () => {
    const { sleeps, opts } = setup();
    const errors = Array.from({ length: 5 }, () => fail('timeout'));
    const fn = vi.fn((attempt: number) => Promise.reject(errors[attempt]));

    await expect(withRetry(fn, opts)).rejects.toBe(errors[4]);
    expect(fn).toHaveBeenCalledTimes(5);
    expect(sleeps).toHaveLength(4);
  });

  it('throws the abort reason before calling fn', async () => {
    const controller = new AbortController();
    controller.abort();
    const { opts } = setup({ signal: controller.signal });
    const fn = vi.fn(async () => 1);

    await expect(withRetry(fn, opts)).rejects.toBe(controller.signal.reason);
    expect(fn).not.toHaveBeenCalled();
  });
});
