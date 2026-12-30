import type { PlaylistLink } from '@playlister/core';
import { useSettings } from '../state/settings';
import { createAndStartJob } from './createAndStartJob';

/** Runs a linked pair again, into the same playlist. Returns the new job's id. */
export async function syncAgain(link: PlaylistLink): Promise<string> {
  const { source, target, name, targetName, sourceUrl } = link;
  const { settings } = useSettings.getState();
  return createAndStartJob({
    source: { provider: source.provider, playlistId: source.playlistId, name },
    target: {
      provider: target.provider,
      playlistId: target.playlistId,
      name: targetName ?? name,
      create: false,
      resolvedBy: 'link',
    },
    options: link.options ?? {
      reviewBeforeApply: settings.reviewUncertain,
      aggressiveDedupe: settings.aggressiveDedupe,
      removeDuplicates: false,
    },
    sourceUrl,
    linkId: link.id,
  });
}
