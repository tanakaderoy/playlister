import { dedupeSource, hasPositionalId } from '../dedupe';
import { ProviderError, type SyncErrorInfo, toErrorInfo } from '../errors';
import {
  cacheEntryFor,
  matchCacheKey,
  matchFromCache,
  pickBestMatch,
  toTrackQuery,
} from '../match/matcher';
import type { MatchResult } from '../match/types';
import type { Playlist, PlaylistEntry, Track } from '../model';
import type { MusicProvider } from '../providers/types';
import { createHistoryRepo, createJobsRepo, createLinksRepo } from '../storage/repos';
import { defaultSleep } from '../util/throttle';
import { nextPacificMidnight, pacificDay } from '../util/time';
import {
  findExistingTarget,
  isChosenPlaylist,
  isRunnable,
  isSourcePlaylist,
  restartFromTargetRead,
} from './job';
import { buildSyncPlan, needsReviewCount } from './plan';
import { applyReviewDecisions, type ReviewDecision } from './review';
import type { EngineDeps, HistoryEntry, SyncJob, SyncPhase, SyncPlan } from './types';

const YT_MAX_TRACKS = 5000;
const YT_DAILY_UNITS = 9500;
const YT_UNITS_PER_WRITE = 50;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
/** Longer waits are not slept through inside a provider. */
const MAX_INLINE_WAIT_MS = 60_000;
/** How long after a write a read may still show the playlist as it was before. */
const SETTLE_MS = 5000;
const NOT_ALLOWLISTED =
  "Your Spotify account isn't on this app's allowlist (Spotify Personal tier allows 5 users)";

interface StepContext {
  /** A copy of the job. Its arrays and objects are replaced, never mutated (`target`, `stats` excepted). */
  job: SyncJob;
  deps: EngineDeps;
  source: MusicProvider;
  target: MusicProvider;
  signal: AbortSignal;
}

const pause = (deps: EngineDeps, ms: number, signal?: AbortSignal) =>
  (deps.sleep ?? defaultSleep)(ms, signal);

/** Waits until reads can be expected to show the last write. */
async function settle(job: SyncJob, deps: EngineDeps, signal?: AbortSignal): Promise<void> {
  if (job.lastWriteAt === undefined) return;
  // Capped, so that a clock that was set back cannot stall the job.
  const left = Math.min(SETTLE_MS, job.lastWriteAt + SETTLE_MS - deps.now());
  if (left > 0) await pause(deps, left, signal);
}

/** The phases whose steps write, so a step that threw there may have written. */
function mayHaveWritten(job: SyncJob, now: number): SyncJob {
  return job.phase === 'removing' || job.phase === 'adding' ? { ...job, lastWriteAt: now } : job;
}

/** `getPlaylist` that answers null for a playlist that no longer exists. */
async function findPlaylist(
  { job, target, signal }: StepContext,
  id: string,
): Promise<Playlist | null> {
  job.stats.requests += 1;
  try {
    return await target.getPlaylist({ provider: target.id, id }, signal);
  } catch (e) {
    if (e instanceof ProviderError && e.code === 'not_found') return null;
    throw e;
  }
}

function useExisting(job: SyncJob, playlist: Playlist, resolvedBy: 'link' | 'name' | 'user'): void {
  job.target = {
    provider: job.target.provider,
    playlistId: playlist.id,
    name: playlist.name,
    create: false,
    resolvedBy,
  };
}

async function lookUpTarget(ctx: StepContext): Promise<void> {
  const { job, deps, target, signal } = ctx;
  const count = <T>(call: Promise<T>) => {
    job.stats.requests += 1;
    return call;
  };
  const { linked, byName } = await findExistingTarget({
    links: await createLinksRepo(deps.store).list(),
    source: job.source,
    target: {
      id: target.id,
      getPlaylist: (ref, s) => count(target.getPlaylist(ref, s)),
      findPlaylistsByName: (name, s) => count(target.findPlaylistsByName(name, s)),
      isInLibrary: (id, s) => count(target.isInLibrary(id, s)),
    },
    signal,
  });
  const named = byName[0];
  if (linked) useExisting(job, linked.playlist, 'link');
  else if (named) useExisting(job, named, 'name');
  else job.target = { provider: job.target.provider, name: job.target.name, create: true };
}

async function resolveTarget(ctx: StepContext): Promise<void> {
  const { job, deps } = ctx;
  const { playlistId, resolvedBy, create } = job.target;
  let resolved = false;

  if (playlistId && (resolvedBy === 'user' || resolvedBy === 'link')) {
    const chosen = isChosenPlaylist(job.target);
    const playlist = isSourcePlaylist(job.source, job.target.provider, playlistId)
      ? null
      : await findPlaylist(ctx, playlistId);
    if (playlist) {
      useExisting(job, playlist, resolvedBy);
      resolved = true;
    } else if (chosen) {
      // Failing keeps the target as it is, so that a retry checks the same playlist again.
      const own = isSourcePlaylist(job.source, job.target.provider, playlistId);
      throw new ProviderError({
        code: own ? 'invalid_input' : 'not_found',
        provider: job.target.provider,
        message: own
          ? 'A playlist cannot be copied into itself'
          : `"${job.target.name}" no longer exists`,
      });
    } else {
      job.target.playlistId = undefined;
    }
  } else if (create && resolvedBy === 'user') {
    // D17: no lookup, but note what the create guard must leave alone.
    job.stats.requests += 1;
    const sameName = await ctx.target.findPlaylistsByName(job.target.name, ctx.signal);
    job.target.sameNameIds = sameName.map((p) => p.id);
    resolved = true;
  }
  if (!resolved) await lookUpTarget(ctx);

  const { target, source, options } = job;
  if (target.playlistId) {
    const link = await createLinksRepo(deps.store).upsert({
      source: { provider: source.provider, playlistId: source.playlistId },
      target: { provider: target.provider, playlistId: target.playlistId },
      name: source.name,
      targetName: target.name,
      sourceUrl: job.sourceUrl,
      options,
    });
    job.linkId = link.id;
  }
  job.phase = 'reading_source';
}

const unplayableMatch = (track: Track): MatchResult => ({
  sourceTrackId: track.id,
  source: track,
  score: 0,
  method: 'fuzzy',
  confidence: 'none',
  candidates: [],
  reason: 'unplayable',
});

/** Within one service a playable source track is the target track: nothing to search for. */
const sameTrackMatch = (track: Track): MatchResult => ({
  sourceTrackId: track.id,
  source: track,
  target: track,
  score: 1,
  method: 'isrc',
  confidence: 'exact',
  candidates: [],
});

async function readSource({ job, source, signal }: StepContext): Promise<void> {
  job.stats.requests += 1;
  const page = await source.getEntries(job.source.playlistId, job.sourceCursor, signal);
  job.sourceTracks = job.sourceTracks.concat(page.items.map((e) => e.track));
  job.sourceCursor = page.next;
  if (page.next !== null) return;

  const { unique, unplayable } = dedupeSource(job.sourceTracks);
  job.sourceTracks = unique;
  const matches = {
    ...job.matches,
    ...Object.fromEntries(unplayable.map((t) => [t.id, unplayableMatch(t)])),
  };
  // After a restart, another file may have taken a position. The cache still knows each file.
  for (const track of unique.filter(hasPositionalId)) delete matches[track.id];
  const sameService = job.source.provider === job.target.provider;
  if (sameService) {
    for (const track of unique) {
      if (track.playable) matches[track.id] = sameTrackMatch(track);
    }
  }
  job.matches = matches;
  // An unplayable track needs another release, also within one service.
  job.matchQueue = unique.filter((t) => !sameService || !t.playable).map((t) => t.id);
  job.phase = job.target.playlistId ? 'reading_target' : 'matching';
}

async function readTarget({ job, deps, target, signal }: StepContext): Promise<void> {
  const { playlistId } = job.target;
  if (!playlistId) throw new Error('reading_target without a target playlist');
  if (job.targetCursor === null) await settle(job, deps, signal);
  job.stats.requests += 1;
  const page = await target.getEntries(playlistId, job.targetCursor, signal);
  job.targetEntries = job.targetEntries.concat(page.items);
  job.targetCursor = page.next;
  if (page.next === null) job.phase = 'matching';
}

/** Resolves cache hits and searches one batch of misses. */
async function matchBatch({ job, deps, target, signal }: StepContext): Promise<void> {
  const from = job.source.provider;
  const to = job.target.provider;
  const cache = await deps.matchCache.load(from, to);
  const tracks = new Map(job.sourceTracks.map((t) => [t.id, t]));
  const present = new Set(job.targetEntries.map((e) => e.track.id));
  const matches = { ...job.matches };
  // At least one, so that a target that cannot search fails instead of looping.
  const batchSize = Math.max(1, target.capabilities.maxSearchBatch);
  const misses: Track[] = [];
  let walked = 0;

  for (const id of job.matchQueue) {
    if (misses.length >= batchSize) break;
    walked += 1;
    const track = tracks.get(id);
    if (!track || matches[id]) continue;
    const hit = matchFromCache(track, cache[matchCacheKey(track)], to);
    // A cached match has no title to show. An uncertain one may need review, unless it was added
    // before, so it is searched again.
    const reviewable = hit?.confidence === 'medium' && !present.has(hit.target?.id ?? '');
    if (hit && !reviewable) matches[id] = hit;
    else misses.push(track);
  }

  let remaining: string[] = [];
  let changed = false;
  if (misses.length > 0) {
    job.stats.requests += 1;
    const res = await target.searchBatch(misses.map(toTrackQuery), signal);
    const later = new Set(res.remaining);
    remaining = misses.map((t) => t.id).filter((id) => later.has(id));
    for (const { key, candidates } of res.results) {
      const track = tracks.get(key);
      if (!track || later.has(key)) continue;
      // Within one service, the unplayable track itself is not another release of it.
      const others = from === to ? candidates.filter((c) => c.id !== track.id) : candidates;
      const best = pickBestMatch(track, others);
      // Nothing was found for an unplayable track: there is nothing for the user to decide.
      const result = !track.playable && best.confidence === 'none' ? unplayableMatch(track) : best;
      matches[key] = result;
      const entry = cacheEntryFor(result, deps.now());
      if (entry) {
        cache[matchCacheKey(track)] = entry;
        changed = true;
      }
    }
  }
  if (changed) await deps.matchCache.save(from, to, cache);

  job.matches = matches;
  job.matchQueue = [...remaining, ...job.matchQueue.slice(walked)];
  if (job.matchQueue.length === 0) job.phase = 'planning';
}

/** The planned ids that the target, as last read, holds: what this job has added. */
function addedByJob(job: SyncJob): Set<string> {
  const present = new Set(job.targetEntries.map((e) => e.track.id));
  return new Set(job.plannedAdds?.filter((id) => present.has(id)));
}

/** Builds the plan and rewinds the write cursors. */
function storePlan(job: SyncJob, removeDuplicates = job.options.removeDuplicates): SyncPlan {
  const { playlistId } = job.target;
  const otherPlaylist =
    playlistId !== undefined &&
    job.countedTargetId !== undefined &&
    playlistId !== job.countedTargetId;
  const fresh = otherPlaylist || (job.plan === undefined && job.plannedAdds === undefined);
  // False for a job that was planned without the record: it is too late to start one.
  const counted = fresh || job.plannedAdds !== undefined;
  if (fresh) job.plannedAdds = [];
  if (counted) {
    if (!playlistId) job.targetSizeBefore = 0;
    else if (fresh) job.targetSizeBefore = job.targetEntries.length;
    job.countedTargetId = playlistId;
  }
  const ownAdds = addedByJob(job);
  const plan = buildSyncPlan({
    sourceTracks: job.sourceTracks,
    matches: job.matches,
    targetEntries: job.targetEntries,
    targetProvider: job.target.provider,
    aggressiveDedupe: job.options.aggressiveDedupe,
    removeDuplicates,
    pendingReinserts: job.pendingReinserts,
    ownAdds,
  });
  job.plan = plan;
  if (counted) {
    job.plannedAdds = [...new Set([...(job.plannedAdds ?? []), ...plan.toAdd])];
    job.stats = { ...job.stats, added: ownAdds.size };
  }
  // D24: persisted with the plan, so it is stored before the first DELETE.
  job.pendingReinserts = plan.reinserts;
  job.removeCursor = 0;
  job.reinsertCursor = 0;
  job.addCursor = 0;
  job.rebuildPlan = false;
  return plan;
}

function planChanges({ job }: StepContext): void {
  if (job.cancelRequested) {
    // D24: a cancelled job only puts back what is missing.
    job.plan = { ...storePlan(job, false), toAdd: [] };
    job.phase = 'removing';
    return;
  }
  const plan = storePlan(job);
  const review = job.options.reviewBeforeApply && !job.reviewDone && needsReviewCount(plan) > 0;
  job.phase = review ? 'awaiting_review' : 'removing';
}

function historyEntry(job: SyncJob, outcome: HistoryEntry['outcome'], now: number): HistoryEntry {
  const { provider, playlistId, name, resolvedBy } = job.target;
  return {
    jobId: job.id,
    linkId: job.linkId,
    source: job.source,
    target: { provider, playlistId, name },
    startedAt: job.createdAt,
    finishedAt: now,
    outcome,
    stats: job.stats,
    alreadyPresent: job.plan?.alreadyPresent ?? 0,
    created: resolvedBy === 'created',
  };
}

async function finish(
  job: SyncJob,
  outcome: 'completed' | 'cancelled',
  deps: EngineDeps,
): Promise<SyncJob> {
  const now = deps.now();
  const done: SyncJob = {
    ...job,
    updatedAt: now,
    phase: outcome,
    resumePhase: undefined,
    resumeAt: undefined,
    error: undefined,
    stats: { ...job.stats, unmatched: job.plan?.unmatched.length ?? job.stats.unmatched },
  };
  await createHistoryRepo(deps.store).add(historyEntry(done, outcome, now));
  deps.onEvent?.({ type: 'job_finished', jobId: job.id, outcome });
  return done;
}

/**
 * Makes one write call, within the YouTube Data API's daily budget. Answers false, with the job
 * waiting for the next day, when the budget does not allow the call.
 */
async function write(
  { job, deps }: StepContext,
  ids: number,
  call: () => Promise<unknown>,
): Promise<boolean> {
  const metered = job.target.provider === 'youtube-music' && job.ytBackend === 'data-api';
  const now = deps.now();
  const day = pacificDay(now);
  const unitsUsed = job.quota?.day === day ? job.quota.unitsUsed : 0;
  // Creating a playlist costs one write even without tracks.
  const cost = YT_UNITS_PER_WRITE * Math.max(1, ids);
  if (metered) {
    job.quota = { day, unitsUsed };
    if (unitsUsed + cost > YT_DAILY_UNITS) {
      job.resumePhase = job.phase;
      job.phase = 'waiting_quota';
      job.resumeAt = nextPacificMidnight(now) + MINUTE_MS;
      return false;
    }
  }
  job.stats.requests += 1;
  // A call that throws is recorded by `handleError`.
  await call();
  job.lastWriteAt = deps.now();
  if (metered) job.quota = { day, unitsUsed: unitsUsed + cost };
  job.consecutiveBackendFailures = 0;
  return true;
}

function planOf(job: SyncJob): SyncPlan {
  if (!job.plan) throw new Error(`${job.phase} without a plan`);
  return job.plan;
}

function playlistIdOf(job: SyncJob): string {
  if (!job.target.playlistId) throw new Error(`${job.phase} without a target playlist`);
  return job.target.playlistId;
}

/** One removal batch or one reinsert. */
async function removeBatch(ctx: StepContext): Promise<void> {
  const { job, deps, target, signal } = ctx;
  const { toRemove, reinserts } = planOf(job);

  if (job.removeCursor < toRemove.length) {
    const playlistId = playlistIdOf(job);
    const size = Math.max(1, target.capabilities.maxRemoveBatch);
    const batch = toRemove.slice(job.removeCursor, job.removeCursor + size);
    const sent = await write(ctx, batch.length, () =>
      target.removeEntries(playlistId, batch, signal),
    );
    if (!sent) return;
    job.removeCursor += batch.length;
    job.stats.removed += batch.length;
  } else {
    const reinsert = reinserts[job.reinsertCursor];
    if (reinsert) {
      const playlistId = playlistIdOf(job);
      const { trackId, position } = reinsert;
      const sent = await write(ctx, 1, () =>
        target.addTracks(playlistId, [trackId], { position }, signal),
      );
      if (!sent) return;
      job.reinsertCursor += 1;
      job.pendingReinserts = job.pendingReinserts?.filter((r) => r.trackId !== trackId);
    }
  }

  if (job.removeCursor < toRemove.length || job.reinsertCursor < reinserts.length) return;
  if (job.cancelRequested) ctx.job = await finish(job, 'cancelled', deps);
  else job.phase = 'adding';
}

async function upsertLink({ job, deps }: StepContext, extra?: { lastSyncedAt: number }) {
  const { source, target, options } = job;
  const link = await createLinksRepo(deps.store).upsert({
    id: job.linkId,
    source: { provider: source.provider, playlistId: source.playlistId },
    target: { provider: target.provider, playlistId: playlistIdOf(job) },
    name: source.name,
    targetName: target.name,
    sourceUrl: job.sourceUrl,
    options,
    ...(extra ? { ...extra, lastJobId: job.id } : {}),
  });
  job.linkId = link.id;
}

/** Creates the target playlist, unless an earlier attempt already did. */
async function createTarget(ctx: StepContext): Promise<void> {
  const { job, deps, target, signal } = ctx;
  const { name, sameNameIds = [] } = job.target;
  const plan = planOf(job);

  // The guard: a create whose reply never arrived, or was never saved, must not be repeated.
  await settle(job, deps, signal);
  job.stats.requests += 1;
  const [existing] = (await target.findPlaylistsByName(name, signal))
    .filter(
      (p) =>
        !isSourcePlaylist(job.source, job.target.provider, p.id) && !sameNameIds.includes(p.id),
    )
    .sort((a, b) => (b.trackCount ?? 0) - (a.trackCount ?? 0));
  if (existing) {
    job.target = { ...job.target, playlistId: existing.id, create: false, resolvedBy: 'name' };
    await upsertLink(ctx);
    // It may already hold some of the tracks.
    ctx.job = restartFromTargetRead(job);
    return;
  }

  const withTracks = job.target.provider === 'youtube-music' && job.ytBackend !== 'data-api';
  const initial = withTracks
    ? plan.toAdd.slice(0, Math.max(1, target.capabilities.maxAddBatch))
    : [];
  let playlistId = '';
  const sent = await write(ctx, initial.length, async () => {
    const created = await target.createPlaylist(
      { name, description: 'Synced by Playlister', isPublic: false, initialTrackIds: initial },
      signal,
    );
    playlistId = created.id;
  });
  if (!sent) return;
  job.target = { ...job.target, playlistId, create: false, resolvedBy: 'created' };
  if (job.plannedAdds) job.countedTargetId = playlistId;
  job.addCursor += initial.length;
  job.stats.added += initial.length;
  await upsertLink(ctx);
}

/** Entries read before the removals still include them; a later read no longer does. */
function sizeAfterRemovals(entries: PlaylistEntry[], toRemove: SyncPlan['toRemove']): number {
  const gone = new Set(toRemove.map((r) => r.entryId));
  const removed = entries.filter((e) => e.entryId && gone.has(e.entryId)).length;
  // From the positions, because items the provider had to skip still take up a place.
  return entries.reduce((max, e) => Math.max(max, e.position + 1), 0) - removed;
}

/** Creates the playlist or appends one batch. */
async function addBatch(ctx: StepContext): Promise<void> {
  const { job, target, signal } = ctx;
  const { toAdd, toRemove } = planOf(job);

  if (
    job.addCursor === 0 &&
    job.target.provider === 'youtube-music' &&
    sizeAfterRemovals(job.targetEntries, toRemove) + toAdd.length > YT_MAX_TRACKS
  ) {
    throw new ProviderError({
      code: 'invalid_input',
      provider: 'youtube-music',
      message: 'YouTube playlists hold at most 5,000 tracks',
    });
  }

  if (job.target.create && !job.target.playlistId) {
    await createTarget(ctx);
  } else {
    const playlistId = playlistIdOf(job);
    const size = Math.max(1, target.capabilities.maxAddBatch);
    const batch = toAdd.slice(job.addCursor, job.addCursor + size);
    if (batch.length > 0) {
      const sent = await write(ctx, batch.length, () =>
        target.addTracks(playlistId, batch, undefined, signal),
      );
      if (!sent) return;
      job.addCursor += batch.length;
      job.stats.added += batch.length;
    }
  }

  const next = ctx.job;
  if (next.phase === 'adding' && next.target.playlistId && next.addCursor >= toAdd.length) {
    next.phase = 'verifying';
    next.targetCursor = null;
    next.targetEntries = [];
    if (!next.verifyRetried) next.verifyReread = false;
  }
}

/**
 * Sets the final numbers from the last read of the target: a write whose reply was lost, or one
 * that had to be repeated, cannot be counted as it is sent.
 */
function countFromTarget(job: SyncJob): void {
  const { plannedAdds, targetSizeBefore, targetEntries, options } = job;
  if (!plannedAdds) return;
  const added = addedByJob(job).size;
  // Spotify removes every copy and puts one back, so removal calls do not say how many went.
  const removed =
    options.removeDuplicates && targetSizeBefore !== undefined
      ? Math.max(0, targetSizeBefore + added - targetEntries.length)
      : job.stats.removed;
  job.stats = { ...job.stats, added, removed };
}

/** Reads one page of the target and, after the last one, checks that every track arrived. */
async function verifyPage(ctx: StepContext): Promise<void> {
  const { job, deps, target, signal } = ctx;
  const plan = planOf(job);
  if (job.targetCursor === null) {
    // The second read waits in full: the first one may have been too early.
    if (job.verifyReread && !job.verifyRetried) await pause(deps, SETTLE_MS, signal);
    else await settle(job, deps, signal);
  }
  job.stats.requests += 1;
  const page = await target.getEntries(playlistIdOf(job), job.targetCursor, signal);
  job.targetEntries = job.targetEntries.concat(page.items);
  job.targetCursor = page.next;
  if (page.next !== null) return;

  const present = new Set(job.targetEntries.map((e) => e.track.id));
  const missing = plan.toAdd.filter((id) => !present.has(id));
  if (missing.length > 0 && !job.verifyRetried) {
    if (!job.verifyReread) {
      job.verifyReread = true;
      job.targetEntries = [];
      return;
    }
    job.plan = { ...plan, toAdd: missing };
    job.addCursor = 0;
    job.verifyRetried = true;
    job.phase = 'adding';
    return;
  }
  countFromTarget(job);
  ctx.job = await finish(job, 'completed', deps);
  await upsertLink(ctx, { lastSyncedAt: deps.now() });
}

/** Runs one bounded network batch and returns the new job. The input is not modified. */
export async function step(job: SyncJob, deps: EngineDeps, signal: AbortSignal): Promise<SyncJob> {
  if (!isRunnable(job)) return job;
  const next: SyncJob = {
    ...job,
    updatedAt: deps.now(),
    target: { ...job.target },
    stats: { ...job.stats },
  };
  const ctx: StepContext = {
    job: next,
    deps,
    signal,
    source: deps.getProvider(job.source.provider),
    target: deps.getProvider(job.target.provider, { ytBackend: job.ytBackend }),
  };

  switch (next.phase) {
    case 'resolving_target':
      await resolveTarget(ctx);
      break;
    case 'reading_source':
      await readSource(ctx);
      break;
    case 'reading_target':
      await readTarget(ctx);
      break;
    case 'matching':
      await matchBatch(ctx);
      break;
    case 'planning':
      planChanges(ctx);
      break;
    case 'removing':
      await removeBatch(ctx);
      break;
    case 'adding':
      await addBatch(ctx);
      break;
    case 'verifying':
      await verifyPage(ctx);
      break;
  }
  return ctx.job;
}

function paused(job: SyncJob, now: number, error?: SyncErrorInfo): SyncJob {
  return { ...job, updatedAt: now, phase: 'paused', resumePhase: job.phase, error };
}

function isAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'name' in e && e.name === 'AbortError';
}

/** Re-reads the target before writing again. Without a playlist, the create guard does that job. */
function rereadTarget(job: SyncJob): SyncJob {
  return job.target.create && !job.target.playlistId ? job : restartFromTargetRead(job);
}

/** An InnerTube write stopped working: try once more, then use the Data API or ask to reconnect. */
async function onBackendFailure(
  job: SyncJob,
  error: SyncErrorInfo,
  deps: EngineDeps,
): Promise<SyncJob> {
  const failures = job.consecutiveBackendFailures + 1;
  const next: SyncJob = { ...job, updatedAt: error.at, consecutiveBackendFailures: failures };
  if (failures < 2) {
    // D25: the failed write may have been applied, so it is not resent as it was.
    return job.phase === 'verifying' ? next : rereadTarget(next);
  }
  if (await deps.canSwitchToDataApi()) {
    deps.onEvent?.({ type: 'backend_switched', jobId: job.id, to: 'data-api' });
    return rereadTarget({ ...next, ytBackend: 'data-api', consecutiveBackendFailures: 0 });
  }
  return { ...next, phase: 'needs_auth', resumePhase: job.phase, error };
}

/**
 * A call said the target playlist is gone. Only if `getPlaylist` agrees is it resolved again, once;
 * otherwise nothing is forgotten, so that a retry can restore what is missing. A playlist that the
 * user chose is never replaced: the job fails, or finishes cancelling.
 */
async function onTargetGone(
  job: SyncJob,
  error: SyncErrorInfo,
  deps: EngineDeps,
  signal?: AbortSignal,
): Promise<SyncJob> {
  const failed: SyncJob = {
    ...job,
    updatedAt: error.at,
    phase: 'failed',
    resumePhase: job.phase,
    error,
  };
  const chosen = isChosenPlaylist(job.target);
  if (job.notFoundRestarted && !chosen) return failed;
  const { playlistId } = job.target;
  if (playlistId) {
    try {
      // A playlist that was just created may not be visible yet either.
      await settle(job, deps, signal);
      const target = deps.getProvider(job.target.provider, { ytBackend: job.ytBackend });
      await target.getPlaylist({ provider: target.id, id: playlistId }, signal);
      return failed;
    } catch (e) {
      if (!(e instanceof ProviderError && e.code === 'not_found')) {
        return handleError(job, e, deps, signal);
      }
    }
  }
  if (job.linkId) await createLinksRepo(deps.store).remove(job.linkId);
  if (job.cancelRequested) return finish(job, 'cancelled', deps);
  // Pending reinserts stay, in case the playlist comes back before a retry.
  if (chosen) return failed;
  const { provider, name, sameNameIds } = job.target;
  return {
    ...job,
    updatedAt: error.at,
    phase: 'resolving_target',
    // D17: a user who asked for a new playlist must still not get an existing one.
    target: { provider, name, create: true, ...(sameNameIds ? { resolvedBy: 'user' } : {}) },
    linkId: undefined,
    notFoundRestarted: true,
    plan: undefined,
    pendingReinserts: undefined,
    rebuildPlan: false,
    sourceCursor: null,
    sourceTracks: [],
    targetCursor: null,
    targetEntries: [],
    matchQueue: [],
    removeCursor: 0,
    reinsertCursor: 0,
    addCursor: 0,
    verifyReread: false,
  };
}

const WRITE_PHASES: ReadonlySet<SyncPhase> = new Set<SyncPhase>([
  'removing',
  'adding',
  'verifying',
]);
const TARGET_PHASES: ReadonlySet<SyncPhase> = new Set<SyncPhase>([
  'reading_target',
  ...WRITE_PHASES,
]);

/** Turns what a step threw into the job's next state. */
export async function handleError(
  failedJob: SyncJob,
  err: unknown,
  deps: EngineDeps,
  signal?: AbortSignal,
): Promise<SyncJob> {
  const now = deps.now();
  const stopped = mayHaveWritten(failedJob, now);
  if (signal?.aborted || isAbortError(err)) return paused(stopped, now);
  const job = stopped;

  const stop = (phase: SyncPhase, error: SyncErrorInfo, resumeAt?: number): SyncJob => ({
    ...job,
    updatedAt: now,
    phase,
    resumePhase: job.phase,
    error,
    resumeAt,
  });
  if (!(err instanceof ProviderError)) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return stop('failed', { code: 'unknown', message, at: now });
  }
  const error = toErrorInfo(err, now);
  const { code, provider, retryAfterMs } = err;

  switch (code) {
    case 'quota_exceeded': {
      const fallback =
        job.target.provider === 'youtube-music'
          ? nextPacificMidnight(now) + MINUTE_MS
          : now + HOUR_MS;
      return stop('waiting_quota', error, retryAfterMs ? now + retryAfterMs : fallback);
    }
    case 'auth_expired':
    case 'auth_invalid':
      return stop('needs_auth', error);
    case 'cookie_invalid':
    case 'backend_unavailable':
      if (
        provider === 'youtube-music' &&
        WRITE_PHASES.has(job.phase) &&
        job.ytBackend !== 'data-api'
      ) {
        return onBackendFailure(job, error, deps);
      }
      return stop(code === 'cookie_invalid' ? 'needs_auth' : 'failed', error);
    case 'not_found':
      if (provider === job.target.provider && TARGET_PHASES.has(job.phase)) {
        return onTargetGone(job, error, deps, signal);
      }
      return stop('failed', error);
    case 'forbidden':
      return stop(
        'failed',
        provider === 'spotify' ? { ...error, message: NOT_ALLOWLISTED } : error,
      );
    case 'rate_limited':
      return stop(
        'paused',
        error,
        retryAfterMs && retryAfterMs > MAX_INLINE_WAIT_MS ? now + retryAfterMs : undefined,
      );
    case 'network':
    case 'timeout':
    case 'upstream_error':
      return stop('paused', error);
    default:
      return stop('failed', error);
  }
}

/** Stops an active job until it is resumed. Other jobs are returned unchanged. */
export function pauseJob(job: SyncJob, now: number): SyncJob {
  return isRunnable(job) ? paused(mayHaveWritten(job, now), now) : job;
}

const STOPPED: ReadonlySet<SyncPhase> = new Set<SyncPhase>([
  'paused',
  'waiting_quota',
  'needs_auth',
  'failed',
]);

/**
 * Makes a stopped job runnable again. With `afterRestart`, also takes a job that was stored as
 * active: it must go through here before `runJob`, or a write could be repeated.
 */
export function resumeJob(job: SyncJob, now: number, opts: { afterRestart: boolean }): SyncJob {
  const stopped = STOPPED.has(job.phase);
  if (!stopped && !(opts.afterRestart && isRunnable(job))) return job;
  const phase = stopped ? (job.resumePhase ?? 'resolving_target') : job.phase;
  const next: SyncJob = {
    ...job,
    updatedAt: now,
    phase,
    resumePhase: undefined,
    resumeAt: undefined,
    error: undefined,
    notFoundRestarted: job.phase === 'failed' ? undefined : job.notFoundRestarted,
    consecutiveBackendFailures: 0,
  };
  if (phase !== 'removing' && phase !== 'adding') return next;
  // D25: the write that was under way may have been applied, even if the app died before recording it.
  return rereadTarget({ ...next, lastWriteAt: now });
}

/**
 * Cancels and stores the job. If tracks may be missing from the target (D24), the returned job is
 * not cancelled yet: keep running it, and it restores them and then becomes `cancelled`. Cancelling
 * that job again gives up on them.
 */
export async function cancelJob(job: SyncJob, deps: EngineDeps): Promise<SyncJob> {
  if (job.phase === 'completed' || job.phase === 'cancelled') return job;
  const now = deps.now();
  const next =
    !job.cancelRequested && job.pendingReinserts?.length
      ? restartFromTargetRead({
          // An active job may be cancelled while, or just after, it wrote.
          ...mayHaveWritten(job, now),
          updatedAt: now,
          cancelRequested: true,
          error: undefined,
          resumeAt: undefined,
        })
      : await finish(job, 'cancelled', deps);
  await createJobsRepo(deps.store).save(next);
  return next;
}

export function isWaitingUntil(job: SyncJob, now: number): boolean {
  const waiting = job.phase === 'waiting_quota' || job.phase === 'paused';
  return waiting && job.resumeAt !== undefined && job.resumeAt > now;
}

/** Steps the job, persisting after every step, until it needs no further work or is aborted. */
export async function runJob(
  job: SyncJob,
  deps: EngineDeps,
  opts: { signal: AbortSignal; onProgress: (job: SyncJob) => void },
): Promise<SyncJob> {
  const { signal, onProgress } = opts;
  const jobs = createJobsRepo(deps.store);
  let current = job;
  while (isRunnable(current)) {
    if (signal.aborted) {
      current = paused(current, deps.now());
    } else {
      try {
        current = await step(current, deps, signal);
      } catch (e) {
        current = await handleError(current, e, deps, signal);
      }
    }
    await jobs.save(current);
    onProgress(current);
  }
  return current;
}

/** Applies the user's review choices, rebuilds the plan and moves the job on to the writes. */
export async function confirmReview(
  job: SyncJob,
  decisions: Record<string, ReviewDecision>,
  deps: EngineDeps,
): Promise<SyncJob> {
  if (job.phase !== 'awaiting_review') return job;
  const now = deps.now();
  const { matches, cacheUpdates } = applyReviewDecisions(job.matches, decisions, now);
  const from = job.source.provider;
  const to = job.target.provider;
  const cache = await deps.matchCache.load(from, to);
  await deps.matchCache.save(from, to, { ...cache, ...cacheUpdates });

  const next: SyncJob = { ...job, updatedAt: now, matches, reviewDone: true, phase: 'removing' };
  storePlan(next);
  // The next step may delete, so the new plan has to be stored first (D24).
  await createJobsRepo(deps.store).save(next);
  return next;
}
