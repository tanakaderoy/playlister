import type { ProviderId } from '../model';
import type { KeyValueStore } from '../storage';
import {
  type AppSettings,
  DEFAULT_SETTINGS,
  type HistoryEntry,
  type PlaylistLink,
  type SyncJob,
  type SyncPhase,
} from '../sync/types';
import { newId } from '../util/ids';

const SETTINGS_KEY = 'settings';
const LINKS_KEY = 'links';
const HISTORY_KEY = 'history';
const JOBS_INDEX_KEY = 'jobs:index';
const jobKey = (id: string) => `job:${id}`;

const HISTORY_LIMIT = 50;
const PRUNE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Parsed JSON at `key`, or null when the key is missing or the value is not valid JSON. */
export async function readJson(store: KeyValueStore, key: string): Promise<unknown> {
  const raw = await store.get(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readArray<T>(store: KeyValueStore, key: string): Promise<T[]> {
  const value = await readJson(store, key);
  return Array.isArray(value) ? (value as T[]) : [];
}

function writeJson(store: KeyValueStore, key: string, value: unknown): Promise<void> {
  return store.set(key, JSON.stringify(value));
}

export function createSettingsRepo(store: KeyValueStore) {
  async function get(): Promise<AppSettings> {
    const stored = await readJson(store, SETTINGS_KEY);
    return { ...DEFAULT_SETTINGS, ...(isRecord(stored) ? stored : {}), v: 1 };
  }

  return {
    get,
    async update(patch: Partial<Omit<AppSettings, 'v'>>): Promise<AppSettings> {
      const next: AppSettings = { ...(await get()), ...patch, v: 1 };
      await writeJson(store, SETTINGS_KEY, next);
      return next;
    },
  };
}

export function createLinksRepo(store: KeyValueStore) {
  async function list(): Promise<PlaylistLink[]> {
    const links = await readArray<PlaylistLink>(store, LINKS_KEY);
    return links.sort((a, b) => (b.lastSyncedAt ?? -Infinity) - (a.lastSyncedAt ?? -Infinity) || 0);
  }

  return {
    list,
    async get(id: string): Promise<PlaylistLink | null> {
      return (await list()).find((link) => link.id === id) ?? null;
    },
    async findForSource(
      source: { provider: ProviderId; playlistId: string },
      targetProvider: ProviderId,
    ): Promise<PlaylistLink | null> {
      const match = (await list()).find(
        (link) =>
          link.source.provider === source.provider &&
          link.source.playlistId === source.playlistId &&
          link.target.provider === targetProvider,
      );
      return match ?? null;
    },
    async upsert(link: Omit<PlaylistLink, 'id'> & { id?: string }): Promise<PlaylistLink> {
      const links = await list();
      const existing =
        links.find(
          (other) =>
            other.source.provider === link.source.provider &&
            other.source.playlistId === link.source.playlistId &&
            other.target.provider === link.target.provider &&
            other.target.playlistId === link.target.playlistId,
        ) ?? links.find((other) => other.id === link.id);
      // Fields passed as undefined must not erase stored values.
      const defined = Object.fromEntries(
        Object.entries(link).filter(([, value]) => value !== undefined),
      ) as typeof link;
      const saved: PlaylistLink = {
        ...existing,
        ...defined,
        id: existing?.id ?? link.id ?? newId(),
      };
      await writeJson(store, LINKS_KEY, [saved, ...links.filter((other) => other.id !== saved.id)]);
      return saved;
    },
    async remove(id: string): Promise<void> {
      const links = await list();
      await writeJson(
        store,
        LINKS_KEY,
        links.filter((link) => link.id !== id),
      );
    },
  };
}

export function createHistoryRepo(store: KeyValueStore) {
  const list = () => readArray<HistoryEntry>(store, HISTORY_KEY);

  return {
    list,
    async add(entry: HistoryEntry): Promise<void> {
      const others = (await list()).filter((other) => other.jobId !== entry.jobId);
      await writeJson(store, HISTORY_KEY, [entry, ...others].slice(0, HISTORY_LIMIT));
    },
    async forLink(linkId: string, limit = 10): Promise<HistoryEntry[]> {
      return (await list()).filter((entry) => entry.linkId === linkId).slice(0, limit);
    },
    clear(): Promise<void> {
      return store.remove(HISTORY_KEY);
    },
  };
}

export const TERMINAL_PHASES: ReadonlySet<SyncPhase> = new Set<SyncPhase>([
  'completed',
  'cancelled',
]);

/**
 * The jobs index is read and then written, so two changes at once could drop an entry. Shared by
 * every repo on a store: the app and the runner each make their own.
 */
const indexQueues = new WeakMap<KeyValueStore, Promise<unknown>>();

function changeIndex(store: KeyValueStore, change: () => Promise<void>): Promise<void> {
  const result = (indexQueues.get(store) ?? Promise.resolve()).then(change);
  indexQueues.set(
    store,
    result.catch(() => {}),
  );
  return result;
}

export function createJobsRepo(store: KeyValueStore) {
  const ids = () => readArray<string>(store, JOBS_INDEX_KEY);

  async function get(id: string): Promise<SyncJob | null> {
    const job = await readJson(store, jobKey(id));
    return isRecord(job) && job.v === 1 ? (job as unknown as SyncJob) : null;
  }

  async function remove(id: string): Promise<void> {
    await store.remove(jobKey(id));
    await changeIndex(store, async () => {
      const index = await ids();
      await writeJson(
        store,
        JOBS_INDEX_KEY,
        index.filter((other) => other !== id),
      );
    });
  }

  async function list(): Promise<SyncJob[]> {
    const jobs = await Promise.all((await ids()).map(get));
    return jobs.filter((job) => job !== null).sort((a, b) => b.createdAt - a.createdAt);
  }

  return {
    async save(job: SyncJob): Promise<void> {
      await writeJson(store, jobKey(job.id), job);
      await changeIndex(store, async () => {
        const index = await ids();
        if (!index.includes(job.id)) await writeJson(store, JOBS_INDEX_KEY, [...index, job.id]);
      });
    },
    get,
    remove,
    list,
    async listActive(): Promise<SyncJob[]> {
      return (await list()).filter(
        (job) => !TERMINAL_PHASES.has(job.phase) && job.phase !== 'failed',
      );
    },
    async prune(now: number, maxAgeMs = PRUNE_AGE_MS): Promise<number> {
      const stale = (await list()).filter(
        (job) =>
          (TERMINAL_PHASES.has(job.phase) || job.phase === 'failed') &&
          // Unconfirmed reinserts are the only record of tracks missing from the target (D24).
          !job.pendingReinserts?.length &&
          job.updatedAt < now - maxAgeMs,
      );
      // One at a time: each removal rewrites the shared index.
      for (const job of stale) await remove(job.id);
      return stale.length;
    },
  };
}
