import { ProviderError } from '../errors';

export interface RetryOptions {
  maxAttempts?: number; // default 5
  baseMs?: number; // default 1000
  maxMs?: number; // default 30000
  signal?: AbortSignal;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number; // default Math.random (injected in tests)
}

/** Longest `Retry-After` waited for inline; beyond this the engine pauses the job. */
const MAX_INLINE_RETRY_AFTER_MS = 60_000;

function shouldRetry(e: unknown): e is ProviderError {
  if (!(e instanceof ProviderError) || !e.retryable) return false;
  return !(e.code === 'rate_limited' && (e.retryAfterMs ?? 0) > MAX_INLINE_RETRY_AFTER_MS);
}

/** Calls `fn`, retrying retryable ProviderErrors with full-jitter exponential backoff. */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: RetryOptions,
): Promise<T> {
  const {
    maxAttempts = 5,
    baseMs = 1000,
    maxMs = 30_000,
    signal,
    sleep,
    random = Math.random,
  } = opts;

  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw signal.reason;
    try {
      return await fn(attempt);
    } catch (e) {
      if (attempt + 1 >= maxAttempts || !shouldRetry(e)) throw e;
      const delay = e.retryAfterMs ?? Math.floor(random() * Math.min(maxMs, baseMs * 2 ** attempt));
      await sleep(delay, signal);
    }
  }
}
