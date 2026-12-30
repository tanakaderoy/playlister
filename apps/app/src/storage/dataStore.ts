import type { KeyValueStore } from '@playlister/core';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const dataStore: KeyValueStore = {
  get: (key) => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
  remove: (key) => AsyncStorage.removeItem(key),
};

/** Every key, also ones that nothing lists any more. On web this is all of `localStorage`. */
export const eraseDataStore = () => AsyncStorage.clear();
