import type { Playlist, PlaylistLink, ProviderId } from '@playlister/core';
import { useEffect, useState } from 'react';
import { usesLink } from '../components/history/runs';
import { useJobs } from '../state/jobs';
import { historyRepo, linksRepo } from '../storage';

/** The playlists that a link shows we added tracks to. */
async function filledPlaylists(): Promise<Set<string>> {
  const [links, history] = await Promise.all([linksRepo.list(), historyRepo.list()]);
  const jobs = Object.values(useJobs.getState().jobs);
  const added = (link: PlaylistLink) =>
    history.some(
      ({ target, stats }) =>
        target.provider === link.target.provider &&
        target.playlistId === link.target.playlistId &&
        stats.added > 0,
    ) || jobs.some((job) => job.stats.added > 0 && usesLink(job, link));
  return new Set(
    links.filter(added).map(({ target }) => `${target.provider}:${target.playlistId}`),
  );
}

/**
 * The track count to show for a playlist from the service's list, which lags behind a copy. A 0 that
 * we know to be wrong is left out; no other number is put in its place.
 */
export function useListedCount(provider: ProviderId) {
  const [filled, setFilled] = useState<Set<string>>();

  useEffect(() => {
    filledPlaylists().then(setFilled, (error: unknown) =>
      console.warn('Could not read the earlier transfers.', error),
    );
  }, []);

  return ({ id, trackCount }: Playlist): number | undefined =>
    trackCount === 0 && filled?.has(`${provider}:${id}`) ? undefined : trackCount;
}
