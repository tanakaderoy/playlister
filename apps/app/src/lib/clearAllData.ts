import {
  DEFAULT_SETTINGS,
  type ProviderId,
  type ReleaseLock,
  type SyncJob,
  TERMINAL_PHASES,
} from '@playlister/core';
import { Platform } from 'react-native';
import { SPOTIFY_SECURE_KEY, useConnections } from '../state/connections';
import { useJobs } from '../state/jobs';
import { useReview } from '../state/review';
import { useSettings } from '../state/settings';
import { dataStore, eraseDataStore, jobsRepo, matchCacheStore, secureStore } from '../storage';
import { resetProviders } from '../sync/providers';
import { jobLock, runner } from '../sync/runner';
import { ALL_PROVIDERS } from './services';

/**
 * Every secure key the app writes, or will with YouTube Music. Secure storage cannot be listed, so
 * a new key must be added here. `dev:test` is written by the `/dev/ui` screen.
 */
const SECURE_KEYS = [SPOTIFY_SECURE_KEY, 'auth:google', 'auth:ytcookie', 'dev:test'];

/** How long a transfer gets to stop, and another tab's short operation to finish. */
const WAIT_MS = 5000;
const POLL_MS = 100;

/** Why nothing was cleared. The message is for the user. */
export class ClearBlockedError extends Error {
  constructor(
    message: string,
    /** The transfer that is in the way, when there is something to do on its screen. */
    readonly jobId?: string,
  ) {
    super(message);
  }
}

const elsewhereMessage =
  Platform.OS === 'web'
    ? 'A transfer is running in another tab or window. Wait for it to finish, or stop it there, then try again.'
    : 'A transfer is still busy. Wait a moment, then try again.';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function tryLock(provider: ProviderId): Promise<ReleaseLock | null> {
  try {
    // The name the core runner uses.
    return await jobLock.tryAcquire(`playlister:sync:${provider}`);
  } catch {
    // A browser without locks runs no transfers, so there is nothing to wait for.
    return async () => {};
  }
}

/** Takes the locks that are free and returns the targets whose lock somebody else has. */
async function acquire(held: Map<ProviderId, ReleaseLock>): Promise<ProviderId[]> {
  for (const provider of ALL_PROVIDERS) {
    if (held.has(provider)) continue;
    const release = await tryLock(provider);
    if (release) held.set(provider, release);
  }
  return ALL_PROVIDERS.filter((provider) => !held.has(provider));
}

async function release(held: Map<ProviderId, ReleaseLock>): Promise<void> {
  await Promise.all([...held.values()].map((unlock) => unlock()));
}

/** A job with removals planned is the only record of the tracks to put back (D24). */
function mayHaveTracksToRestore(job: SyncJob): boolean {
  // Nothing has been removed while the first review is pending.
  if (TERMINAL_PHASES.has(job.phase) || job.phase === 'awaiting_review') return false;
  return !!job.pendingReinserts?.length;
}

async function assertNothingToRestore(): Promise<void> {
  const job = (await jobsRepo.list()).find(mayHaveTracksToRestore);
  if (!job) return;
  throw new ClearBlockedError(
    `"${job.target.name}" still has tracks to put back. Let that transfer finish, or cancel it, then try again.`,
    job.id,
  );
}

/**
 * Takes every target's lock, so that no job can be changed here or in another tab, after pausing
 * the transfers that run here. Ids of the paused jobs are added to `paused`.
 */
async function stopTransfers(
  held: Map<ProviderId, ReleaseLock>,
  paused: Set<string>,
): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const missing = await acquire(held);
    if (missing.length === 0) return;
    const { jobs, running } = useJobs.getState();
    const local = Object.keys(running).filter((id) => {
      const target = jobs[id]?.target.provider;
      return target && missing.includes(target);
    });
    // Nothing here is stopped while another tab keeps us from clearing anyway.
    const elsewhere = missing.some((p) => !local.some((id) => jobs[id]?.target.provider === p));
    if (!elsewhere) {
      for (const id of local) {
        if (paused.has(id)) continue;
        paused.add(id);
        runner.pause(id);
      }
    }
    if (Date.now() >= deadline) throw new ClearBlockedError(elsewhereMessage);
    await sleep(POLL_MS);
  }
}

async function erase(): Promise<void> {
  // Secure keys first: a token refresh under way elsewhere then finds nothing to overwrite.
  await Promise.all(SECURE_KEYS.map((key) => secureStore.remove(key)));
  // Its subscriber stores the empty choices, so this comes before the data is erased.
  useReview.setState({ byJob: {} });
  // Erasing empty storage tells other tabs nothing, so make sure there is something to erase.
  await dataStore.set('cleared', '1');
  await eraseDataStore();
  useSettings.setState({ settings: DEFAULT_SETTINGS });
  useJobs.setState({ jobs: {}, running: {}, loaded: true });
  useConnections.setState({
    spotify: { status: 'disconnected' },
    youtubeMusic: { status: 'disconnected' },
    google: { status: 'disconnected' },
  });
  resetProviders();
}

/**
 * Removes everything the app has stored on this device and resets what it holds in memory. Stops
 * the transfers that run here first. Throws `ClearBlockedError`, with nothing removed, when a
 * transfer cannot be stopped or deleting it would lose tracks from a playlist.
 */
export async function clearAllData(): Promise<void> {
  const held = new Map<ProviderId, ReleaseLock>();
  const paused = new Set<string>();
  let cleared = false;
  try {
    // Before anything is stopped, and again once nothing can change the jobs.
    await assertNothingToRestore();
    await stopTransfers(held, paused);
    await assertNothingToRestore();
    await erase();
    cleared = true;
  } finally {
    await release(held);
    if (!cleared) {
      for (const id of paused) {
        runner.resume(id).catch((error: unknown) => console.warn('Could not resume.', error));
      }
    }
  }
}

/** A running transfer saves the cache it loaded, which would bring the cleared matches back. */
export async function clearMatchCache(): Promise<void> {
  const held = new Map<ProviderId, ReleaseLock>();
  try {
    if ((await acquire(held)).length > 0) {
      throw new ClearBlockedError(
        'A transfer is running. Wait for it to finish, or pause it, then try again.',
      );
    }
    await matchCacheStore.clearAll();
  } finally {
    await release(held);
  }
}

/**
 * Web: reloads this tab when another one clears all data, so that nothing it still holds in memory
 * is written back. Returns the function that stops listening.
 */
export function reloadWhenCleared(): () => void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    // Only `localStorage.clear()` reports no key.
    if (event.key === null && event.storageArea === window.localStorage) window.location.reload();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
