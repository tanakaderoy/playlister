import { parseStoredToken } from '@playlister/core';
import { create } from 'zustand';
import { secureStore } from '../storage';

/** Defined here so `auth/spotify` can depend on this store and not the other way round. */
export const SPOTIFY_SECURE_KEY = 'auth:spotify';

/** Mirrors `ConnectionState` from `@playlister/ui` (ServiceConnectCard). */
export type ConnState =
  | { status: 'disconnected' }
  | { status: 'connecting' }
  | { status: 'connected'; accountLabel: string; method?: 'cookie' | 'google' | 'oauth' }
  | { status: 'expired'; accountLabel?: string }
  | { status: 'error'; message: string };

type Service = 'spotify' | 'youtubeMusic' | 'google';

interface ConnectionsState {
  spotify: ConnState;
  youtubeMusic: ConnState;
  google: ConnState;
  hydrate(): Promise<void>;
  set(service: Service, s: ConnState): void;
}

export const useConnections = create<ConnectionsState>()((set, get) => ({
  spotify: { status: 'disconnected' },
  youtubeMusic: { status: 'disconnected' },
  google: { status: 'disconnected' },
  // YouTube Music and Google stay disconnected until M2.
  async hydrate() {
    const before = get().spotify;
    try {
      const token = parseStoredToken(await secureStore.get(SPOTIFY_SECURE_KEY));
      // A sign-in may have started while storage was being read.
      if (!token || get().spotify !== before) return;
      const accountLabel = token.displayName || token.userId || 'Spotify user';
      set({ spotify: { status: 'connected', accountLabel, method: 'oauth' } });
    } catch {
      console.warn('Could not read the Spotify sign-in.');
    }
  },
  set(service, s) {
    set({ [service]: s });
  },
}));

/** A service refused the stored sign-in. Screens then ask the user to reconnect. */
export function markExpired(service: string): void {
  const { spotify, set } = useConnections.getState();
  if (service !== 'spotify' || spotify.status !== 'connected') return;
  set('spotify', { status: 'expired', accountLabel: spotify.accountLabel });
}
