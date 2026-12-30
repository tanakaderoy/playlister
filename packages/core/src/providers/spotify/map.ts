import type { Playlist, Track } from '../../model';

/** The parts of a Spotify track object (or local file) that we read. */
export interface SpotifyTrackObject {
  /** Null for local files. */
  id?: string | null;
  type?: string;
  name?: string | null;
  uri?: string;
  duration_ms?: number;
  explicit?: boolean;
  is_local?: boolean;
  is_playable?: boolean;
  external_ids?: { isrc?: string };
  external_urls?: { spotify?: string };
  artists?: Array<{ name?: string | null }>;
  album?: { name?: string | null };
}

/** The parts of a Spotify playlist object that we read. */
export interface SpotifyPlaylistObject {
  id: string;
  name?: string | null;
  description?: string | null;
  owner?: { id?: string };
  collaborative?: boolean;
  public?: boolean | null;
  images?: Array<{ url: string }> | null;
  external_urls?: { spotify?: string };
  snapshot_id?: string;
  items?: { total?: number };
  /** Deprecated name of `items`. */
  tracks?: { total?: number };
}

/** The caller must pass an item with an id: local files get a synthetic one (see `getEntries`). */
export function mapSpotifyTrack(item: SpotifyTrackObject & { id: string }): Track {
  const artists = (item.artists ?? []).flatMap((artist) => (artist.name ? [artist.name] : []));
  return {
    id: item.id,
    provider: 'spotify',
    title: item.name ?? '',
    artists: artists.length > 0 ? artists : ['Unknown Artist'],
    album: item.album?.name || undefined,
    durationMs: item.duration_ms,
    isrc: item.external_ids?.isrc?.replaceAll('-', '').toUpperCase() || undefined,
    explicit: item.explicit,
    playable: !item.is_local && item.is_playable !== false,
    url: item.external_urls?.spotify,
  };
}

export function mapSpotifyPlaylist(p: SpotifyPlaylistObject, meId: string): Playlist {
  return {
    id: p.id,
    provider: 'spotify',
    name: p.name ?? '',
    description: p.description || undefined,
    trackCount: p.items?.total ?? p.tracks?.total,
    isOwned: p.owner?.id === meId || p.collaborative === true,
    isPublic: p.public ?? undefined,
    imageUrl: p.images?.[0]?.url,
    url: p.external_urls?.spotify,
    snapshot: p.snapshot_id,
  };
}

const PLAYLIST_URL = /open\.spotify\.com\/(?:intl-[a-z]+\/)?playlist\/([A-Za-z0-9]+)/;
const PLAYLIST_URI = /^\s*spotify:playlist:([A-Za-z0-9]+)\s*$/;

/** The playlist id in a share URL or `spotify:playlist:<id>` URI, else null. */
export function parseSpotifyPlaylistUrl(url: string): string | null {
  return (PLAYLIST_URL.exec(url) ?? PLAYLIST_URI.exec(url))?.[1] ?? null;
}
