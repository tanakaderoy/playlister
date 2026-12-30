import type { PlaylistLink } from '@playlister/core';
import { useToast } from '@playlister/ui';
import { usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import { showError } from '../components/errors/showError';
import { serviceName } from '../components/job/phaseLabels';
import { whyCannotRun } from '../transfer/runningTransfer';
import { LinkedPlaylistGoneError, syncAgain } from './syncAgain';

/** Outside React, so that two quick presses, on any screen, cannot start two transfers. */
let starting = false;

/** The "Sync again" action: starts the transfer and opens it, or says why it could not. */
export function useSyncAgain() {
  const router = useRouter();
  const pathname = usePathname();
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
      if (error instanceof LinkedPlaylistGoneError) {
        toast.show({ message: error.message, tone: 'danger' });
      } else {
        const service = serviceName(link.target.provider);
        showError(error, toast, {
          signIn: (expired) => `${expired ? 'Reconnect' : 'Connect'} ${service} to sync again.`,
          returnTo: pathname,
        });
      }
    } finally {
      starting = false;
      setBusyId(undefined);
    }
  }

  return { busyId, syncAgain: again };
}
