import { ProviderError, toProviderError } from '../../errors';
import type { Playlist } from '../../model';
import type { RequestJsonInit } from '../../util/http';
import type { CreatePlaylistInput, RemoveTarget } from '../types';
import { mapSpotifyPlaylist, type SpotifyPlaylistObject } from './map';

/** Spotify's limit of items in one add or remove request. */
export const SPOTIFY_WRITE_BATCH = 100;

/** An authorized request to a path under `SPOTIFY_API`. */
export type SpotifyRequest = <T>(path: string, init?: RequestJsonInit) => Promise<T>;

export interface SpotifyWriteDeps {
  request: SpotifyRequest;
  getMe: (signal?: AbortSignal) => Promise<{ id: string }>;
  invalidatePlaylistCache: () => void;
}

/** Spotify ids are base62. This keeps out the synthetic `local:` and `unavailable:` ids. */
const TRACK_ID = /^[A-Za-z0-9]+$/;

const invalid = (message: string) =>
  new ProviderError({ code: 'invalid_input', provider: 'spotify', message });

function toUri(trackId: string): string {
  if (!TRACK_ID.test(trackId)) {
    throw invalid(
      'Local files and unavailable tracks cannot be added to or removed from a playlist',
    );
  }
  return `spotify:track:${trackId}`;
}

function checkBatch(length: number): void {
  if (length < 1 || length > SPOTIFY_WRITE_BATCH) {
    throw invalid(`Spotify takes 1 to ${SPOTIFY_WRITE_BATCH} tracks per request`);
  }
}

const itemsPath = (playlistId: string) => `/playlists/${encodeURIComponent(playlistId)}/items`;

/**
 * No write is resent unless Spotify refused it with a 429 (D25): after a timeout, a lost connection
 * or a 5xx it may have been applied. Each call to `addTracks` or `removeEntries` is one request, so
 * a caller that batches knows how far it got from the calls that returned.
 */
export function createSpotifyWrites({ request, getMe, invalidatePlaylistCache }: SpotifyWriteDeps) {
  async function addTracks(
    playlistId: string,
    trackIds: string[],
    opts?: { position?: number },
    signal?: AbortSignal,
  ): Promise<{ snapshot?: string }> {
    checkBatch(trackIds.length);
    const uris = trackIds.map(toUri);
    const position = opts?.position;
    const data = await request<{ snapshot_id?: string } | undefined>(itemsPath(playlistId), {
      method: 'POST',
      body: { uris, ...(position !== undefined ? { position } : {}) },
      signal,
    });
    return { snapshot: data?.snapshot_id };
  }

  async function removeEntries(
    playlistId: string,
    entries: RemoveTarget[],
    signal?: AbortSignal,
  ): Promise<{ snapshot?: string }> {
    const uris = [...new Set(entries.map((entry) => toUri(entry.trackId)))];
    checkBatch(uris.length);
    // Removes every occurrence of each uri. Resending could also remove a copy added back in the
    // meantime, so DELETE gets the same retry rule as the other writes.
    const data = await request<{ snapshot_id?: string } | undefined>(itemsPath(playlistId), {
      method: 'DELETE',
      body: { items: uris.map((uri) => ({ uri })) },
      retry: 'rate-limited',
      signal,
    });
    return { snapshot: data?.snapshot_id };
  }

  async function createPlaylist(
    input: CreatePlaylistInput,
    signal?: AbortSignal,
  ): Promise<Playlist> {
    const initial = input.initialTrackIds ?? [];
    // Checked before creating, so a bad id does not leave an empty playlist behind.
    if (initial.length > 0) {
      checkBatch(initial.length);
      initial.forEach(toUri);
    }
    // Asked first: nothing but the add may fail once the playlist exists.
    const { id: meId } = await getMe(signal);

    let created: SpotifyPlaylistObject;
    try {
      created = await request<SpotifyPlaylistObject>('/me/playlists', {
        method: 'POST',
        body: {
          name: input.name,
          public: input.isPublic ?? false,
          description: input.description ?? 'Synced by Playlister',
        },
        signal,
      });
    } finally {
      // Also after a failure: the playlist may have been created all the same.
      invalidatePlaylistCache();
    }

    if (initial.length > 0) {
      try {
        await addTracks(created.id, initial, undefined, signal);
      } catch (e) {
        const error = toProviderError(e, 'spotify');
        // Not retryable: calling createPlaylist again would make a second playlist.
        throw new ProviderError({
          code: error.code,
          provider: 'spotify',
          status: error.status,
          retryAfterMs: error.retryAfterMs,
          retryable: false,
          cause: error,
          message: `Created the playlist, but 0 of ${initial.length} tracks are confirmed added: ${error.message}`,
        });
      }
    }
    return { ...mapSpotifyPlaylist(created, meId), isOwned: true, trackCount: 0 };
  }

  return { createPlaylist, addTracks, removeEntries };
}
