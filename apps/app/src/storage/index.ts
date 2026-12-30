import {
  createHistoryRepo,
  createJobsRepo,
  createLinksRepo,
  createMatchCacheStore,
  createSettingsRepo,
} from '@playlister/core';
import { dataStore } from './dataStore';

export { dataStore, eraseDataStore } from './dataStore';
export { secureStore } from './secureStore';

export const settingsRepo = createSettingsRepo(dataStore);
export const linksRepo = createLinksRepo(dataStore);
export const historyRepo = createHistoryRepo(dataStore);
export const jobsRepo = createJobsRepo(dataStore);
export const matchCacheStore = createMatchCacheStore(dataStore);
