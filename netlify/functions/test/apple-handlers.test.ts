import { readFileSync } from 'node:fs';
import type { AppleSongResource, AppleTracksResponse } from '@playlister/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import playlistHandler from '../handlers/apple-playlist.mjs';
import tracksHandler from '../handlers/apple-tracks.mjs';
import { APPLE_UA, clearAppleToken, getAppleToken } from '../lib/apple-token';

vi.mock('../lib/apple-token', () => ({
  APPLE_UA: 'test-agent',
  getAppleToken: vi.fn(),
  clearAppleToken: vi.fn(),
}));

const playlistFixture: unknown = JSON.parse(
  readFileSync(new URL('./fixtures/apple/playlist.json', import.meta.url), 'utf8'),
);

const SHARE_URL = 'https://music.apple.com/us/playlist/road-trip/pl.x';
const CATALOG = 'https://amp-api.music.apple.com/v1/catalog/us/playlists/pl.x';

const songs = (count: number, from = 0): AppleSongResource[] =>
  Array.from({ length: count }, (_, i) => ({
    id: String(from + i),
    type: 'songs',
    attributes: { name: `Song ${from + i}`, artistName: 'Artist', playParams: { id: 'p' } },
  }));

const NEXT = '/v1/catalog/us/playlists/pl.x/tracks?offset=100';

const fetchMock = vi.fn<typeof fetch>();
const reply = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

const getPlaylist = (url?: string) => {
  const query = url === undefined ? '' : `?url=${encodeURIComponent(url)}`;
  return playlistHandler(new Request(`http://localhost/api/apple/playlist${query}`));
};

const getTracks = (query = 'sf=us&id=pl.x') =>
  tracksHandler(new Request(`http://localhost/api/apple/tracks?${query}`));

beforeEach(() => {
  vi.mocked(getAppleToken).mockReset().mockResolvedValue('tok');
  vi.mocked(clearAppleToken).mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GET /api/apple/playlist', () => {
  it('maps the playlist and calls Apple with the web player headers', async () => {
    reply(playlistFixture);

    const res = await getPlaylist(`${SHARE_URL}?l=en-GB`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      storefront: 'us',
      playlist: {
        id: 'us/pl.x',
        provider: 'apple-music',
        name: 'Road Trip',
        description: 'Songs for the road.',
        trackCount: 3,
        isOwned: false,
        isPublic: true,
        imageUrl: 'https://example.com/art/300x300bb.jpg',
        url: SHARE_URL,
      },
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(CATALOG);
    expect(init?.headers).toEqual({
      Authorization: 'Bearer tok',
      Origin: 'https://music.apple.com',
      Accept: 'application/json',
      'User-Agent': APPLE_UA,
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ['another site', 'https://example.com/playlist/pl.x'],
    ['an album', 'https://music.apple.com/us/album/name/123'],
    ['too long', `${SHARE_URL}?${'a'.repeat(500)}`],
    ['missing', undefined],
  ])('rejects a URL that is %s', async (_, url) => {
    const res = await getPlaylist(url);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: 'invalid_input', message: 'Paste a link to an Apple Music playlist' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports backend_unavailable when Apple returns no playlist', async () => {
    reply({ data: [] });

    const res = await getPlaylist(SHARE_URL);

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: 'backend_unavailable' } });
  });
});

describe('GET /api/apple/tracks', () => {
  it('returns a page of 100 and the next offset', async () => {
    reply({ data: songs(100), next: NEXT });

    const res = await getTracks();
    const body = (await res.json()) as AppleTracksResponse;

    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0]![0]).toBe(`${CATALOG}/tracks?limit=100&offset=0`);
    expect(body.entries.map((e) => e.position)).toEqual([...Array(100).keys()]);
    expect(body.entries[0]?.track).toMatchObject({ id: '0', provider: 'apple-music' });
    expect(body.next).toBe('100');
  });

  it('ends on a short page without next', async () => {
    reply({ data: songs(20, 100) });

    const body = (await (
      await getTracks('sf=us&id=pl.x&offset=100')
    ).json()) as AppleTracksResponse;

    expect(fetchMock.mock.calls[0]![0]).toBe(`${CATALOG}/tracks?limit=100&offset=100`);
    expect(body.entries).toHaveLength(20);
    expect(body.entries[0]?.position).toBe(100);
    expect(body.next).toBeNull();
  });

  it('assumes another page after a full one without next', async () => {
    reply({ data: songs(100) });

    expect(((await (await getTracks()).json()) as AppleTracksResponse).next).toBe('100');
  });

  it('does not repeat an offset when a page is empty', async () => {
    reply({ data: [], next: NEXT });

    expect(await (await getTracks()).json()).toEqual({ entries: [], next: null });
  });

  it('skips a song without an id but counts it in positions and next', async () => {
    const data = songs(100);
    data[1] = { ...data[1]!, id: '' };
    reply({ data, next: NEXT });

    const body = (await (
      await getTracks('sf=us&id=pl.x&offset=200')
    ).json()) as AppleTracksResponse;

    expect(body.entries).toHaveLength(99);
    expect(body.entries.slice(0, 2).map((e) => e.position)).toEqual([200, 202]);
    expect(body.next).toBe('300');
  });

  it.each([
    'id=pl.x',
    'sf=USA&id=pl.x',
    'sf=us&id=abc',
    'sf=us&id=pl.x%2Ftracks',
    'sf=us&id=pl.x&offset=-1',
    'sf=us&id=pl.x&offset=ten',
  ])('rejects %s', async (query) => {
    const res = await getTracks(query);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports backend_unavailable when the response has no data', async () => {
    reply({});

    expect((await getTracks()).status).toBe(502);
  });
});

describe('catalog errors', () => {
  it('gets a new token once after a 401', async () => {
    vi.mocked(getAppleToken).mockResolvedValueOnce('old').mockResolvedValueOnce('new');
    reply({}, 401);
    reply({ data: songs(1) });

    const res = await getTracks();

    expect(res.status).toBe(200);
    expect(clearAppleToken).toHaveBeenCalledTimes(1);
    expect(vi.mocked(getAppleToken).mock.calls[1]![0]).toMatchObject({ force: true });
    expect(fetchMock.mock.calls[1]![1]?.headers).toMatchObject({ Authorization: 'Bearer new' });
  });

  it('gives up after a second 401', async () => {
    reply({}, 401);
    reply({}, 401);

    const res = await getTracks();

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: { code: 'backend_unavailable', message: 'Apple Music token rejected' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [404, 404, 'not_found', 'Playlist is private or was removed'],
    [429, 429, 'rate_limited', 'Apple Music is rate limiting'],
    [500, 502, 'upstream_error', 'Apple Music answered 500'],
    [400, 502, 'upstream_error', 'Apple Music answered 400'],
  ])('maps %i to %i %s', async (upstream, status, code, message) => {
    reply({}, upstream);

    const res = await getPlaylist(SHARE_URL);

    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { code, message } });
    expect(res.headers.get('Retry-After')).toBe(upstream === 429 ? '30' : null);
  });

  it.each([
    ['a timeout', new DOMException('slow', 'TimeoutError'), 504, 'timeout'],
    ['a network failure', new TypeError('fetch failed'), 502, 'upstream_error'],
  ])('reports %s', async (_, failure, status, code) => {
    fetchMock.mockRejectedValueOnce(failure);

    const res = await getTracks();

    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { code } });
  });

  it('reports a body that is not JSON', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>'));

    const res = await getTracks();

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: 'backend_unavailable' } });
  });

  it('times out when the token takes the whole budget', async () => {
    vi.useFakeTimers();
    vi.mocked(getAppleToken).mockReturnValue(new Promise(() => {}));

    const pending = getTracks();
    await vi.advanceTimersByTimeAsync(8000);
    const res = await pending;

    expect(res.status).toBe(504);
    expect(await res.json()).toMatchObject({ error: { code: 'timeout' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives the catalog request only what the token left', async () => {
    vi.useFakeTimers();
    vi.mocked(getAppleToken).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve('tok'), 7000)),
    );
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    reply({ data: songs(1) });

    const pending = getTracks();
    await vi.advanceTimersByTimeAsync(7000);

    expect((await pending).status).toBe(200);
    expect(timeout).toHaveBeenCalledWith(1000);
  });
});
