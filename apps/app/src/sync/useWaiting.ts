import { isRunnable, type SyncJob } from '@playlister/core';
import { useEffect, useState } from 'react';

/** A run takes a moment to start; only after this long is an idle job called waiting. */
const WAITING_AFTER_MS = 1500;

/** Whether the job is in an active phase and has not been running here for a while. */
export function useWaiting(job: SyncJob | null | undefined, running: boolean): boolean {
  const idle = !!job && isRunnable(job) && !running;
  const [lasting, setLasting] = useState(false);

  useEffect(() => {
    if (!idle) return;
    const timer = setTimeout(() => setLasting(true), WAITING_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setLasting(false);
    };
  }, [idle]);

  return idle && lasting;
}
