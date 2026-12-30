import type { PlaylistLink } from '@playlister/core';
import { useToast } from '@playlister/ui';
import { usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import { showError } from '../components/errors/showError';
import { unfinishedJob } from '../components/history/runs';
import { serviceName } from '../components/job/phaseLabels';
import { useJobs } from '../state/jobs';
import { jobsRepo } from '../storage';
import { whyCannotRun } from '../transfer/runningTransfer';
import { LinkedPlaylistGoneError, syncAgain } from './syncAgain';

/** Outside React, so that two quick presses, on any screen, cannot start two transfers. */
let starting = false;

/**
 * The "Sync again" action: opens the link's unfinished transfer if it has one. Otherwise starts a
 * transfer and opens it, or says why it could not.
 */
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
      // Opened, never started here: a second transfer beside it could add every track twice.
      // Read from storage, which also has the jobs of other tabs.
      const unfinished = unfinishedJob(link, await jobsRepo.list(), useJobs.getState().running);
      if (unfinished) {
        router.push(`/job/${unfinished.id}`);
        return;
      }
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
