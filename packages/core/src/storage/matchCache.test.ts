import { describe, expect, it } from 'vitest';
import type { MatchCache } from '../match/types';
import { createMatchCacheStore } from './matchCache';
import { MemoryStore } from './memory';

function cacheOf(size: number): MatchCache {
  return Object.fromEntries(
    Array.from({ length: size }, (_, i) => [`s${i}`, { t: `t${i}`, s: 1, m: 'isrc', at: i }]),
  );
}

describe('match cache store', () => {
  it('loads an empty cache when there is no meta or it is invalid', async () => {
    const store = new MemoryStore();
    const cache = createMatchCacheStore(store);
    expect(await cache.load('spotify', 'youtube-music')).toEqual({});
    await store.set('match:spotify:youtube-music', '{oops');
    expect(await cache.load('spotify', 'youtube-music')).toEqual({});
  });

  it('skips a corrupted chunk', async () => {
    const store = new MemoryStore();
    const cache = createMatchCacheStore(store, 2);
    await cache.save('spotify', 'youtube-music', cacheOf(4));
    await store.set('match:spotify:youtube-music:0', '{oops');
    expect(Object.keys(await cache.load('spotify', 'youtube-music'))).toEqual(['s2', 's3']);
  });

  it('chunks, round-trips and removes stale chunks', async () => {
    const store = new MemoryStore();
    const cache = createMatchCacheStore(store);
    const large = cacheOf(1234);
    await cache.save('spotify', 'youtube-music', large);
    expect(store.keys().sort()).toEqual([
      'match:spotify:youtube-music',
      'match:spotify:youtube-music:0',
      'match:spotify:youtube-music:1',
      'match:spotify:youtube-music:2',
    ]);
    expect(await store.get('match:spotify:youtube-music')).toBe('{"chunks":3}');
    expect(await cache.load('spotify', 'youtube-music')).toEqual(large);

    await cache.save('spotify', 'youtube-music', cacheOf(10));
    expect(store.keys().sort()).toEqual([
      'match:spotify:youtube-music',
      'match:spotify:youtube-music:0',
    ]);
    expect(await cache.load('spotify', 'youtube-music')).toEqual(cacheOf(10));
  });

  it('clears every provider pair', async () => {
    const store = new MemoryStore();
    const cache = createMatchCacheStore(store, 2);
    await cache.save('spotify', 'youtube-music', cacheOf(5));
    await cache.save('youtube-music', 'spotify', cacheOf(1));
    await cache.save('apple-music', 'spotify', cacheOf(3));
    await cache.save('spotify', 'spotify', cacheOf(3)); // same-service copies (D22)
    await cache.clearAll();
    expect(store.keys()).toEqual([]);
  });
});
