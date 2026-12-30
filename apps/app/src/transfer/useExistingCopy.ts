import {
  findExistingTarget,
  type Playlist,
  type PlaylistLink,
  type ProviderId,
} from '@playlister/core';
import { useCallback, useEffect, useState } from 'react';
import { linksRepo } from '../storage';
import { getProvider } from '../sync/providers';
import { signedInCall } from './usePlaylists';

export type ExistingCopy =
  | { status: 'loading' | 'error' }
  | {
      status: 'ready';
      /** The playlist to offer for an update: the linked one, else one with the same name. */
      existing?: Playlist;
      /** The owned playlists with the source's name. */
      byName: Playlist[];
    };

async function lookUp(
  source: { provider: ProviderId; playlistId: string; name: string },
  targetProvider: ProviderId,
  signal: AbortSignal,
): Promise<ExistingCopy> {
  const links: PlaylistLink[] = await linksRepo.list();
  const target = getProvider(targetProvider);
  const { linked, byName } = await signedInCall(target, () =>
    findExistingTarget({ links, source, target, signal }),
  );
  // A link can point at a playlist that the signed-in account cannot edit.
  const owned = byName.filter((playlist) => playlist.isOwned);
  const existing = linked?.playlist.isOwned ? linked.playlist : owned[0];
  return { status: 'ready', existing, byName: owned };
}

/** Looks for a copy of the source on the target service. Waits until `enabled`. */
export function useExistingCopy(
  source: { provider: ProviderId; playlistId: string; name: string },
  target: ProviderId,
  enabled: boolean,
): ExistingCopy & { retry(): void } {
  const { provider, playlistId, name } = source;
  const [result, setResult] = useState<ExistingCopy>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` asks again.
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    setResult({ status: 'loading' });
    lookUp({ provider, playlistId, name }, target, abort.signal).then(
      (found) => {
        if (!abort.signal.aborted) setResult(found);
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        console.warn('Could not look for an existing copy.', error);
        setResult({ status: 'error' });
      },
    );
    return () => abort.abort();
  }, [provider, playlistId, name, target, enabled, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return { ...result, retry };
}
