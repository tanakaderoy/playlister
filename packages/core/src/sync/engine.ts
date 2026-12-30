import { dedupeSource } from '../dedupe';
import { ProviderError, type SyncErrorInfo, toErrorInfo } from '../errors';
import { cacheEntryFor, matchFromCache, pickBestMatch, toTrackQuery } from '../match/matcher';
import type { MatchResult } from '../match/types';
import type { Playlist, Track } from '../model';
import type { MusicProvider } from '../providers/types';
import { createJobsRepo, createLinksRepo } from '../storage/repos';
import { findExistingTarget, isRunnable, isSourcePlaylist } from './job';
import { buildSyncPlan, needsReviewCount } from './plan';
import { applyReviewDecisions, type ReviewDecision } from './review';
import type { EngineDeps, SyncJob, SyncPlan } from './types';

interface StepContext {
  /** A copy of the job. Its arrays and objects are replaced, never mutated (`target`, `stats` excepted). */
  job: SyncJob;
  deps: EngineDeps;
  source: MusicProvider;
  target: MusicProvider;
  signal: AbortSignal;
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
    const playlist = isSourcePlaylist(job.source, job.target.provider, playlistId)
      ? null
      : await findPlaylist(ctx, playlistId);
    if (playlist) {
      useExisting(job, playlist, resolvedBy);
      resolved = true;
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

async function readSource({ job, source, signal }: StepContext): Promise<void> {
  job.stats.requests += 1;
  const page = await source.getEntries(job.source.playlistId, job.sourceCursor, signal);
  job.sourceTracks = job.sourceTracks.concat(page.items.map((e) => e.track));
  job.sourceCursor = page.next;
  if (page.next !== null) return;

  const { unique, unplayable } = dedupeSource(job.sourceTracks);
  job.sourceTracks = unique;
  job.matches = {
    ...job.matches,
    ...Object.fromEntries(unplayable.map((t) => [t.id, unplayableMatch(t)])),
  };
  job.matchQueue = unique.map((t) => t.id);
  job.phase = job.target.playlistId ? 'reading_target' : 'matching';
}

async function readTarget({ job, target, signal }: StepContext): Promise<void> {
  const { playlistId } = job.target;
  if (!playlistId) throw new Error('reading_target without a target playlist');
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
    const hit = matchFromCache(track, cache[id], to);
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
      const result = pickBestMatch(track, candidates);
      matches[key] = result;
      const entry = cacheEntryFor(result, deps.now());
      if (entry) {
        cache[key] = entry;
        changed = true;
      }
    }
  }
  if (changed) await deps.matchCache.save(from, to, cache);

  job.matches = matches;
  job.matchQueue = [...remaining, ...job.matchQueue.slice(walked)];
  if (job.matchQueue.length === 0) job.phase = 'planning';
}

/** Builds the plan and rewinds the write cursors. */
function storePlan(job: SyncJob): SyncPlan {
  const plan = buildSyncPlan({
    sourceTracks: job.sourceTracks,
    matches: job.matches,
    targetEntries: job.targetEntries,
    targetProvider: job.target.provider,
    aggressiveDedupe: job.options.aggressiveDedupe,
    removeDuplicates: job.options.removeDuplicates,
    pendingReinserts: job.pendingReinserts,
  });
  job.plan = plan;
  // D24: persisted with the plan, so it is stored before the first DELETE.
  job.pendingReinserts = plan.reinserts;
  job.removeCursor = 0;
  job.reinsertCursor = 0;
  job.addCursor = 0;
  job.rebuildPlan = false;
  return plan;
}

function planChanges({ job }: StepContext): void {
  const plan = storePlan(job);
  const review = job.options.reviewBeforeApply && !job.reviewDone && needsReviewCount(plan) > 0;
  job.phase = review ? 'awaiting_review' : 'removing';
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
    default:
      throw new Error(`not implemented: ${next.phase}`);
  }
  return next;
}

function paused(job: SyncJob, now: number, error?: SyncErrorInfo): SyncJob {
  return { ...job, updatedAt: now, phase: 'paused', resumePhase: job.phase, error };
}

function isAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'name' in e && e.name === 'AbortError';
}

/** Turns what a step threw into the job's next state. */
export async function handleError(
  job: SyncJob,
  err: unknown,
  deps: EngineDeps,
  signal?: AbortSignal,
): Promise<SyncJob> {
  const now = deps.now();
  if (signal?.aborted || isAbortError(err)) return paused(job, now);
  if (err instanceof ProviderError && err.retryable) return paused(job, now, toErrorInfo(err, now));
  const error: SyncErrorInfo =
    err instanceof ProviderError
      ? toErrorInfo(err, now)
      : { code: 'unknown', message: err instanceof Error ? err.message : 'Unknown error', at: now };
  return { ...job, updatedAt: now, phase: 'failed', resumePhase: job.phase, error };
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
