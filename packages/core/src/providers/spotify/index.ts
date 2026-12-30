import { ProviderError } from '../../errors';
import { type RequestJsonInit, requestJson } from '../../util/http';
import type { MusicProvider, ProviderCapabilities, ProviderContext } from '../types';
import { createSpotifyReads } from './read';
import { createSpotifySearch } from './search';
import { createSpotifyWrites, type SpotifyRequest } from './write';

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

export function createSpotifyProvider(ctx: ProviderContext): SpotifyProvider {
  const request: SpotifyRequest = async <T>(path: string, init: RequestJsonInit = {}) => {
    if (!ctx.getAccessToken) {
      throw new ProviderError({
        code: 'auth_invalid',
        provider: 'spotify',
        message: 'Connect Spotify first',
      });
    }
    const token = await ctx.getAccessToken();
    return requestJson<T>(ctx, 'spotify', `${SPOTIFY_API}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
  };
  const get: SpotifyGet = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });

  const reads = createSpotifyReads(ctx, get);
  const writes = createSpotifyWrites({
    request,
    getMe: reads.getMe,
    invalidatePlaylistCache: reads.invalidatePlaylistCache,
  });

  return {
    id: 'spotify',
    capabilities: SPOTIFY_CAPABILITIES,
    getMe: reads.getMe,
    listPlaylists: reads.listPlaylists,
    getPlaylist: reads.getPlaylist,
    getEntries: reads.getEntries,
    findPlaylistsByName: reads.findPlaylistsByName,
    isInLibrary: reads.isInLibrary,
    searchBatch: createSpotifySearch(get),
    createPlaylist: writes.createPlaylist,
    addTracks: writes.addTracks,
    removeEntries: writes.removeEntries,
  };
}
