import { ProviderError } from '../../errors';
import { requestJson } from '../../util/http';
import type { MusicProvider, ProviderCapabilities, ProviderContext } from '../types';
import { createSpotifyReads } from './read';
import { createSpotifySearch } from './search';

export const SPOTIFY_API = 'https://api.spotify.com/v1';

export const SPOTIFY_CAPABILITIES: ProviderCapabilities = {
  canRead: true,
  canWrite: true,
  canRemove: true,
  canSearch: true,
  maxAddBatch: 100,
  maxRemoveBatch: 100,
  maxSearchBatch: 1,
  isrcSearch: true,
};

export interface SpotifyProvider extends MusicProvider {
  getMe(signal?: AbortSignal): Promise<{ id: string; displayName: string }>;
}

/** An authorized GET of a path under `SPOTIFY_API`. */
export type SpotifyGet = <T>(path: string, signal?: AbortSignal) => Promise<T>;

async function unsupported(): Promise<never> {
  throw new ProviderError({
    code: 'unsupported',
    provider: 'spotify',
    message: 'Writing to Spotify is not supported yet',
    retryable: false,
  });
}

export function createSpotifyProvider(ctx: ProviderContext): SpotifyProvider {
  const get: SpotifyGet = async <T>(path: string, signal?: AbortSignal) => {
    if (!ctx.getAccessToken) {
      throw new ProviderError({
        code: 'auth_invalid',
        provider: 'spotify',
        message: 'Connect Spotify first',
      });
    }
    const token = await ctx.getAccessToken();
    return requestJson<T>(ctx, 'spotify', `${SPOTIFY_API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    });
  };

  const reads = createSpotifyReads(ctx, get);

  return {
    id: 'spotify',
    capabilities: SPOTIFY_CAPABILITIES,
    getMe: reads.getMe,
    listPlaylists: reads.listPlaylists,
    getPlaylist: reads.getPlaylist,
    getEntries: reads.getEntries,
    findPlaylistsByName: reads.findPlaylistsByName,
    searchBatch: createSpotifySearch(get),
    createPlaylist: unsupported,
    addTracks: unsupported,
    removeEntries: unsupported,
  };
}
