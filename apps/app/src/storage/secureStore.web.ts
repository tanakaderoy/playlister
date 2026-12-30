import type { KeyValueStore } from '@playlister/core';

const PREFIX = 'playlister.secure.';

/** `localStorage` is not encrypted; see docs/architecture.md, "Client storage". */
export const secureStore: KeyValueStore = {
  // `window` is undefined during static export.
  async get(key) {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(PREFIX + key);
  },
  async set(key, value) {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(PREFIX + key, value);
  },
  async remove(key) {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(PREFIX + key);
  },
};
