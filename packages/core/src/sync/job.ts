import { ProviderError } from '../errors';
import type { Playlist, ProviderId } from '../model';
import type { MusicProvider } from '../providers/types';
import { newId } from '../util/ids';
import type { PlaylistLink, SyncJob, SyncOptions, SyncPhase, SyncTarget } from './types';

export interface CreateJobInput {
  id?: string;
  now: number;
  source: SyncJob['source'];
  target: SyncTarget;
  options: SyncOptions;
  ytBackend?: 'innertube' | 'data-api';
  linkId?: string;
  sourceUrl?: string;
}

export function createJob(input: CreateJobInput): SyncJob {
  const { id, now, source, target, options, ytBackend, linkId, sourceUrl } = input;
  return {
    v: 1,
    id: id ?? newId(now),
    createdAt: now,
    updatedAt: now,
    phase: 'resolving_target',
    source: { ...source },
    target: { ...target },
    options: { ...options },
    ytBackend,
    linkId,
    sourceUrl,
    sourceCursor: null,
    sourceTracks: [],
    targetCursor: null,
    targetEntries: [],
    matchQueue: [],
    matches: {},
    removeCursor: 0,
    reinsertCursor: 0,
    addCursor: 0,
    consecutiveBackendFailures: 0,
    stats: { added: 0, removed: 0, unmatched: 0, requests: 0 },
  };
}

export const ACTIVE_PHASES: ReadonlySet<SyncPhase> = new Set<SyncPhase>([
  'resolving_target',
  'reading_source',
  'reading_target',
  'matching',
  'planning',
  'removing',
  'adding',
  'verifying',
]);

export function isRunnable(job: SyncJob): boolean {
  return ACTIVE_PHASES.has(job.phase);
}

/**
 * Sends the job back through reading_target, matching (nothing queued) and planning, which builds a
 * new plan from the stored matches and what the target holds now.
 */
export function restartFromTargetRead(job: SyncJob): SyncJob {
  return {
    ...job,
    phase: 'reading_target',
    resumePhase: undefined,
    targetCursor: null,
    targetEntries: [],
    matchQueue: [],
    rebuildPlan: true,
  };
}

/** D22: within one service, the source playlist is never its own target. */
export function isSourcePlaylist(
  source: { provider: ProviderId; playlistId: string },
  targetProvider: ProviderId,
  playlistId: string,
): boolean {
  return source.provider === targetProvider && source.playlistId === playlistId;
}

/** An existing playlist that the user picked as the target. The job writes to it or to nothing. */
export function isChosenPlaylist(target: SyncTarget): boolean {
  return target.resolvedBy === 'user' && !target.create;
}

/**
 * The first linked target playlist that is still in the user's library, and the owned playlists with
 * the source's name.
 */
export async function findExistingTarget(args: {
  links: PlaylistLink[];
  source: { provider: ProviderId; playlistId: string; name: string };
  target: Pick<MusicProvider, 'id' | 'getPlaylist' | 'findPlaylistsByName' | 'isInLibrary'>;
  signal?: AbortSignal;
}): Promise<{ linked?: { link: PlaylistLink; playlist: Playlist }; byName: Playlist[] }> {
  const { links, source, target, signal } = args;
  const eligible = (id: string) => !isSourcePlaylist(source, target.id, id);

  const candidates = links.filter(
    (l) =>
      l.source.provider === source.provider &&
      l.source.playlistId === source.playlistId &&
      l.target.provider === target.id &&
      eligible(l.target.playlistId),
  );
  let linked: { link: PlaylistLink; playlist: Playlist } | undefined;
  for (const link of candidates) {
    // A service may still return a playlist that the user has removed (Spotify).
    if (!(await target.isInLibrary(link.target.playlistId, signal))) continue;
    try {
      const ref = { provider: target.id, id: link.target.playlistId };
      linked = { link, playlist: await target.getPlaylist(ref, signal) };
      break;
    } catch (e) {
      if (!(e instanceof ProviderError && e.code === 'not_found')) throw e;
    }
  }

  const byName = (await target.findPlaylistsByName(source.name, signal))
    .filter((playlist) => eligible(playlist.id))
    .sort((a, b) => (b.trackCount ?? 0) - (a.trackCount ?? 0));
  return { linked, byName };
}
