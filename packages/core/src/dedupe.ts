import { normalizeArtists, parseStrictTitle } from './match/normalize';
import type { PlaylistEntry, Track } from './model';

export function identityKey(t: Track): string {
  return t.isrc ? `isrc:${t.isrc}` : `id:${t.provider}:${t.id}`;
}

export function softKey(t: Track): string {
  const { core, featured } = parseStrictTitle(t.title, t.artists, t.provider);
  const artist = normalizeArtists(t.artists, t.provider)[0] ?? '';
  // Near-equal durations on either side of a bucket edge are missed, which is the safe direction.
  const bucket = Math.round((t.durationMs ?? 0) / 3000);
  return `${core}|${artist}|${[...featured].sort().join(',')}|${bucket}`;
}

/** Two releases of one recording can differ this much in length. */
const RELEASE_LENGTH_MS = 3000;

/** Title and everyone credited, wherever a service puts the featured artists. */
function creditsKey(t: Track): string {
  const { core, featured } = parseStrictTitle(t.title, t.artists, t.provider);
  const credits = new Set([
    ...normalizeArtists(t.artists, t.provider),
    ...normalizeArtists(featured, t.provider),
  ]);
  return `${core}|${[...credits].sort().join(',')}`;
}

/**
 * Tells whether one of `tracks` is the same recording as a given track, on any release: the same
 * ISRC, or the same title, credits and length. Unplayable tracks are ignored, so that a playable
 * release can still be added next to one.
 */
export function recordingLookup(tracks: Track[]): (track: Track) => boolean {
  const isrcs = new Set<string>();
  const lengths = new Map<string, number[]>();
  for (const track of tracks) {
    if (!track.playable) continue;
    if (track.isrc) isrcs.add(track.isrc);
    if (!track.title || !track.durationMs) continue;
    const key = creditsKey(track);
    lengths.set(key, [...(lengths.get(key) ?? []), track.durationMs]);
  }
  return (track) => {
    if (track.isrc && isrcs.has(track.isrc)) return true;
    const { title, durationMs } = track;
    // A cached match has neither.
    if (!title || !durationMs) return false;
    const known = lengths.get(creditsKey(track));
    return known?.some((ms) => Math.abs(ms - durationMs) <= RELEASE_LENGTH_MS) ?? false;
  };
}

/** A file of the user's own in a Spotify playlist; it has no catalog id. */
export function isLocalFile(t: Track): boolean {
  return t.provider === 'spotify' && t.id.startsWith('local:');
}

/** Spotify gives local files and removed items no id, so theirs is made from the position. */
export function hasPositionalId(t: Track): boolean {
  return isLocalFile(t) || (t.provider === 'spotify' && t.id.startsWith('unavailable:'));
}

/** An unplayable track is only looked for if there is something reliable to look for it by. */
function canBeMatched(t: Track): boolean {
  return (
    t.playable || !!t.isrc || (t.title.trim() !== '' && (t.artists[0] ?? '') !== 'Unknown Artist')
  );
}

/**
 * `unique` holds the tracks to match, including unplayable ones that may exist on another release.
 * `unplayable` holds those there is nothing to search for.
 */
export function dedupeSource(tracks: Track[]): {
  unique: Track[];
  unplayable: Track[];
  dropped: number;
} {
  const unique = new Map<string, Track>();
  const unplayable: Track[] = [];
  let dropped = 0;
  for (const track of tracks) {
    if (!canBeMatched(track)) {
      unplayable.push(track);
      continue;
    }
    const key = identityKey(track);
    const kept = unique.get(key);
    if (kept) {
      dropped += 1;
      if (kept.playable || !track.playable) continue;
      // The playable one is kept, at its own place in the order.
      unique.delete(key);
    }
    unique.set(key, track);
  }
  return { unique: [...unique.values()], unplayable, dropped };
}

/** Returns the entries to delete: every occurrence after the first of its group. */
export function findTargetDuplicates(
  entries: PlaylistEntry[],
  opts: { soft: boolean },
): PlaylistEntry[] {
  const keys: Array<(t: Track) => string | undefined> = [(t) => t.id];
  if (opts.soft) {
    // Unplayable entries are left alone, so one is never kept in place of a playable track.
    keys.push(
      (t) => (t.playable ? t.isrc : undefined),
      (t) => (t.playable && t.durationMs ? softKey(t) : undefined),
    );
  }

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
