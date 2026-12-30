import type { PlaylistLink } from '@playlister/core';
import { SERVICE_META } from '@playlister/ui';
import { toServiceId } from '../lib/services';
import { useSettings } from '../state/settings';
import { signedInCall } from '../transfer/usePlaylists';
import { createAndStartJob } from './createAndStartJob';
import { getProvider } from './providers';

/** The linked playlist cannot be synced to. The message is for the user. */
export class LinkedPlaylistGoneError extends Error {}

/**
 * Runs a linked pair again, into the same playlist and never another one. Returns the new job's id.
 * Throws `LinkedPlaylistGoneError` when the user no longer has the playlist: Spotify still finds one
 * that was removed from the library.
 */
export async function syncAgain(link: PlaylistLink): Promise<string> {
  const { source, target, name, targetName, sourceUrl } = link;
  const { settings } = useSettings.getState();
  const provider = getProvider(target.provider);
  if (!(await signedInCall(provider, () => provider.isInLibrary(target.playlistId)))) {
    const service = SERVICE_META[toServiceId(target.provider)].name;
    throw new LinkedPlaylistGoneError(
      `"${targetName ?? name}" is no longer in your ${service} library. Start a new transfer instead.`,
    );
  }
  // Throws when the sign-in was removed during the check, so that "Clear all data" stays cleared.
  getProvider(target.provider);
  return createAndStartJob({
    source: { provider: source.provider, playlistId: source.playlistId, name },
    target: {
      provider: target.provider,
      playlistId: target.playlistId,
      name: targetName ?? name,
      create: false,
      // Chosen by the user, so the engine never replaces it (D17).
      resolvedBy: 'user',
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
