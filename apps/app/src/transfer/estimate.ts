import type { ProviderId } from '@playlister/core';

/** A rough duration of a whole transfer, for the confirm screen. */
export function estimateSeconds(trackCount: number, target: ProviderId): number {
  if (target === 'spotify') return Math.ceil(trackCount * 0.3) + 10;
  // YouTube Music through InnerTube: searches and adds go in batches.
  return Math.ceil(trackCount / 10) * 2 + 20;
}
