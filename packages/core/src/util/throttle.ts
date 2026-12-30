export interface ThrottleOptions {
  ratePerSec: number;
  burst: number;
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export const THROTTLE_PRESETS = {
  spotify: { ratePerSec: 4, burst: 4 },
  ytSearch: { ratePerSec: 1, burst: 1 },
  ytWrite: { ratePerSec: 1, burst: 1 },
  ytDataApi: { ratePerSec: 5, burst: 5 },
  apple: { ratePerSec: 2, burst: 2 },
} as const;

/** setTimeout-based sleep that rejects with `signal.reason` on abort. */
export const defaultSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/** Settles like `promise`, but rejects as soon as `signal` aborts. */
function abortable(promise: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** Token bucket. Starts full and refills continuously. */
export class Throttle {
  private readonly opts: ThrottleOptions;
  private tokens: number;
  private refilledAt: number;
  private tail: Promise<void> = Promise.resolve();

  constructor(opts: ThrottleOptions) {
    this.opts = opts;
    this.tokens = opts.burst;
    this.refilledAt = opts.now();
  }

  /** Resolves when a token is available; consumes it. Concurrent callers are served FIFO. */
  acquire(signal?: AbortSignal): Promise<void> {
    const turn = this.tail.then(() => this.take(signal));
    // An aborted or failed waiter must not block the ones behind it.
    this.tail = turn.catch(() => {});
    return abortable(turn, signal);
  }

  private async take(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw signal.reason;
    this.refill();
    while (this.tokens < 1) {
      const waitMs = Math.ceil(((1 - this.tokens) * 1000) / this.opts.ratePerSec);
      await this.opts.sleep(waitMs, signal);
      this.refill();
    }
    this.tokens -= 1;
  }

  private refill(): void {
    const { burst, ratePerSec, now } = this.opts;
    const ts = now();
    const elapsedMs = Math.max(0, ts - this.refilledAt);
    this.tokens = Math.min(burst, this.tokens + (elapsedMs * ratePerSec) / 1000);
    this.refilledAt = ts;
  }
}
