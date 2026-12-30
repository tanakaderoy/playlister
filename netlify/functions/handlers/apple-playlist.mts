import type { Config } from '@netlify/functions';
import {
  type ApplePlaylistResource,
  type ApplePlaylistResponse,
  appleShareUrl,
  mapApplePlaylist,
  ProviderError,
  parseAppleMusicUrl,
} from '@playlister/core';
import { z } from 'zod';
import { appleGet } from '../lib/apple-catalog';
import { handler, json } from '../lib/http';

const BAD_URL = 'Paste a link to an Apple Music playlist';

const query = z.object({ url: z.string(BAD_URL).max(500, BAD_URL) });

export default handler('apple-playlist', async (req) => {
  const { url } = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const parsed = parseAppleMusicUrl(url);
  if (!parsed) {
    throw new ProviderError({ code: 'invalid_input', provider: 'apple-music', message: BAD_URL });
  }
  const { storefront, playlistId } = parsed;

  const res = await appleGet<{ data?: ApplePlaylistResource[] }>(
    `/v1/catalog/${storefront}/playlists/${playlistId}`,
  );
  const resource = res.data?.[0];
  if (!resource) {
    throw new ProviderError({
      code: 'backend_unavailable',
      provider: 'apple-music',
      message: 'Apple Music returned no playlist',
    });
  }

  const body: ApplePlaylistResponse = {
    playlist: mapApplePlaylist(resource, storefront, appleShareUrl(storefront, playlistId)),
    storefront,
  };
  return json(body);
});

export const config: Config = { path: '/api/apple/playlist' };
