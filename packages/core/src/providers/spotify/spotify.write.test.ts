import { describe, expect, it, vi } from 'vitest';
import create from '../../../test/fixtures/spotify/create.json';
import me from '../../../test/fixtures/spotify/me.json';
import snapshot from '../../../test/fixtures/spotify/snapshot.json';
import { Throttle } from '../../util/throttle';
import type { RemoveTarget } from '../types';
import { createSpotifyProvider, SPOTIFY_CAPABILITIES } from './index';

interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: Record<string, unknown>;
}

/** Answers a write with a Response or by throwing. Returning nothing means success. */
type Fail = (request: Sent, nth: number) => Response | undefined;

function setup(fail: Fail = () => undefined) {
  const requests: Sent[] = [];
  const sleep = vi.fn(async (_ms: number) => {});
  const throttle = new Throttle({ ratePerSec: 4, burst: 4, now: () => 0, sleep });
  vi.spyOn(throttle, 'acquire').mockResolvedValue();
  let writeCount = 0;
  const fetch = (async (url: string, init: RequestInit) => {
    const request: Sent = {
      method: init.method ?? 'GET',
      url,
      headers: init.headers as Record<string, string>,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    requests.push(request);
    if (request.method === 'GET') {
      const data = url.includes('/me/playlists') ? { items: [], next: null } : me;
      return new Response(JSON.stringify(data));
    }
    const failure = fail(request, writeCount++);
    if (failure) return failure;
    const data = url.endsWith('/me/playlists') ? create : snapshot;
    return new Response(JSON.stringify(data), { status: request.method === 'POST' ? 201 : 200 });
  }) as typeof globalThis.fetch;
  const provider = createSpotifyProvider({
    fetch,
    getAccessToken: async () => 'tok',
    apiBaseUrl: '',
    now: () => 0,
    sleep,
    throttle,
  });
  const writes = () => requests.filter((r) => r.method !== 'GET');
  return { provider, requests, writes, sleep };
}

const ids = (count: number, from = 0) => Array.from({ length: count }, (_, i) => `t${from + i}`);
const targets = (trackIds: string[]): RemoveTarget[] =>
  trackIds.map((trackId, position) => ({ trackId, position }));
const uri = (id: string) => `spotify:track:${id}`;
const status = (code: number, headers?: Record<string, string>) =>
  new Response('{}', { status: code, headers });

/** Failures after which the write may or may not have been applied. */
const AMBIGUOUS: Array<[string, Fail, string]> = [
  ['a 500', () => status(500), 'upstream_error'],
  ['a 409', () => status(409), 'upstream_error'],
  [
    'a lost connection',
    () => {
      throw new TypeError('fetch failed');
    },
    'network',
  ],
  [
    'a timeout',
    () => {
      throw new DOMException('timeout', 'TimeoutError');
    },
    'timeout',
  ],
];

const BAD_IDS = ['local:3', 'unavailable:0', 'spotify:local:::Home:120', ''];

it('declares the Spotify capabilities', () => {
  expect(SPOTIFY_CAPABILITIES).toEqual({
    canRead: true,
    canWrite: true,
    canRemove: true,
    canSearch: true,
    maxAddBatch: 100,
    maxRemoveBatch: 100,
    maxSearchBatch: 1,
    isrcSearch: true,
  });
});

describe('createPlaylist', () => {
  it('creates a private playlist with the default description', async () => {
    const { provider, writes } = setup();
    const playlist = await provider.createPlaylist({ name: 'Fresh Mix' });
    expect(writes()).toEqual([
      {
        method: 'POST',
        url: 'https://api.spotify.com/v1/me/playlists',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: { name: 'Fresh Mix', public: false, description: 'Synced by Playlister' },
      },
    ]);
    expect(playlist).toMatchObject({
      id: 'plNew1',
      isOwned: true,
      isPublic: false,
      trackCount: 0,
      snapshot: 'snap-plNew1',
    });
  });

  it('passes the description and visibility on', async () => {
    const { provider, writes } = setup();
    await provider.createPlaylist({ name: 'x', description: 'Mine', isPublic: true });
    expect(writes()[0]?.body).toEqual({ name: 'x', public: true, description: 'Mine' });
  });

  it('adds the initial tracks in order after creating', async () => {
    const { provider, writes } = setup();
    await provider.createPlaylist({ name: 'x', initialTrackIds: ['b', 'a'] });
    expect(writes().map((r) => r.url.replace('https://api.spotify.com/v1', ''))).toEqual([
      '/me/playlists',
      '/playlists/plNew1/items',
    ]);
    expect(writes()[1]?.body).toEqual({ uris: [uri('b'), uri('a')] });
  });

  it('adds nothing for an empty list', async () => {
    const { provider, writes } = setup();
    await provider.createPlaylist({ name: 'x', initialTrackIds: [] });
    expect(writes()).toHaveLength(1);
  });

  it.each([
    ['101 tracks', ids(101)],
    ...BAD_IDS.map((id) => [`id "${id}"`, ['ok', id]] as [string, string[]]),
  ])('creates nothing given %s', async (_, initialTrackIds) => {
    const { provider, requests } = setup();
    const result = provider.createPlaylist({ name: 'x', initialTrackIds });
    await expect(result).rejects.toMatchObject({ code: 'invalid_input' });
    expect(requests).toHaveLength(0);
  });

  it('says that no track was added when the add fails', async () => {
    const { provider, writes } = setup((_, nth) => (nth === 1 ? status(502) : undefined));
    const result = provider.createPlaylist({ name: 'x', initialTrackIds: ids(3) });
    await expect(result).rejects.toMatchObject({
      code: 'upstream_error',
      status: 502,
      retryable: false,
      message: expect.stringContaining('0 of 3 tracks are confirmed added'),
    });
    expect(writes()).toHaveLength(2);
  });

  it('makes the next search by name fetch the list again', async () => {
    const { provider, requests } = setup();
    const lists = () => requests.filter((r) => r.url.includes('/me/playlists?')).length;
    await provider.findPlaylistsByName('fresh mix');
    await provider.findPlaylistsByName('fresh mix');
    expect(lists()).toBe(1);
    await provider.createPlaylist({ name: 'Fresh Mix' });
    await provider.findPlaylistsByName('fresh mix');
    expect(lists()).toBe(2);
  });

  it.each(AMBIGUOUS)('is not resent after %s, and drops the cache', async (_, fail, code) => {
    const { provider, requests, writes } = setup(fail);
    await provider.findPlaylistsByName('x');
    await expect(provider.createPlaylist({ name: 'x' })).rejects.toMatchObject({ code });
    expect(writes()).toHaveLength(1);
    await provider.findPlaylistsByName('x');
    expect(requests.filter((r) => r.url.includes('/me/playlists?'))).toHaveLength(2);
  });
});

describe('addTracks', () => {
  it('appends without a position', async () => {
    const { provider, writes } = setup();
    expect(await provider.addTracks('p/1', ['a', 'b'])).toEqual({ snapshot: 'snap-after-write' });
    expect(writes()[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.spotify.com/v1/playlists/p%2F1/items',
    });
    expect(writes()[0]?.body).toStrictEqual({ uris: [uri('a'), uri('b')] });
  });

  it.each([0, 3])('inserts at position %i', async (position) => {
    const { provider, writes } = setup();
    await provider.addTracks('p', ['a'], { position });
    expect(writes()[0]?.body).toStrictEqual({ uris: [uri('a')], position });
  });

  it.each([
    ['no tracks', []],
    ['101 tracks', ids(101)],
    ...BAD_IDS.map((id) => [`id "${id}"`, ['ok', id]] as [string, string[]]),
  ])('sends nothing given %s', async (_, trackIds) => {
    const { provider, requests } = setup();
    await expect(provider.addTracks('p', trackIds)).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(requests).toHaveLength(0);
  });

  it('keeps the order across batches and stops at the failed one', async () => {
    const { provider, writes } = setup((_, nth) => (nth === 2 ? status(500) : undefined));
    const all = ids(250);
    let added = 0;
    const run = async () => {
      for (let i = 0; i < all.length; i += 100) {
        const batch = all.slice(i, i + 100);
        await provider.addTracks('p', batch);
        added += batch.length;
      }
    };
    await expect(run()).rejects.toMatchObject({ code: 'upstream_error' });
    expect(added).toBe(200);
    expect(writes().flatMap((r) => r.body?.uris)).toEqual(all.map(uri));
  });

  it.each(AMBIGUOUS)('is not resent after %s', async (_, fail, code) => {
    const { provider, writes } = setup(fail);
    await expect(provider.addTracks('p', ['a'])).rejects.toMatchObject({ code });
    expect(writes()).toHaveLength(1);
  });

  it('is resent after a 429', async () => {
    const { provider, writes, sleep } = setup((_, nth) =>
      nth === 0 ? status(429, { 'Retry-After': '2' }) : undefined,
    );
    await provider.addTracks('p', ['a']);
    expect(writes()).toHaveLength(2);
    expect(sleep).toHaveBeenCalledWith(2000, undefined);
  });
});

describe('removeEntries', () => {
  it('sends each uri once under `items`', async () => {
    const { provider, writes } = setup();
    const result = await provider.removeEntries('p', targets(['a', 'b', 'a']));
    expect(result).toEqual({ snapshot: 'snap-after-write' });
    expect(writes()[0]).toMatchObject({
      method: 'DELETE',
      url: 'https://api.spotify.com/v1/playlists/p/items',
    });
    expect(writes()[0]?.body).toStrictEqual({ items: [{ uri: uri('a') }, { uri: uri('b') }] });
  });

  it('counts unique uris against the limit', async () => {
    const { provider, writes } = setup();
    await provider.removeEntries('p', targets([...ids(100), ...ids(100)]));
    expect(writes()[0]?.body?.items).toHaveLength(100);
  });

  it.each([
    ['no entries', []],
    ['101 tracks', ids(101)],
    ...BAD_IDS.map((id) => [`id "${id}"`, ['ok', id]] as [string, string[]]),
  ])('sends nothing given %s', async (_, trackIds) => {
    const { provider, requests } = setup();
    const result = provider.removeEntries('p', targets(trackIds));
    await expect(result).rejects.toMatchObject({ code: 'invalid_input' });
    expect(requests).toHaveLength(0);
  });

  it.each(AMBIGUOUS)('is not resent after %s', async (_, fail, code) => {
    const { provider, writes } = setup(fail);
    await expect(provider.removeEntries('p', targets(['a']))).rejects.toMatchObject({ code });
    expect(writes()).toHaveLength(1);
  });

  it('is resent after a 429', async () => {
    const { provider, writes } = setup((_, nth) => (nth === 0 ? status(429) : undefined));
    await provider.removeEntries('p', targets(['a']));
    expect(writes()).toHaveLength(2);
  });
});
