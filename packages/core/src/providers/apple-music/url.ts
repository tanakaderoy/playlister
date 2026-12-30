import { ProviderError } from '../../errors';

export const APPLE_PLAYLIST_URL_RE =
  /^https?:\/\/(?:embed\.)?music\.apple\.com\/([a-z]{2})\/playlist\/(?:[^/]+\/)?(pl\.[A-Za-z0-9.\-_]+)/;

const APPLE_PLAYLIST_ID_RE = /^([a-z]{2})\/(pl\.[A-Za-z0-9.\-_]+)$/;

export function parseAppleMusicUrl(url: string): { storefront: string; playlistId: string } | null {
  const bare = url.trim().replace(/[?#].*$/, '');
  const [, storefront, playlistId] = APPLE_PLAYLIST_URL_RE.exec(bare) ?? [];
  return storefront && playlistId ? { storefront, playlistId } : null;
}

/** D7: Apple Playlist.id is `<storefront>/<pl.id>` so a single id carries the storefront. */
export function toApplePlaylistId(storefront: string, playlistId: string): string {
  return `${storefront}/${playlistId}`;
}

export function fromApplePlaylistId(id: string): { storefront: string; playlistId: string } {
  const [, storefront, playlistId] = APPLE_PLAYLIST_ID_RE.exec(id) ?? [];
  if (!storefront || !playlistId) {
    throw new ProviderError({
      code: 'invalid_input',
      provider: 'apple-music',
      message: 'Invalid Apple Music playlist id',
    });
  }
  return { storefront, playlistId };
}

export function appleShareUrl(storefront: string, playlistId: string): string {
  return `https://music.apple.com/${storefront}/playlist/${playlistId}`;
}
