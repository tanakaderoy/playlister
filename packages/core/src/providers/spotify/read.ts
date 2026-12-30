import { ProviderError } from '../../errors';
import { normalizePlaylistName } from '../../match/normalize';
import type { Page, Playlist, PlaylistEntry, PlaylistRef } from '../../model';
import type { ProviderContext } from '../types';
import type { SpotifyGet } from './index';
import {
  mapSpotifyPlaylist,
  mapSpotifyTrack,
  parseSpotifyPlaylistUrl,
  type SpotifyPlaylistObject,
  type SpotifyTrackObject,
} from './map';

const PLAYLIST_FIELDS =
  'id,name,description,owner(id),public,collaborative,snapshot_id,images,external_urls,items(total)';
const ENTRY_FIELDS =
  'next,total,items(is_local,item(id,name,uri,duration_ms,explicit,is_playable,external_ids(isrc),artists(name),album(name),type,external_urls))';
const PLAYLIST_CACHE_MS = 5 * 60_000;

interface Paging<T> {
  items: T[];
  next: string | null;
  total?: number;
}

interface RawEntry {
  is_local?: boolean;
  item?: SpotifyTrackObject | null;
}

/** The cursor of the following page. It counts raw rows, including any we leave out. */
const nextCursor = (data: Paging<unknown>, offset: number): string | null =>
  data.next ? String(offset + data.items.length) : null;

/** Null for rows without a track: removed tracks and podcast episodes. */
function toEntry(raw: RawEntry | null, position: number): PlaylistEntry | null {
  const item = raw?.item;
  if (!item || item.type === 'episode') return null;
  const isLocal = raw.is_local === true || item.is_local === true;
  // Duplicate detection keys on the id. Anything without a real Spotify id gets one per entry and
  // is unplayable: it cannot be added back, so two copies must never look like duplicates.
  const spotifyId = isLocal ? undefined : item.id;
  const id = spotifyId || `${isLocal ? 'local' : 'unavailable'}:${position}`;
  const track = mapSpotifyTrack({ ...item, id, is_local: isLocal });
  if (!spotifyId) track.playable = false;
  return { track, position };
}

export function createSpotifyReads(ctx: ProviderContext, get: SpotifyGet) {
  let me: { id: string; displayName: string } | undefined;
  let cache: { playlists: Playlist[]; at: number } | undefined;

  async function getMe(signal?: AbortSignal) {
    if (!me) {
      const data = await get<{ id: string; display_name?: string | null }>('/me', signal);
      me = { id: data.id, displayName: data.display_name ?? data.id };
    }
    return me;
  }

  async function listPlaylists(
    cursor: string | null,
    signal?: AbortSignal,
  ): Promise<Page<Playlist>> {
    const offset = Number(cursor ?? 0);
    const { id: meId } = await getMe(signal);
    const data = await get<Paging<SpotifyPlaylistObject | null>>(
      `/me/playlists?limit=50&offset=${offset}`,
      signal,
    );
    return {
      items: data.items.flatMap((p) => (p ? [mapSpotifyPlaylist(p, meId)] : [])),
      next: nextCursor(data, offset),
      total: data.total,
    };
  }

  async function getPlaylist(ref: PlaylistRef, signal?: AbortSignal): Promise<Playlist> {
    const id = 'url' in ref ? parseSpotifyPlaylistUrl(ref.url) : ref.id;
    if (!id) {
      throw new ProviderError({
        code: 'invalid_input',
        provider: 'spotify',
        message: 'Paste a link to a Spotify playlist',
      });
    }
    const { id: meId } = await getMe(signal);
    const data = await get<SpotifyPlaylistObject>(
      `/playlists/${encodeURIComponent(id)}?fields=${PLAYLIST_FIELDS}`,
      signal,
    );
    return mapSpotifyPlaylist(data, meId);
  }

  async function getEntries(
    playlistId: string,
    cursor: string | null,
    signal?: AbortSignal,
  ): Promise<Page<PlaylistEntry>> {
    const offset = Number(cursor ?? 0);
    const data = await get<Paging<RawEntry | null>>(
      `/playlists/${encodeURIComponent(playlistId)}/items?limit=100&offset=${offset}&fields=${ENTRY_FIELDS}`,
      signal,
    );
    return {
      items: data.items.flatMap((raw, i) => toEntry(raw, offset + i) ?? []),
      next: nextCursor(data, offset),
      total: data.total,
    };
  }

  async function allPlaylists(signal?: AbortSignal): Promise<Playlist[]> {
    if (cache && ctx.now() - cache.at < PLAYLIST_CACHE_MS) return cache.playlists;
    const playlists: Playlist[] = [];
    let cursor: string | null = null;
    do {
      const page: Page<Playlist> = await listPlaylists(cursor, signal);
      playlists.push(...page.items);
      cursor = page.next;
    } while (cursor !== null);
    cache = { playlists, at: ctx.now() };
    return playlists;
  }

  async function findPlaylistsByName(name: string, signal?: AbortSignal): Promise<Playlist[]> {
    const wanted = normalizePlaylistName(name);
    const playlists = await allPlaylists(signal);
    return playlists.filter((p) => p.isOwned && normalizePlaylistName(p.name) === wanted);
  }

  async function isInLibrary(playlistId: string, signal?: AbortSignal): Promise<boolean> {
    return (await allPlaylists(signal)).some((p) => p.id === playlistId);
  }

  /** For writes: a created playlist must show up in the next search by name. */
  function invalidatePlaylistCache(): void {
    cache = undefined;
  }

  return {
    getMe,
    listPlaylists,
    getPlaylist,
    getEntries,
    findPlaylistsByName,
    isInLibrary,
    invalidatePlaylistCache,
  };
}
