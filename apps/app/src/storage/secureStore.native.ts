import type { KeyValueStore } from '@playlister/core';
import * as SecureStore from 'expo-secure-store';

/** SecureStore keys only allow `[A-Za-z0-9._-]` (D23: `auth:spotify` becomes `auth.spotify`). */
const nativeKey = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '.');

export const secureStore: KeyValueStore = {
  get: (key) => SecureStore.getItemAsync(nativeKey(key)),
  set: (key, value) => SecureStore.setItemAsync(nativeKey(key), value),
  remove: (key) => SecureStore.deleteItemAsync(nativeKey(key)),
};
