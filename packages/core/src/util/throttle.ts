/** Placeholder until the token bucket lands (#5); keep the `acquire` signature. */
export interface Throttle {
  acquire(signal?: AbortSignal): Promise<void>;
}
