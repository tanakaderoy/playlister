import { ProviderError } from '../../errors';
import type { Playlist, Track } from '../../model';
import { toApplePlaylistId } from './url';

/** The parts of an Apple catalog `songs` / `music-videos` resource that we read. */
export interface AppleSongResource {
  id: string;
  type: 'songs' | 'music-videos';
  attributes?: {
    name?: string;
    artistName?: string;
    albumName?: string;
    durationInMillis?: number;
    isrc?: string;
    url?: string;
    playParams?: { id: string };
    contentRating?: string;
  };
}

/** The parts of an Apple catalog `playlists` resource that we read. */
export interface ApplePlaylistResource {
  id: string;
  attributes?: {
    name?: string;
    description?: { standard?: string };
    artwork?: { url?: string };
    url?: string;
  };
  relationships?: {
    tracks?: { next?: string; meta?: { total?: number }; data?: AppleSongResource[] };
  };
}

/** Apple concatenates artists: "A, B & C". */
export function splitAppleArtists(s: string): string[] {
  return s
    .split(/, | & /)
    .map((artist) => artist.trim())
    .filter((artist) => artist !== '');
}

export function mapAppleSong(song: AppleSongResource): Track {
  // Duplicate detection keys on the id, so a song without one is a broken response, not a track.
  if (!song.id?.trim()) {
    throw new ProviderError({
      code: 'backend_unavailable',
      provider: 'apple-music',
      message: 'Apple Music returned a song without an id',
    });
  }
  const attributes = song.attributes ?? {};
  const artists = splitAppleArtists(attributes.artistName ?? '');
  return {
    id: song.id,
    provider: 'apple-music',
    title: attributes.name ?? '',
    artists: artists.length > 0 ? artists : ['Unknown Artist'],
    album: attributes.albumName,
    durationMs: attributes.durationInMillis,
    isrc: attributes.isrc?.toUpperCase(),
    explicit: attributes.contentRating === 'explicit',
    playable: song.type !== 'music-videos' && !!attributes.playParams,
    url: attributes.url,
  };
}

export function mapApplePlaylist(
  resource: ApplePlaylistResource,
  storefront: string,
  shareUrl: string,
): Playlist {
  const attributes = resource.attributes ?? {};
  const tracks = resource.relationships?.tracks;
  return {
    id: toApplePlaylistId(storefront, resource.id),
    provider: 'apple-music',
    name: attributes.name ?? '',
    // Editorial descriptions contain HTML such as <b>.
    description: attributes.description?.standard?.replace(/<\/?[a-z][^>]*>/gi, ''),
    // With a `next` page, `data` is only the first part, so its length would be wrong.
    trackCount: tracks?.meta?.total ?? (tracks?.next ? undefined : tracks?.data?.length),
    isOwned: false,
    isPublic: true,
    imageUrl: attributes.artwork?.url?.replace('{w}', '300').replace('{h}', '300'),
    url: attributes.url ?? shareUrl,
  };
}
