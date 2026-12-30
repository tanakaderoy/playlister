import { describe, expect, it, vi } from 'vitest';
import { ProviderError } from '../errors';
import type { ProviderContext } from '../providers/types';
import { Throttle } from '../util/throttle';
import { callFunction } from './client';
import { API_ROUTES } from './types';

const noSleep = async () => {};

function setup(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const res of responses) fetch.mockResolvedValueOnce(res);
  const ctx: ProviderContext = {
    fetch,
    apiBaseUrl: 'https://example.test',
    now: () => 0,
    sleep: noSleep,
    throttle: new Throttle({ ratePerSec: 1, burst: 100, now: () => 0, sleep: noSleep }),
  };
  return { ctx, fetch };
}

const unavailable = () =>
  Response.json({ error: { code: 'backend_unavailable', message: 'Broken' } }, { status: 502 });

describe('callFunction', () => {
  it('builds the URL, dropping undefined query values', async () => {
    const { ctx, fetch } = setup(Response.json({ ok: true }));

    await expect(
      callFunction(ctx, 'apple-music', API_ROUTES.appleTracks, {
        query: { sf: 'us', id: 'pl.a&b c', offset: 0, cursor: undefined },
      }),
    ).resolves.toEqual({ ok: true });

    expect(fetch.mock.calls[0]?.[0]).toBe(
      'https://example.test/api/apple/tracks?sf=us&id=pl.a%26b+c&offset=0',
    );
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'GET', headers: {} });
  });

  it('adds no "?" without query values', async () => {
    const { ctx, fetch } = setup(Response.json({}));

    await callFunction(ctx, 'youtube-music', API_ROUTES.ytPlaylists, {
      query: { cursor: undefined },
    });

    expect(fetch.mock.calls[0]?.[0]).toBe('https://example.test/api/yt/playlists');
  });

  it('POSTs a body and sends the cookie when given', async () => {
    const { ctx, fetch } = setup(Response.json({ added: 1 }));

    await callFunction(ctx, 'youtube-music', API_ROUTES.ytPlaylistAdd, {
      body: { playlistId: 'p', videoIds: ['v'] },
      ytCookie: 'SID=1',
    });

    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      headers: { 'X-YT-Cookie': 'SID=1', 'Content-Type': 'application/json' },
      body: '{"playlistId":"p","videoIds":["v"]}',
    });
  });

  it.each([undefined, null])('sends no cookie header for %s', async (ytCookie) => {
    const { ctx, fetch } = setup(Response.json({}));

    await callFunction(ctx, 'youtube-music', API_ROUTES.ytWhoami, { ytCookie });

    expect(fetch.mock.calls[0]?.[1]?.headers).toEqual({});
  });

  it('turns an error body into a ProviderError with the same code', async () => {
    const { ctx } = setup(unavailable());

    const error = await callFunction(ctx, 'youtube-music', API_ROUTES.ytWhoami).catch((e) => e);

    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({
      code: 'backend_unavailable',
      provider: 'youtube-music',
      message: 'Broken',
      status: 502,
    });
  });

  it('passes retry through', async () => {
    const upstream = () => new Response('', { status: 503 });
    const once = setup(upstream());
    const again = setup(upstream(), Response.json({ results: [] }));
    const init = { body: { queries: [] } };

    await expect(
      callFunction(once.ctx, 'youtube-music', API_ROUTES.ytSearch, init),
    ).rejects.toMatchObject({ code: 'upstream_error' });
    await expect(
      callFunction(again.ctx, 'youtube-music', API_ROUTES.ytSearch, { ...init, retry: true }),
    ).resolves.toEqual({ results: [] });

    expect(once.fetch).toHaveBeenCalledTimes(1);
    expect(again.fetch).toHaveBeenCalledTimes(2);
  });
});
