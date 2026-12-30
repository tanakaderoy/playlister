import type { ProviderId } from '@playlister/core';
import type { ServiceId } from '@playlister/ui';

export const toServiceId = (p: ProviderId): ServiceId =>
  p === 'spotify' ? 'spotify' : p === 'youtube-music' ? 'youtubeMusic' : 'appleMusic';

export const toProviderId = (s: ServiceId): ProviderId =>
  s === 'spotify' ? 'spotify' : s === 'youtubeMusic' ? 'youtube-music' : 'apple-music';

/** D21: YouTube Music shows "Coming soon" until M2 (#56) flips this to true. */
export const SERVICE_AVAILABLE: Record<ProviderId, boolean> = {
  spotify: true,
  'apple-music': true,
  'youtube-music': false,
};

export const ALL_PROVIDERS: ProviderId[] = ['spotify', 'youtube-music', 'apple-music'];

/** A playlist's page on the service. An Apple playlist only has the link that was shared. */
export function playlistUrl(provider: 'spotify' | 'youtube-music', playlistId: string): string {
  const id = encodeURIComponent(playlistId);
  return provider === 'youtube-music'
    ? `https://music.youtube.com/playlist?list=${id}`
    : `https://open.spotify.com/playlist/${id}`;
}
