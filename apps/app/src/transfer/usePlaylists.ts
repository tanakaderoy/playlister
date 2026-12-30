import {
  type MusicProvider,
  type Page,
  type Playlist,
  ProviderError,
  type ProviderId,
  type SyncErrorCode,
  type SyncErrorInfo,
  toErrorInfo,
} from '@playlister/core';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { spotifyToken } from '../auth/spotifyToken';
import { useConnections } from '../state/connections';
import { getProvider } from '../sync/providers';

interface PlaylistsState {
  status: 'loading' | 'error' | 'ready';
  playlists: Playlist[];
  error?: SyncErrorInfo;
}

interface Entry {
  /** A new provider instance means a new sign-in, possibly to another account. */
  source: MusicProvider;
  state: PlaylistsState;
  abort: AbortController;
}

const LOADING: PlaylistsState = { status: 'loading', playlists: [] };
const UNAVAILABLE: PlaylistsState = { status: 'error', playlists: [] };

const cache = new Map<ProviderId, Entry>();
const listeners = new Set<() => void>();
let wizards = 0;

const emit = () => {
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function drop(id: ProviderId) {
  cache.get(id)?.abort.abort();
  if (cache.delete(id)) emit();
}

/** `undefined` while the service is not signed in or not supported. */
function currentSource(id: ProviderId): MusicProvider | undefined {
  try {
    return getProvider(id);
  } catch {
    return undefined;
  }
}

/** Keeps the cache for as long as the wizard is open. Returns the release function. */
export function retainPlaylists(): () => void {
  wizards += 1;
  return () => {
    wizards -= 1;
    if (wizards > 0) return;
    for (const id of [...cache.keys()]) drop(id);
  };
}

useConnections.subscribe(({ spotify }, previous) => {
  if (spotify === previous.spotify) return;
  const entry = cache.get('spotify');
  if (!entry) return;
  const replaced = spotify.status === 'connected' && currentSource('spotify') !== entry.source;
  if (spotify.status === 'disconnected' || replaced) drop('spotify');
});

function markExpired(id: ProviderId) {
  const { spotify, set } = useConnections.getState();
  if (id !== 'spotify' || spotify.status !== 'connected') return;
  set('spotify', { status: 'expired', accountLabel: spotify.accountLabel });
}

const hasCode = (cause: unknown, code: SyncErrorCode) =>
  cause instanceof ProviderError && cause.code === code;

/** A 401 gets one token refresh, as in the sync engine. A refused refresh is `auth_invalid`. */
async function withRefresh<T>(source: MusicProvider, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (cause) {
    if (source.id !== 'spotify' || !hasCode(cause, 'auth_expired')) throw cause;
    spotifyToken.invalidate();
    return call();
  }
}

/** A provider call outside the playlist list: refreshes once, and marks a refused sign-in. */
export async function signedInCall<T>(source: MusicProvider, call: () => Promise<T>): Promise<T> {
  try {
    return await withRefresh(source, call);
  } catch (cause) {
    if (hasCode(cause, 'auth_invalid') || hasCode(cause, 'auth_expired')) markExpired(source.id);
    throw cause;
  }
}

async function load(id: ProviderId, source: MusicProvider) {
  const entry: Entry = { source, state: LOADING, abort: new AbortController() };
  cache.set(id, entry);
  emit();

  // An entry that was dropped or replaced belongs to an old account or a closed wizard.
  const stale = () => cache.get(id) !== entry;
  try {
    const playlists: Playlist[] = [];
    let cursor: string | null = null;
    do {
      const page: Page<Playlist> = await withRefresh(source, () =>
        source.listPlaylists(cursor, entry.abort.signal),
      );
      if (stale()) return;
      playlists.push(...page.items);
      cursor = page.next;
    } while (cursor !== null);
    entry.state = { status: 'ready', playlists };
  } catch (cause) {
    if (stale()) return;
    const error =
      cause instanceof ProviderError
        ? cause
        : new ProviderError({ code: 'unknown', provider: id, message: 'Something went wrong' });
    entry.state = { status: 'error', playlists: [], error: toErrorInfo(error, Date.now()) };
    // `auth_expired` here means the freshly refreshed token was refused too.
    if (error.code === 'auth_invalid' || error.code === 'auth_expired') markExpired(id);
  }
  emit();
}

/**
 * Every playlist of the signed-in account. When the service is not signed in, the status is
 * `error` with no playlists and nothing is requested.
 */
export function usePlaylists(provider: ProviderId): PlaylistsState & { retry(): void } {
  const connection = useConnections((state) =>
    provider === 'spotify' ? state.spotify.status : undefined,
  );
  const snapshot = () => cache.get(provider)?.state;
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);
  const missing = state === undefined;

  // Errors are not cached: the next screen that asks tries again.
  useEffect(() => {
    if (cache.get(provider)?.state.status === 'error') drop(provider);
  }, [provider]);

  useEffect(() => {
    // Runs again after the entry is dropped (`missing`) and after a sign-in (`connection`).
    if (!missing && connection !== 'connected') return;
    const source = currentSource(provider);
    if (source && cache.get(provider)?.source !== source) load(provider, source);
  }, [provider, connection, missing]);

  const retry = useCallback(() => {
    drop(provider);
  }, [provider]);

  if (connection === 'connecting') return { ...LOADING, retry };
  if (connection !== undefined && connection !== 'connected') return { ...UNAVAILABLE, retry };
  return { ...(state ?? LOADING), retry };
}
