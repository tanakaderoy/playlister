import { describe, expect, it, vi } from 'vitest';
import itemsPage1 from '../../../test/fixtures/spotify/items-page1.json';
import itemsPage2 from '../../../test/fixtures/spotify/items-page2.json';
import me from '../../../test/fixtures/spotify/me.json';
import playlist from '../../../test/fixtures/spotify/playlist.json';
import playlistsPage1 from '../../../test/fixtures/spotify/playlists-page1.json';
import playlistsPage2 from '../../../test/fixtures/spotify/playlists-page2.json';
import searchEmpty from '../../../test/fixtures/spotify/search-empty.json';
import searchFuzzy from '../../../test/fixtures/spotify/search-fuzzy.json';
import searchIsrc from '../../../test/fixtures/spotify/search-isrc.json';
import { findTargetDuplicates } from '../../dedupe';
import { Throttle } from '../../util/throttle';
import type { ProviderContext, TrackQuery } from '../types';
import { createSpotifyProvider } from './index';
import { parseSpotifyPlaylistUrl } from './map';

type Reply = unknown | (() => Response);
/** First entry whose key is part of the URL wins. */
type Routes = Array<[string, Reply]>;

const READ_ROUTES: Routes = [
  ['/me/playlists?limit=50&offset=0', playlistsPage1],
  ['/me/playlists?limit=50&offset=2', playlistsPage2],
  ['/items?limit=100&offset=0', itemsPage1],
  ['/items?limit=100&offset=5', itemsPage2],
  ['/playlists/', playlist],
  ['/me', me],
];

function setup(routes: Routes = READ_ROUTES, overrides: Partial<ProviderContext> = {}) {
  const requests: Array<{ url: string; headers: Record<string, string> }> = [];
  const clock = { now: 0 };
  const sleep = vi.fn(async (_ms: number) => {});
  const throttle = new Throttle({ ratePerSec: 4, burst: 4, now: () => 0, sleep });
  vi.spyOn(throttle, 'acquire').mockResolvedValue();
  const fetch = (async (url: string, init: RequestInit) => {
    requests.push({ url, headers: init.headers as Record<string, string> });
    const reply = routes.find(([part]) => url.includes(part))?.[1];
    if (reply === undefined) return new Response('{}', { status: 404 });
    return typeof reply === 'function' ? reply() : new Response(JSON.stringify(reply));
  }) as typeof globalThis.fetch;
  const provider = createSpotifyProvider({
    fetch,
    getAccessToken: async () => 'tok',
    apiBaseUrl: '',
    now: () => clock.now,
    sleep,
    throttle,
    ...overrides,
  });
  /** The decoded `q` of every search request. */
  const searches = () =>
    requests.map((r) => new URL(r.url).searchParams.get('q')).filter((q) => q !== null);
  return { provider, requests, clock, sleep, searches };
}

describe('requests', () => {
  it('sends the bearer token', async () => {
    const { provider, requests } = setup();
    await provider.getMe();
    expect(requests[0]?.url).toBe('https://api.spotify.com/v1/me');
    expect(requests[0]?.headers.Authorization).toBe('Bearer tok');
  });

  it('asks for the user once per instance', async () => {
    const { provider, requests } = setup();
    expect(await provider.getMe()).toEqual({ id: 'testuser', displayName: 'Test User' });
    await provider.getMe();
    expect(requests).toHaveLength(1);
  });

  it('needs a token source', async () => {
    const { provider, requests } = setup(READ_ROUTES, { getAccessToken: undefined });
    await expect(provider.getMe()).rejects.toMatchObject({ code: 'auth_invalid' });
    expect(requests).toHaveLength(0);
  });

  it('maps a 403 to forbidden', async () => {
    const body = JSON.stringify({ error: { status: 403, message: 'Not registered' } });
    const { provider } = setup([['/me', () => new Response(body, { status: 403 })]]);
    await expect(provider.getMe()).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('retries a 429 after Retry-After', async () => {
    let calls = 0;
    const reply = () =>
      calls++ === 0
        ? new Response('{}', { status: 429, headers: { 'Retry-After': '2' } })
        : new Response(JSON.stringify(me));
    const { provider, sleep } = setup([['/me', reply]]);
    await expect(provider.getMe()).resolves.toMatchObject({ id: 'testuser' });
    expect(sleep).toHaveBeenCalledWith(2000, undefined);
  });
});

describe('listPlaylists', () => {
  it('maps a page and returns the next offset', async () => {
    const { provider } = setup();
    const page = await provider.listPlaylists(null);
    expect(page.next).toBe('2');
    expect(page.total).toBe(4);
    expect(page.items[0]).toEqual({
      id: 'plRoad1',
      provider: 'spotify',
      name: 'Road Trip!',
      description: undefined,
      trackCount: 3,
      isOwned: true,
      isPublic: false,
      imageUrl: 'https://img.example/road.jpg',
      url: 'https://open.spotify.com/playlist/plRoad1',
      snapshot: 'snap-plRoad1',
    });
    expect(page.items[1]?.isOwned).toBe(false);
  });

  it('ends on the last page, where a collaborative playlist is writable', async () => {
    const { provider } = setup();
    const page = await provider.listPlaylists('2');
    expect(page.next).toBeNull();
    expect(page.items[0]).toMatchObject({ isOwned: true, isPublic: undefined, trackCount: 7 });
    expect(page.items[1]?.isOwned).toBe(false);
  });
});

describe('getPlaylist', () => {
  it('resolves a share URL', async () => {
    const { provider, requests } = setup();
    const url = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=x';
    const result = await provider.getPlaylist({ provider: 'spotify', url });
    expect(requests.at(-1)?.url).toContain('/playlists/37i9dQZF1DXcBWIGoYBM5M?fields=');
    expect(result).toMatchObject({ name: 'Shared Sample', trackCount: 5, isOwned: false });
  });

  it('rejects a bad URL without a request', async () => {
    const { provider, requests } = setup();
    const ref = { provider: 'spotify', url: 'https://open.spotify.com/album/abc' } as const;
    await expect(provider.getPlaylist(ref)).rejects.toMatchObject({ code: 'invalid_input' });
    expect(requests).toHaveLength(0);
  });

  it.each([
    ['https://open.spotify.com/intl-de/playlist/abc123', 'abc123'],
    ['spotify:playlist:abc123', 'abc123'],
    ['https://open.spotify.com/track/abc123', null],
    ['', null],
  ])('parses "%s"', (url, id) => {
    expect(parseSpotifyPlaylistUrl(url)).toBe(id);
  });
});

describe('getEntries', () => {
  async function readAll() {
    const { provider } = setup();
    const first = await provider.getEntries('plRoad1', null);
    const second = await provider.getEntries('plRoad1', first.next);
    return { first, second, entries: [...first.items, ...second.items] };
  }

  it('skips removed tracks and episodes but keeps their positions', async () => {
    const { first, second } = await readAll();
    expect(first.items.map((e) => e.position)).toEqual([0, 2, 4]);
    // The offset counts raw rows, not the entries kept.
    expect(first.next).toBe('5');
    expect(second.items.map((e) => e.position)).toEqual([5, 6]);
    expect(second.next).toBeNull();
  });

  it('maps tracks and gives local files unique ids', async () => {
    const { entries } = await readAll();
    expect(entries[0]?.track).toEqual({
      id: 'trk1',
      provider: 'spotify',
      title: 'First Song',
      artists: ['Artist One', 'Artist Two'],
      album: 'Sample Album',
      durationMs: 200000,
      isrc: 'ZZAAA2600001',
      explicit: false,
      playable: true,
      url: 'https://open.spotify.com/track/trk1',
    });
    expect(entries[1]?.track).toMatchObject({
      id: 'local:2',
      artists: ['Unknown Artist'],
      album: undefined,
      playable: false,
    });
    expect(entries[2]?.track).toMatchObject({ id: 'trk2', playable: false });
    expect(entries[3]?.track.id).toBe('local:5');
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([]);
  });

  it.each([null, 'spotify:local:::Home+Recording:120'])(
    'never treats two copies of a local file with id %s as duplicates',
    async (id) => {
      const local = { is_local: true, item: { ...itemsPage2.items[0]?.item, id } };
      const page = { items: [local, { item: null }, local], next: null };
      const { provider } = setup([['/items', page]]);
      const { items } = await provider.getEntries('p', null);
      expect(items.map((e) => [e.track.id, e.position, e.track.playable])).toEqual([
        ['local:0', 0, false],
        ['local:2', 2, false],
      ]);
      expect(findTargetDuplicates(items, { soft: false })).toEqual([]);
      expect(findTargetDuplicates(items, { soft: true })).toEqual([]);
    },
  );

  it('never leaves an id empty', async () => {
    const page = { items: [{ is_local: false, item: { id: '', name: 'x' } }], next: null };
    const { provider } = setup([['/items', page]]);
    const { items } = await provider.getEntries('p', null);
    expect(items[0]?.track).toMatchObject({ id: 'unavailable:0', playable: false });
  });
});

describe('findPlaylistsByName', () => {
  it('matches owned playlists and caches the list for 5 minutes', async () => {
    const { provider, requests, clock } = setup();
    const found = await provider.findPlaylistsByName('road trip');
    expect(found.map((p) => p.id)).toEqual(['plRoad1']);
    const count = requests.length;

    clock.now = 5 * 60_000 - 1;
    await provider.findPlaylistsByName('party mix');
    expect(requests).toHaveLength(count);

    clock.now = 5 * 60_000;
    await provider.findPlaylistsByName('road trip');
    expect(requests.length).toBeGreaterThan(count);
  });
});

describe('isInLibrary', () => {
  it('answers from the list that the name lookup fetched', async () => {
    const { provider, requests } = setup();
    await provider.findPlaylistsByName('road trip');
    const count = requests.length;

    await expect(provider.isInLibrary('plRoad1')).resolves.toBe(true);
    await expect(provider.isInLibrary('gone')).resolves.toBe(false);
    expect(requests).toHaveLength(count);
  });
});

describe('searchBatch', () => {
  const query: TrackQuery = {
    key: 'src1',
    title: 'Midnight Drive',
    artists: ['Neon Harbor'],
    durationMs: 200000,
  };
  const fieldQuery = 'track:"midnight drive" artist:"Neon Harbor"';

  it('stops at an ISRC hit', async () => {
    const { provider, requests } = setup([['/search', searchIsrc]]);
    const { results, remaining } = await provider.searchBatch([{ ...query, isrc: 'ZZAAA2600002' }]);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toContain('limit=5&q=isrc%3AZZAAA2600002');
    expect(results[0]?.candidates.map((t) => t.id)).toEqual(['hit1']);
    expect(remaining).toEqual([]);
  });

  it('falls back to the field search when the ISRC is unknown', async () => {
    const { provider, searches } = setup([
      ['q=isrc', searchEmpty],
      ['/search', searchFuzzy],
    ]);
    await provider.searchBatch([{ ...query, isrc: 'ZZAAA2699999' }]);
    expect(searches()).toEqual(['isrc:ZZAAA2699999', fieldQuery]);
  });

  it('ranks playable results and makes one request for a good match', async () => {
    const { provider, requests, searches } = setup([['/search', searchFuzzy]]);
    const { results } = await provider.searchBatch([query]);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toContain('limit=10&q=track%3A%22');
    expect(searches()).toEqual([fieldQuery]);
    expect(results[0]?.candidates.map((t) => t.id)).toEqual(['hit1', 'other1']);
  });

  it('retries a weak result with a plain query and merges by id', async () => {
    const weak = { tracks: { items: [searchFuzzy.tracks.items[0]] } };
    const { provider, searches } = setup([
      ['q=track', weak],
      ['/search', searchFuzzy],
    ]);
    const { results } = await provider.searchBatch([query]);
    expect(searches()).toEqual([fieldQuery, 'midnight drive Neon Harbor']);
    expect(results[0]?.candidates.map((t) => t.id)).toEqual(['hit1', 'other1']);
  });

  it('leaves out the searched-for Spotify track itself, and then tries the other queries', async () => {
    const { provider, searches } = setup([
      ['q=isrc', searchIsrc],
      ['/search', searchFuzzy],
    ]);
    const key = searchIsrc.tracks.items[0]!.id;
    const { results } = await provider.searchBatch([{ ...query, key, isrc: 'ZZAAA2600002' }]);
    expect(searches().slice(0, 2)).toEqual(['isrc:ZZAAA2600002', fieldQuery]);
    expect(results[0]?.candidates.map((t) => t.id)).not.toContain(key);
  });

  it.each([[], ['Unknown Artist']])(
    'searches free text without an artist (%j)',
    async (...artists) => {
      const { provider, searches } = setup([['/search', searchEmpty]]);
      await provider.searchBatch([{ ...query, artists }]);
      expect(searches()).toEqual(['midnight drive']);
    },
  );

  it.each([
    ['quotes', 'Say "Hello"', 'The "Quoted" Band', 'say hello', 'The Quoted Band'],
    ['colons', 'Re: Stacks year:1999', 'Re:Code', 're stacks year 1999', 'Re Code'],
    ['ampersands', 'Salt & Pepper', 'Simon & Co', 'salt and pepper', 'Simon & Co'],
    ['non-Latin text', '夜に駆ける', 'ヨアソビ', '夜に駆ける', 'ヨアソビ'],
    ['a title of symbols', '!!!', 'Band', '!!!', 'Band'],
    ['a lone surrogate', 'Broken \ud800', 'Band', 'broken', 'Band'],
  ])('builds a safe query from %s', async (_, title, artist, core, primary) => {
    const { provider, searches } = setup([['/search', searchEmpty]]);
    await provider.searchBatch([{ key: 'k', title, artists: [artist] }]);
    expect(searches()).toEqual([`track:"${core}" artist:"${primary}"`, `${core} ${primary}`]);
  });

  it.each([
    ['words', 'long title '.repeat(60), 'artist '.repeat(40)],
    ['one word outside the BMP', '𠀋'.repeat(400), 'b'.repeat(400)],
  ])('keeps very long %s within 250 characters', async (_, title, artist) => {
    const { provider, searches } = setup([['/search', searchEmpty]]);
    await provider.searchBatch([{ key: 'k', title, artists: [artist] }]);
    await provider.searchBatch([{ key: 'k', title, artists: [] }]);
    const queries = searches();
    expect(queries).toHaveLength(3);
    for (const q of queries) {
      expect(q.length).toBeLessThanOrEqual(250);
      expect(q.length).toBeGreaterThan(200);
      expect(q).not.toMatch(/\p{Surrogate}/u);
    }
    expect(queries[0]).toContain('" artist:"');
  });

  it('sends nothing when there is nothing to search for', async () => {
    const { provider, requests } = setup([['/search', searchEmpty]]);
    const { results } = await provider.searchBatch([{ key: 'k', title: '""', artists: [] }]);
    expect(results).toEqual([{ key: 'k', candidates: [] }]);
    expect(requests).toHaveLength(0);
  });

  it('returns the unprocessed keys on abort', async () => {
    const controller = new AbortController();
    let calls = 0;
    const reply = () => {
      if (++calls === 2) controller.abort();
      return new Response(JSON.stringify(searchFuzzy));
    };
    const { provider } = setup([['/search', reply]]);
    const queries = ['a', 'b', 'c'].map((key) => ({ ...query, key }));
    const { results, remaining } = await provider.searchBatch(queries, controller.signal);
    expect(results.map((r) => r.key)).toEqual(['a', 'b']);
    expect(remaining).toEqual(['c']);
  });
});
