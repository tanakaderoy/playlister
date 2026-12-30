import type { Page, Playlist, PlaylistEntry, PlaylistRef, ProviderId, Track } from '../model';
import type { Throttle } from '../util/throttle';

export interface ProviderContext {
  fetch: typeof globalThis.fetch;
  /** Returns a valid access token, refreshing if needed. Throws ProviderError('auth_expired'). */
  getAccessToken?: () => Promise<string>;
  /** YouTube cookie for InnerTube calls (sent as X-YT-Cookie). */
  getYtCookie?: () => Promise<string | null>;
  /** Base URL of Netlify functions, e.g. "https://playlister.netlify.app" or "" for same-origin web. */
  apiBaseUrl: string;
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  throttle: Throttle; // §8, one instance per provider
}

export interface ProviderCapabilities {
  canRead: boolean;
  canWrite: boolean; // create playlist + add tracks
  canRemove: boolean; // remove specific occurrences
  canSearch: boolean;
  /** Max ids per addTracks call. */
  maxAddBatch: number;
  /** Max entries per removeEntries call. */
  maxRemoveBatch: number;
  /** Max queries per searchBatch call. */
  maxSearchBatch: number;
  /** ISRC lookup available in search (Spotify only). */
  isrcSearch: boolean;
  /** Daily write budget in operations if quota-limited (YT Data API ≈ 190), else undefined. */
  dailyWriteBudget?: number;
}

export interface TrackQuery {
  /** Caller-chosen key echoed back in results (use source track id). */
  key: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  isrc?: string;
  /** Provider the queried track came from (for parseTitle/normalizeArtists rules). */
  sourceProvider?: ProviderId;
}

export interface SearchResult {
  key: string;
  candidates: Track[]; // best-first as returned by the provider, max 5
}

export interface CreatePlaylistInput {
  name: string;
  description?: string; // default: "Synced by Playlister"
  isPublic?: boolean; // default false (private)
  /** Optional first batch of track ids (InnerTube create accepts ids). */
  initialTrackIds?: string[];
}

export interface MusicProvider {
  readonly id: ProviderId;
  readonly capabilities: ProviderCapabilities;

  /** Owned + followed playlists of the connected user. */
  listPlaylists(cursor: string | null, signal?: AbortSignal): Promise<Page<Playlist>>;
  /** Resolve an id or a share URL to playlist metadata. */
  getPlaylist(ref: PlaylistRef, signal?: AbortSignal): Promise<Playlist>;
  /** Entries in playlist order, one page per call. */
  getEntries(
    playlistId: string,
    cursor: string | null,
    signal?: AbortSignal,
  ): Promise<Page<PlaylistEntry>>;
  /** Owned playlists whose normalizedName equals normalizePlaylistName(name). */
  findPlaylistsByName(name: string, signal?: AbortSignal): Promise<Playlist[]>;
  /** Whether `listPlaylists` still includes the playlist. `getPlaylist` may find one it does not. */
  isInLibrary(playlistId: string, signal?: AbortSignal): Promise<boolean>;
  createPlaylist(input: CreatePlaylistInput, signal?: AbortSignal): Promise<Playlist>;
  /** Append ids in order (length ≤ maxAddBatch). Optional insert position (Spotify only). */
  addTracks(
    playlistId: string,
    trackIds: string[],
    opts?: { position?: number },
    signal?: AbortSignal,
  ): Promise<{ snapshot?: string }>;
  /** Remove exact occurrences (length ≤ maxRemoveBatch). */
  removeEntries(
    playlistId: string,
    entries: RemoveTarget[],
    signal?: AbortSignal,
  ): Promise<{ snapshot?: string }>;
  /** Batch search (length ≤ maxSearchBatch). May return fewer results + `remaining` keys on deadline. */
  searchBatch(
    queries: TrackQuery[],
    signal?: AbortSignal,
  ): Promise<{ results: SearchResult[]; remaining: string[] }>;
}

export interface RemoveTarget {
  trackId: string;
  /** Required where capabilities need occurrence ids (YouTube). */
  entryId?: string;
  /** Position of the occurrence (informational; Spotify removes all occurrences of a uri). */
  position: number;
}
