import type { ProviderId } from '@playlister/core';

/** A rough duration of a whole transfer, for the confirm screen. */
export function estimateSeconds(
  trackCount: number,
  source: ProviderId,
  target: ProviderId,
): number {
  // Nothing to search for, and tracks are read and added by the hundred.
  if (source === target) return Math.ceil(trackCount / 50) + 10;
  if (target === 'spotify') return Math.ceil(trackCount * 0.3) + 10;
  // YouTube Music through InnerTube: searches and adds go in batches.
  return Math.ceil(trackCount / 10) * 2 + 20;
}
