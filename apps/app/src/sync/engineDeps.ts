import type { EngineDeps } from '@playlister/core';
import { dataStore, matchCacheStore } from '../storage';
import { getProvider } from './providers';

/** Engine events reach the runner's listeners: `createRunner` adds itself as `onEvent`. */
export function createEngineDeps(): EngineDeps {
  return {
    getProvider,
    store: dataStore,
    matchCache: matchCacheStore,
    now: Date.now,
    // Until the Data API fallback is wired (#55).
    canSwitchToDataApi: async () => false,
  };
}
