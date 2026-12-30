import { Platform } from 'react-native';

/** Web only: roughly what `localStorage` holds, which is stored as UTF-16. 0 elsewhere. */
export function estimateStorageBytes(): number {
  if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return 0;
  let characters = 0;
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (key !== null) characters += key.length + (localStorage.getItem(key)?.length ?? 0);
  }
  return characters * 2;
}
