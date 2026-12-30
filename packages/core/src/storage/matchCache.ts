import type { MatchCache } from '../match/types';
import type { ProviderId } from '../model';
import type { KeyValueStore, MatchCacheStore } from '../storage';
import { isRecord, readJson } from './repos';

/** A Record so that adding a ProviderId without listing it here fails typecheck. */
const PROVIDERS = Object.keys({
  spotify: true,
  'youtube-music': true,
  'apple-music': true,
} satisfies Record<ProviderId, true>) as ProviderId[];

const metaKey = (source: ProviderId, target: ProviderId) => `match:${source}:${target}`;

/** Match cache split over `match:<src>:<tgt>:<i>` keys, with the chunk count in `match:<src>:<tgt>`. */
export function createMatchCacheStore(store: KeyValueStore, chunkSize = 500): MatchCacheStore {
  async function chunkCount(key: string): Promise<number> {
    const meta = await readJson(store, key);
    const chunks = isRecord(meta) ? meta.chunks : 0;
    return typeof chunks === 'number' && Number.isSafeInteger(chunks) && chunks > 0 ? chunks : 0;
  }

  async function removeChunks(key: string, from: number, to: number): Promise<void> {
    for (let i = from; i < to; i++) await store.remove(`${key}:${i}`);
  }

  return {
    async load(source, target) {
      const key = metaKey(source, target);
      const count = await chunkCount(key);
      const cache: MatchCache = {};
      for (let i = 0; i < count; i++) {
        const chunk = await readJson(store, `${key}:${i}`);
        if (isRecord(chunk)) Object.assign(cache, chunk);
      }
      return cache;
    },
    async save(source, target, cache) {
      const key = metaKey(source, target);
      const previous = await chunkCount(key);
      const entries = Object.entries(cache).sort(([a], [b]) => (a < b ? -1 : 1));
      const count = Math.ceil(entries.length / chunkSize);
      for (let i = 0; i < count; i++) {
        const chunk = Object.fromEntries(entries.slice(i * chunkSize, (i + 1) * chunkSize));
        await store.set(`${key}:${i}`, JSON.stringify(chunk));
      }
      await store.set(key, JSON.stringify({ chunks: count }));
      await removeChunks(key, count, previous);
    },
    async clearAll() {
      for (const source of PROVIDERS) {
        for (const target of PROVIDERS) {
          if (source === target) continue;
          const key = metaKey(source, target);
          await removeChunks(key, 0, await chunkCount(key));
          await store.remove(key);
        }
      }
    },
  };
}
