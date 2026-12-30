import {
  createAppleMusicProvider,
  createSpotifyProvider,
  defaultSleep,
  type MusicProvider,
  type ProviderContext,
  ProviderError,
  type ProviderId,
  type SpotifyProvider,
  THROTTLE_PRESETS,
  Throttle,
} from '@playlister/core';
import { spotifyToken } from '../auth/spotifyToken';
import { config } from '../config';
import { useConnections } from '../state/connections';

let spotify: SpotifyProvider | undefined;
let apple: MusicProvider | undefined;

/** No account: Apple playlists are public, and are read through our own functions. */
function getAppleMusic(): MusicProvider {
  apple ??= createAppleMusicProvider({
    fetch: globalThis.fetch.bind(globalThis),
    apiBaseUrl: config.apiBaseUrl,
    now: Date.now,
    sleep: defaultSleep,
    throttle: new Throttle({ ...THROTTLE_PRESETS.apple, now: Date.now, sleep: defaultSleep }),
  });
  return apple;
}

export function spotifyContext(getAccessToken: () => Promise<string>): ProviderContext {
  return {
    fetch: globalThis.fetch.bind(globalThis),
    getAccessToken,
    apiBaseUrl: config.apiBaseUrl,
    now: Date.now,
    sleep: defaultSleep,
    throttle: new Throttle({ ...THROTTLE_PRESETS.spotify, now: Date.now, sleep: defaultSleep }),
  };
}

export function getSpotify(): SpotifyProvider {
  if (useConnections.getState().spotify.status !== 'connected') {
    throw new ProviderError({
      code: 'auth_invalid',
      provider: 'spotify',
      message: 'Connect Spotify first',
    });
  }
  spotify ??= createSpotifyProvider(spotifyContext(spotifyToken.get));
  return spotify;
}

export function getProvider(
  id: ProviderId,
  _opts?: { ytBackend?: 'innertube' | 'data-api' },
): MusicProvider {
  if (id === 'spotify') return getSpotify();
  if (id === 'apple-music') return getAppleMusic();
  throw new ProviderError({
    code: 'unsupported',
    provider: id,
    message: 'This service is not available yet',
  });
}

/** Drops the memoized instances: they cache the account and its playlists. */
export function resetProviders(): void {
  spotify = undefined;
  apple = undefined;
}
