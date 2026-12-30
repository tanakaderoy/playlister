import type { ProviderId } from '@playlister/core';

// TODO(#16): import `ServiceId` from `@playlister/ui` once it is exported.
type ServiceId = 'spotify' | 'youtubeMusic' | 'appleMusic';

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
