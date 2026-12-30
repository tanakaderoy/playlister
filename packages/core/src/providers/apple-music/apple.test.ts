import { describe, expect, it, vi } from 'vitest';
import { API_ROUTES } from '../../api/types';
import { Throttle } from '../../util/throttle';
import type { ProviderContext } from '../types';
import { createAppleMusicProvider } from './index';
import { type AppleSongResource, mapApplePlaylist, mapAppleSong, splitAppleArtists } from './map';
import { appleShareUrl, fromApplePlaylistId, parseAppleMusicUrl, toApplePlaylistId } from './url';

const EDITORIAL_URL =
  'https://music.apple.com/us/playlist/amapiano-lifestyle/pl.c636d9c5362c49da8e3eb3834ebb0924';
const USER_URL = 'https://music.apple.com/za/playlist/road-trip/pl.u-76oNlDMtvjZBLp';

describe('parseAppleMusicUrl', () => {
  it.each([
    [EDITORIAL_URL, 'us', 'pl.c636d9c5362c49da8e3eb3834ebb0924'],
    [USER_URL, 'za', 'pl.u-76oNlDMtvjZBLp'],
    [
      'https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb',
      'us',
      'pl.f4d106fed2bd41149aaacabb233eb5eb',
    ],
    ['https://music.apple.com/gb/playlist/pl.u-abc123?l=en-GB', 'gb', 'pl.u-abc123'],
    ['https://embed.music.apple.com/us/playlist/x/pl.abc#t', 'us', 'pl.abc'],
    [`  ${EDITORIAL_URL}?i=1\n`, 'us', 'pl.c636d9c5362c49da8e3eb3834ebb0924'],
  ])('parses %s', (url, storefront, playlistId) => {
    expect(parseAppleMusicUrl(url)).toEqual({ storefront, playlistId });
  });

  it.each([
    'https://music.apple.com/us/album/x/123',
    'https://example.com/us/playlist/x/pl.abc',
    'not a url',
    '',
  ])('rejects "%s"', (url) => {
    expect(parseAppleMusicUrl(url)).toBeNull();
  });
});

describe('Apple playlist ids', () => {
  it('round-trips storefront and playlist id', () => {
    const id = toApplePlaylistId('us', 'pl.u-abc123');
    expect(id).toBe('us/pl.u-abc123');
    expect(fromApplePlaylistId(id)).toEqual({ storefront: 'us', playlistId: 'pl.u-abc123' });
  });

  it.each(['pl.abc', 'us/abc', 'usa/pl.abc', 'us/pl.abc/x', ''])('rejects "%s"', (id) => {
    expect(() => fromApplePlaylistId(id)).toThrowError(
      expect.objectContaining({ code: 'invalid_input' }),
    );
  });

  it('builds a share URL that parses back', () => {
    const url = appleShareUrl('us', 'pl.abc');
    expect(url).toBe('https://music.apple.com/us/playlist/pl.abc');
    expect(parseAppleMusicUrl(url)).toEqual({ storefront: 'us', playlistId: 'pl.abc' });
  });
});

const song: AppleSongResource = {
  id: '585972803',
  type: 'songs',
  attributes: {
    name: 'Song',
    artistName: 'A, B & C',
    albumName: 'Album',
    durationInMillis: 214000,
    isrc: 'usum71703861',
    url: 'https://music.apple.com/us/song/585972803',
    playParams: { id: '585972803' },
    contentRating: 'explicit',
  },
};

describe('mapAppleSong', () => {
  it('maps a song', () => {
    expect(mapAppleSong(song)).toEqual({
      id: '585972803',
      provider: 'apple-music',
      title: 'Song',
      artists: ['A', 'B', 'C'],
      album: 'Album',
      durationMs: 214000,
      isrc: 'USUM71703861',
      explicit: true,
      playable: true,
      url: 'https://music.apple.com/us/song/585972803',
    });
  });

  it('is unplayable without playParams or as a music video', () => {
    const withoutPlayParams = {
      ...song,
      attributes: { ...song.attributes, playParams: undefined },
    };
    expect(mapAppleSong(withoutPlayParams).playable).toBe(false);
    expect(mapAppleSong({ ...song, type: 'music-videos' }).playable).toBe(false);
  });

  it('never returns empty artists', () => {
    expect(mapAppleSong({ id: '1', type: 'songs' }).artists).toEqual(['Unknown Artist']);
    expect(splitAppleArtists('Solo')).toEqual(['Solo']);
  });

  it.each(['', '  ', undefined])('refuses to map a song with id %j', (id) => {
    expect(() => mapAppleSong({ ...song, id: id as string })).toThrowError(
      expect.objectContaining({ code: 'backend_unavailable' }),
    );
  });
});

describe('mapApplePlaylist', () => {
  it('maps a playlist, preferring meta.total and sizing the artwork', () => {
    const playlist = mapApplePlaylist(
      {
        id: 'pl.abc',
        attributes: {
          name: 'Mix',
          description: { standard: '<b>Desc</b>' },
          artwork: { url: 'https://img.test/{w}x{h}bb.jpg' },
        },
        relationships: { tracks: { meta: { total: 120 }, data: [song] } },
      },
      'us',
      EDITORIAL_URL,
    );

    expect(playlist).toEqual({
      id: 'us/pl.abc',
      provider: 'apple-music',
      name: 'Mix',
      description: 'Desc',
      trackCount: 120,
      isOwned: false,
      isPublic: true,
      imageUrl: 'https://img.test/300x300bb.jpg',
      url: EDITORIAL_URL,
    });
  });

  it('counts the included tracks without meta.total', () => {
    const resource = { id: 'pl.abc', relationships: { tracks: { data: [song] } } };
    expect(mapApplePlaylist(resource, 'us', EDITORIAL_URL).trackCount).toBe(1);
  });

  it('leaves the count unknown when only the first page is included', () => {
    const tracks = { next: '/next?offset=100', data: [song] };
    const resource = { id: 'pl.abc', relationships: { tracks } };
    expect(mapApplePlaylist(resource, 'us', EDITORIAL_URL).trackCount).toBeUndefined();
  });
});

function setup(body: unknown = {}) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json(body));
  const noSleep = async () => {};
  const ctx: ProviderContext = {
    fetch,
    apiBaseUrl: '',
    now: () => 0,
    sleep: noSleep,
    throttle: new Throttle({ ratePerSec: 1, burst: 100, now: () => 0, sleep: noSleep }),
  };
  return { provider: createAppleMusicProvider(ctx), fetch };
}

describe('createAppleMusicProvider', () => {
  it('is read-only', () => {
    expect(setup().provider.capabilities).toMatchObject({ canRead: true, canWrite: false });
  });

  it.each([EDITORIAL_URL, USER_URL])('resolves the share link %s', async (url) => {
    const { provider, fetch } = setup({ playlist: { id: 'x' }, storefront: 'us' });

    await expect(provider.getPlaylist({ provider: 'apple-music', url })).resolves.toEqual({
      id: 'x',
    });
    expect(fetch.mock.calls[0]?.[0]).toBe(
      `${API_ROUTES.applePlaylist}?url=${encodeURIComponent(url)}`,
    );
  });

  it('resolves an id through its share URL', async () => {
    const { provider, fetch } = setup({ playlist: {} });

    await provider.getPlaylist({ provider: 'apple-music', id: 'us/pl.x' });

    expect(fetch.mock.calls[0]?.[0]).toBe(
      `/api/apple/playlist?url=${encodeURIComponent('https://music.apple.com/us/playlist/pl.x')}`,
    );
  });

  it('rejects a link that is not an Apple Music playlist without calling out', async () => {
    const { provider, fetch } = setup();

    await expect(
      provider.getPlaylist({ provider: 'apple-music', url: 'not a url' }),
    ).rejects.toMatchObject({
      code: 'invalid_input',
      message: 'Paste a link to an Apple Music playlist',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reads entries page by page', async () => {
    const { provider, fetch } = setup({ entries: [], next: '100' });

    await expect(provider.getEntries('us/pl.x', null)).resolves.toEqual({
      items: [],
      next: '100',
    });
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/apple/tracks?sf=us&id=pl.x&offset=0');
  });

  it('passes the cursor as the offset', async () => {
    const { provider, fetch } = setup({ entries: [], next: null });

    await provider.getEntries('us/pl.x', '100');

    expect(fetch.mock.calls[0]?.[0]).toBe('/api/apple/tracks?sf=us&id=pl.x&offset=100');
  });

  it('has nothing to list', async () => {
    const { provider } = setup();
    await expect(provider.listPlaylists(null)).resolves.toEqual({ items: [], next: null });
    await expect(provider.findPlaylistsByName('x')).resolves.toEqual([]);
  });

  it('throws unsupported on every write and search', async () => {
    const { provider, fetch } = setup();
    const calls = [
      provider.createPlaylist({ name: 'x' }),
      provider.addTracks('us/pl.x', ['1']),
      provider.removeEntries('us/pl.x', []),
      provider.searchBatch([]),
    ];

    for (const call of calls) {
      await expect(call).rejects.toMatchObject({ code: 'unsupported', retryable: false });
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});
