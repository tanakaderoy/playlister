import type { MatchCache } from './match/types';
import type { ProviderId } from './model';

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Match cache per (source, target) provider pair. Implemented in core storage repos (chunked, see roadmap D9). */
export interface MatchCacheStore {
  load(source: ProviderId, target: ProviderId): Promise<MatchCache>;
  save(source: ProviderId, target: ProviderId, cache: MatchCache): Promise<void>;
  clearAll(): Promise<void>;
}
