import {
  createMemoryLock,
  createRunner,
  createWebLock,
  type JobLock,
  ProviderError,
  type ProviderId,
  type SyncJob,
} from '@playlister/core';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AppState, Platform } from 'react-native';
import { useJobs } from '../state/jobs';
import { createEngineDeps } from './engineDeps';

const TICK_MS = 30_000;

const SERVICE_NAMES: Record<ProviderId, string> = {
  spotify: 'Spotify',
  'youtube-music': 'YouTube Music',
  'apple-music': 'Apple Music',
};

function createLock(): JobLock {
  if (Platform.OS !== 'web') return createMemoryLock();
  // Missing in old browsers and on insecure (plain http) origins. Without it a second tab could
  // run the same transfer and add every track twice, so nothing runs.
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (locks) return createWebLock(locks);
  return {
    async tryAcquire() {
      throw new ProviderError({
        code: 'unsupported',
        message: "This browser can't run transfers safely. Update it or use another one.",
      });
    },
  };
}

/** Held while a job is changed or run. Also taken by whoever deletes the jobs (`clearAllData`). */
export const jobLock = createLock();

/** Runs the sync jobs. Does not depend on React. */
export const runner = createRunner({
  engine: createEngineDeps(),
  lock: jobLock,
  serviceName: (provider) => SERVICE_NAMES[provider],
  onJob: (job) => useJobs.getState().upsert(job),
  onRunning: (id, running) => useJobs.getState().setRunning(id, running),
  keepAwake: { activate: activateKeepAwakeAsync, deactivate: deactivateKeepAwake },
  onError: (error) => console.warn('A transfer stopped unexpectedly.', error),
});

// Android has no background sync (ADR 0006). Browser tabs keep running in the background.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'background') runner.suspend();
    else if (state === 'active') runner.wake();
  });
}

let started = false;

/**
 * Resumes what was interrupted and starts the periodic retries, once per app launch; later calls
 * resume nothing. Needs the connections to be loaded: a job resumed without them would ask to sign
 * in again.
 */
export async function startRunner(): Promise<{ resumed: SyncJob[] }> {
  if (started) return { resumed: [] };
  started = true;
  await useJobs.getState().loadAll();
  setInterval(() => {
    runner.tick().catch((error: unknown) => console.warn('Could not retry transfers.', error));
  }, TICK_MS);
  return runner.resumeOnStart();
}
