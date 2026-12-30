export type ProviderId = 'spotify' | 'youtube-music' | 'apple-music';

export interface Track {
  /** Provider-native id: Spotify track id, YouTube videoId, Apple catalog song id. */
  id: string;
  provider: ProviderId;
  title: string;
  /** Display names, primary artist first. Never empty (use ['Unknown Artist']). */
  artists: string[];
  album?: string;
  durationMs?: number;
  /** Uppercased, no dashes, 12 chars. Spotify + Apple only. */
  isrc?: string;
  explicit?: boolean;
  /** Spotify: false for local files / unavailable; YT: false for deleted/private videos. */
  playable: boolean;
  /** YouTube only: 'song' (ATV, official audio) | 'video' (OMV/UGC). */
  ytKind?: 'song' | 'video';
  /** Web URL for "open in app" links. */
  url?: string;
}

export interface PlaylistEntry {
  track: Track;
  /** 0-based position in the playlist. */
  position: number;
  /**
   * Identifies this *occurrence* (needed to delete one duplicate only).
   * YouTube InnerTube: setVideoId. YouTube Data API: playlistItem id. Spotify/Apple: undefined.
   */
  entryId?: string;
}

export interface Playlist {
  id: string;
  provider: ProviderId;
  name: string;
  description?: string;
  trackCount?: number;
  /** True if the connected user can modify it. Only owned playlists are sync targets. */
  isOwned: boolean;
  isPublic?: boolean;
  imageUrl?: string;
  url?: string;
  /** Spotify snapshot_id; opaque elsewhere. */
  snapshot?: string;
}

/** A user-supplied reference: provider id or a share URL (Apple). */
export type PlaylistRef =
  { provider: ProviderId; id: string } | { provider: ProviderId; url: string };

export interface Page<T> {
  items: T[];
  /** Opaque cursor for the next page; null when done. Must be JSON-serializable (persisted in jobs). */
  next: string | null;
  total?: number;
}
