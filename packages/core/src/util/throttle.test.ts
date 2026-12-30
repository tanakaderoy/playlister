import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSleep, Throttle } from './throttle';

function setup(ratePerSec: number, burst: number) {
  let time = 0;
  const sleeps: number[] = [];
  const throttle = new Throttle({
    ratePerSec,
    burst,
    now: () => time,
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
    },
  });
  const advance = (ms: number) => {
    time += ms;
  };
  return { throttle, sleeps, advance };
}

describe('Throttle', () => {
  it('allows a burst, then waits for a refill', async () => {
    const { throttle, sleeps } = setup(2, 2);
    await throttle.acquire();
    await throttle.acquire();
    expect(sleeps).toEqual([]);

    await throttle.acquire();
    expect(sleeps).toHaveLength(1);
    expect(sleeps[0]).toBeGreaterThanOrEqual(499);
    expect(sleeps[0]).toBeLessThanOrEqual(501);
  });

  it('never refills beyond the burst', async () => {
    const { throttle, sleeps, advance } = setup(2, 2);
    advance(60_000);
    await throttle.acquire();
    await throttle.acquire();
    await throttle.acquire();
    expect(sleeps).toEqual([500]);
  });

  it('serves concurrent callers in order', async () => {
    const { throttle, sleeps } = setup(1, 1);
    const served: number[] = [];
    await Promise.all([1, 2, 3].map((n) => throttle.acquire().then(() => served.push(n))));
    expect(served).toEqual([1, 2, 3]);
    expect(sleeps).toEqual([1000, 1000]);
  });

  it('rejects an aborted waiter right away and keeps serving the rest', async () => {
    let time = 0;
    let wake = () => {};
    const throttle = new Throttle({
      ratePerSec: 1,
      burst: 1,
      now: () => time,
      sleep: (ms) =>
        new Promise((resolve) => {
          wake = () => {
            time += ms;
            resolve();
          };
        }),
    });
    await throttle.acquire();

    const controller = new AbortController();
    const first = throttle.acquire();
    const aborted = throttle.acquire(controller.signal);
    const last = throttle.acquire();
    controller.abort();
    await expect(aborted).rejects.toBe(controller.signal.reason);

    wake();
    await first;
    await vi.waitFor(() => expect(time).toBe(1000));
    wake();
    await expect(last).resolves.toBeUndefined();
  });
});

describe('defaultSleep', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves after the delay', async () => {
    vi.useFakeTimers();
    const done = vi.fn();
    const sleeping = defaultSleep(1000).then(done);

    await vi.advanceTimersByTimeAsync(999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await sleeping;
    expect(done).toHaveBeenCalled();
  });

  it('rejects with the abort reason and clears its timer', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const sleeping = defaultSleep(1000, controller.signal);
    controller.abort();

    await expect(sleeping).rejects.toBe(controller.signal.reason);
    await expect(defaultSleep(1000, controller.signal)).rejects.toBe(controller.signal.reason);
    expect(vi.getTimerCount()).toBe(0);
  });
});
