import { normalizeArtists, parseTitle } from './match/normalize';
import type { PlaylistEntry, Track } from './model';

export function identityKey(t: Track): string {
  return t.isrc ? `isrc:${t.isrc}` : `id:${t.provider}:${t.id}`;
}

export function softKey(t: Track): string {
  const { core } = parseTitle(t.title, t.artists, t.provider);
  const artist = normalizeArtists(t.artists, t.provider)[0] ?? '';
  return `${core}|${artist}|${Math.round((t.durationMs ?? 0) / 3000)}`;
}

export function dedupeSource(tracks: Track[]): {
  unique: Track[];
  unplayable: Track[];
  dropped: number;
} {
  const unique = new Map<string, Track>();
  const unplayable: Track[] = [];
  let dropped = 0;
  for (const track of tracks) {
    if (!track.playable) {
      unplayable.push(track);
      continue;
    }
    const key = identityKey(track);
    if (unique.has(key)) dropped += 1;
    else unique.set(key, track);
  }
  return { unique: [...unique.values()], unplayable, dropped };
}

/** Returns the entries to delete: every occurrence after the first of its group. */
export function findTargetDuplicates(
  entries: PlaylistEntry[],
  opts: { soft: boolean },
): PlaylistEntry[] {
  const keys: Array<(t: Track) => string | undefined> = [(t) => t.id];
  if (opts.soft) keys.push((t) => t.isrc, softKey);

  const extras: PlaylistEntry[] = [];
  let survivors = [...entries].sort((a, b) => a.position - b.position);
  // Each pass only compares what the previous one kept.
  for (const keyOf of keys) {
    const seen = new Set<string>();
    survivors = survivors.filter((entry) => {
      const key = keyOf(entry.track);
      if (!key) return true;
      if (seen.has(key)) {
        extras.push(entry);
        return false;
      }
      seen.add(key);
      return true;
    });
  }
  return extras.sort((a, b) => a.position - b.position);
}
