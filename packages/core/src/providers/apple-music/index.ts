import { callFunction } from '../../api/client';
import { API_ROUTES, type ApplePlaylistResponse, type AppleTracksResponse } from '../../api/types';
import { ProviderError } from '../../errors';
import type { PlaylistRef } from '../../model';
import type { MusicProvider, ProviderContext } from '../types';
import { appleShareUrl, fromApplePlaylistId, parseAppleMusicUrl } from './url';

function shareUrlFor(ref: PlaylistRef): string {
  if ('url' in ref) {
    if (!parseAppleMusicUrl(ref.url)) {
      throw new ProviderError({
        code: 'invalid_input',
        provider: 'apple-music',
        message: 'Paste a link to an Apple Music playlist',
      });
    }
    return ref.url.trim();
  }
  const { storefront, playlistId } = fromApplePlaylistId(ref.id);
  return appleShareUrl(storefront, playlistId);
}

async function unsupported(): Promise<never> {
  throw new ProviderError({
    code: 'unsupported',
    provider: 'apple-music',
    message: 'Apple Music is read-only',
    retryable: false,
  });
}

/** Read-only: public playlists from share links, through our `/api/apple/*` functions. */
export function createAppleMusicProvider(ctx: ProviderContext): MusicProvider {
  return {
    id: 'apple-music',
    capabilities: {
      canRead: true,
      canWrite: false,
      canRemove: false,
      canSearch: false,
      maxAddBatch: 0,
      maxRemoveBatch: 0,
      maxSearchBatch: 0,
      isrcSearch: false,
    },

    listPlaylists: async () => ({ items: [], next: null }),
    findPlaylistsByName: async () => [],
    isInLibrary: async () => false,

    async getPlaylist(ref, signal) {
      const res = await callFunction<ApplePlaylistResponse>(
        ctx,
        'apple-music',
        API_ROUTES.applePlaylist,
        { query: { url: shareUrlFor(ref) }, signal },
      );
      return res.playlist;
    },

    async getEntries(playlistId, cursor, signal) {
      const { storefront, playlistId: id } = fromApplePlaylistId(playlistId);
      const res = await callFunction<AppleTracksResponse>(
        ctx,
        'apple-music',
        API_ROUTES.appleTracks,
        { query: { sf: storefront, id, offset: cursor ?? '0' }, signal },
      );
      return { items: res.entries, next: res.next };
    },

    createPlaylist: unsupported,
    addTracks: unsupported,
    removeEntries: unsupported,
    searchBatch: unsupported,
  };
}
