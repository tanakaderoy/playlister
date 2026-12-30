import type { SyncErrorCode } from '../errors';
import type { Playlist, PlaylistEntry, Track } from '../model';

export interface ApiErrorBody {
  error: { code: SyncErrorCode; message: string; retryAfterMs?: number };
}
export interface HealthResponse {
  ok: true;
  version: string;
}
export interface GoogleTokenRequest {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}
export interface GoogleTokenResponse {
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
  scope: string;
}
export interface GoogleRefreshRequest {
  refreshToken: string;
}
export interface GoogleRefreshResponse {
  accessToken: string;
  expiresIn: number;
  scope: string;
}
export interface ApplePlaylistResponse {
  playlist: Playlist;
  storefront: string;
}
export interface AppleTracksResponse {
  entries: PlaylistEntry[];
  next: string | null;
}
export interface YtWhoamiResponse {
  loggedIn: true;
  name: string;
  channelId: string | null;
}
export type YtSearchFilter = 'song' | 'video';
export interface YtSearchRequest {
  queries: Array<{ key: string; q: string; filter: YtSearchFilter }>;
}
export interface YtSearchResponse {
  results: Array<{ key: string; candidates: Track[] }>;
  remaining: string[];
}
export interface YtPlaylistsResponse {
  items: Playlist[];
  next: string | null;
}
export interface YtPlaylistItemsRequest {
  playlistId: string;
  cursor: string | null;
  positionOffset: number;
}
export interface YtPlaylistItemsResponse {
  playlist: Playlist | null;
  entries: PlaylistEntry[];
  next: string | null;
}
export interface YtPlaylistCreateRequest {
  name: string;
  description?: string;
  privacy: 'PRIVATE' | 'UNLISTED' | 'PUBLIC';
  videoIds: string[];
}
export interface YtPlaylistCreateResponse {
  playlist: Playlist;
}
export interface YtPlaylistAddRequest {
  playlistId: string;
  videoIds: string[];
}
export interface YtPlaylistAddResponse {
  added: number;
}
export interface YtPlaylistRemoveRequest {
  playlistId: string;
  setVideoIds: string[];
}
export interface YtPlaylistRemoveResponse {
  removed: number;
}

export const API_ROUTES = {
  health: '/api/health',
  googleToken: '/api/google/token',
  googleRefresh: '/api/google/refresh',
  applePlaylist: '/api/apple/playlist',
  appleTracks: '/api/apple/tracks',
  ytWhoami: '/api/yt/whoami',
  ytSearch: '/api/yt/search',
  ytPlaylists: '/api/yt/playlists',
  ytPlaylistItems: '/api/yt/playlist-items',
  ytPlaylistCreate: '/api/yt/playlist-create',
  ytPlaylistAdd: '/api/yt/playlist-add',
  ytPlaylistRemove: '/api/yt/playlist-remove',
} as const;
export type ApiRoute = (typeof API_ROUTES)[keyof typeof API_ROUTES];
export const API_LIMITS = {
  ytSearchQueries: 10,
  ytAddIds: 100,
  ytRemoveIds: 100,
  cookieMaxBytes: 8192,
  deadlineMs: 8000,
} as const;
