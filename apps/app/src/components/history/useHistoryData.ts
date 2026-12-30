import type { HistoryEntry, PlaylistLink, SyncJob } from '@playlister/core';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { useJobs } from '../../state/jobs';
import { historyRepo, linksRepo } from '../../storage';

export interface HistoryData {
  links: PlaylistLink[];
  history: HistoryEntry[];
}

const phasesOf = (jobs: Record<string, SyncJob>) =>
  Object.values(jobs)
    .map((job) => `${job.id}:${job.phase}`)
    .join();

async function read(): Promise<HistoryData> {
  const [links, history] = await Promise.all([linksRepo.list(), historyRepo.list()]);
  return { links, history };
}

/** The stored links and finished runs. Undefined until they and the jobs are read. */
export function useHistoryData(): (HistoryData & { reload(): void }) | undefined {
  const focused = useIsFocused();
  const jobsLoaded = useJobs((state) => state.loaded);
  const [data, setData] = useState<HistoryData>();
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` reads again.
  useEffect(() => {
    if (!focused) return;
    const load = () => {
      read().then(setData, (error: unknown) => {
        console.warn('Could not load the history.', error);
        setData({ links: [], history: [] });
      });
    };
    load();
    // A transfer that moves on while this screen is open changes its link and the runs.
    return useJobs.subscribe((state, before) => {
      if (phasesOf(state.jobs) !== phasesOf(before.jobs)) load();
    });
  }, [focused, attempt]);

  if (!jobsLoaded || !data) return undefined;
  return { ...data, reload: () => setAttempt((count) => count + 1) };
}
