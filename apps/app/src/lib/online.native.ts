// Metro and `tsc` (`moduleSuffixes`) resolve `./online` to this file or to the `.web` one.

/** D14: no NetInfo. Offline shows up on native as a job paused by a network error. */
export function useOnline(): boolean {
  return true;
}
