/** Time budget of one request: handlers stop starting upstream calls once `shouldStop()`. */
export interface Deadline {
  at: number;
  remaining(): number;
  shouldStop(): boolean;
}

/** Less than this left is too little to start another upstream call. */
const STOP_MARGIN_MS = 1500;

export function createDeadline(ms = 8000, now: () => number = Date.now): Deadline {
  const at = now() + ms;
  const remaining = () => at - now();
  return { at, remaining, shouldStop: () => remaining() < STOP_MARGIN_MS };
}
