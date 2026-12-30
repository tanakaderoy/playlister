import type { Config } from '@netlify/functions';
import {
  type AppleSongResource,
  type AppleTracksResponse,
  mapAppleSong,
  ProviderError,
} from '@playlister/core';
import { z } from 'zod';
import { appleGet } from '../lib/apple-catalog';
import { handler, json } from '../lib/http';

const PAGE_SIZE = 100;

const query = z.object({
  sf: z.string().regex(/^[a-z]{2}$/, 'Invalid storefront'),
  id: z.string().regex(/^pl\.[A-Za-z0-9.\-_]+$/, 'Invalid playlist id'),
  offset: z
    .string()
    .regex(/^\d{1,6}$/, 'Invalid offset')
    .default('0'),
});

export default handler('apple-tracks', async (req) => {
  const params = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const offset = Number(params.offset);

  const res = await appleGet<{ data?: AppleSongResource[]; next?: string }>(
    `/v1/catalog/${params.sf}/playlists/${params.id}/tracks?limit=${PAGE_SIZE}&offset=${offset}`,
  );
  const { data } = res;
  if (!Array.isArray(data)) {
    throw new ProviderError({
      code: 'backend_unavailable',
      provider: 'apple-music',
      message: 'Apple Music returned no tracks',
    });
  }

  // A song without an id is skipped. Positions and `next` still count it, as Apple's offsets do.
  const entries = data.flatMap((song, i) =>
    song.id?.trim() ? [{ track: mapAppleSong(song), position: offset + i }] : [],
  );
  // Apple omits `next` on a full last page too, and an offset past the end is a 404, so a full page
  // alone doesn't mean there is more. An empty page never has a successor: it would repeat forever.
  const more = data.length > 0 && res.next !== undefined;

  const body: AppleTracksResponse = { entries, next: more ? String(offset + data.length) : null };
  return json(body);
});

export const config: Config = { path: '/api/apple/tracks' };
