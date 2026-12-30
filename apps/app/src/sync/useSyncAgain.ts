import type { PlaylistLink } from '@playlister/core';
import { useToast } from '@playlister/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { whyCannotRun } from '../transfer/runningTransfer';
import { LinkedPlaylistGoneError, syncAgain } from './syncAgain';

/** Outside React, so that two quick presses, on any screen, cannot start two transfers. */
let starting = false;

/** The "Sync again" action: starts the transfer and opens it, or says why it could not. */
export function useSyncAgain() {
  const router = useRouter();
  const toast = useToast();
  const [busyId, setBusyId] = useState<string>();

  async function again(link: PlaylistLink) {
    if (starting) return;
    starting = true;
    setBusyId(link.id);
    try {
      const blocked = await whyCannotRun(link.target.provider);
      if (blocked) {
        toast.show({ message: blocked, tone: 'danger' });
        return;
      }
      const id = await syncAgain(link);
      router.push(`/job/${id}`);
    } catch (error) {
      console.warn('Could not sync again.', error);
      const message =
        error instanceof LinkedPlaylistGoneError
          ? error.message
          : 'Something went wrong. Try again.';
      toast.show({ message, tone: 'danger' });
    } finally {
      starting = false;
      setBusyId(undefined);
    }
  }

  return { busyId, syncAgain: again };
}
