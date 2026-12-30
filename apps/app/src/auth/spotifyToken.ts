import {
  createTokenGetter,
  parseStoredToken,
  refreshSpotifyToken,
  type StoredToken,
} from '@playlister/core';
import { config } from '../config';
import { SPOTIFY_SECURE_KEY } from '../state/connections';
import { secureStore } from '../storage';

// Apart from `auth/spotify` (which re-exports the getter) so that `sync/providers` can use it
// without a require cycle.
export const saveSpotifyToken = (token: StoredToken) =>
  secureStore.set(SPOTIFY_SECURE_KEY, JSON.stringify(token));

export const spotifyToken = createTokenGetter({
  provider: 'spotify',
  load: async () => parseStoredToken(await secureStore.get(SPOTIFY_SECURE_KEY)),
  save: saveSpotifyToken,
  refresh: (refreshToken) =>
    refreshSpotifyToken(globalThis.fetch.bind(globalThis), config.spotifyClientId, refreshToken),
  now: Date.now,
});
