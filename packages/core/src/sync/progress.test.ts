import { describe, expect, it } from 'vitest';
import type { MatchResult } from '../match/types';
import type { Track } from '../model';
import { createEtaEstimator, getJobProgress, uiPhaseOf } from './progress';
import type { SyncJob, SyncPhase, SyncPlan } from './types';

const track = (id: string): Track => ({
  id,
  provider: 'spotify',
  title: id,
  artists: ['Artist'],
  playable: true,
});

const match = (id: string, extra: Partial<MatchResult> = {}): MatchResult => ({
  sourceTrackId: id,
  source: track(id),
  score: 0,
  method: 'fuzzy',
  confidence: 'none',
  candidates: [],
  ...extra,
});

const plan = (extra: Partial<SyncPlan> = {}): SyncPlan => ({
  toAdd: [],
  toRemove: [],
  reinserts: [],
  unmatched: [],
  flagged: [],
  alreadyPresent: 0,
  sourceCount: 0,
  ...extra,
});

const job = (extra: Partial<SyncJob> = {}): SyncJob => ({
  v: 1,
  id: 'job',
  createdAt: 0,
  updatedAt: 0,
  phase: 'resolving_target',
  source: { provider: 'spotify', playlistId: 'p', name: 'Mix' },
  target: { provider: 'youtube-music', name: 'Mix', create: true },
  options: { reviewBeforeApply: true, aggressiveDedupe: false, removeDuplicates: false },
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
  ...extra,
});

describe('getJobProgress', () => {
  it.each([
    ['resolving_target', 'reading', 'running'],
    ['reading_source', 'reading', 'running'],
    ['reading_target', 'reading', 'running'],
    ['matching', 'matching', 'running'],
    ['planning', 'matching', 'running'],
    ['awaiting_review', 'matching', 'running'],
    ['removing', 'writing', 'running'],
    ['adding', 'writing', 'running'],
    ['verifying', 'writing', 'running'],
    ['completed', 'writing', 'done'],
    ['paused', 'reading', 'pausedUser'],
    ['waiting_quota', 'reading', 'pausedQuota'],
    ['needs_auth', 'reading', 'error'],
    ['failed', 'reading', 'error'],
    ['cancelled', 'reading', 'error'],
  ] satisfies Array<[SyncPhase, string, string]>)('%s -> %s / %s', (phase, current, runState) => {
    const progress = getJobProgress(job({ phase }));
    expect(progress.currentPhase).toBe(current);
    expect(progress.runState).toBe(runState);
  });

  it.each(['paused', 'waiting_quota', 'needs_auth', 'failed', 'cancelled'] as const)(
    'takes the position of %s from resumePhase',
    (phase) => {
      expect(getJobProgress(job({ phase, resumePhase: 'adding' })).currentPhase).toBe('writing');
    },
  );

  it.each(['network', 'timeout'] as const)('is offline when paused by %s', (code) => {
    const progress = getJobProgress(
      job({ phase: 'paused', error: { code, message: code, at: 0 } }),
    );
    expect(progress.runState).toBe('pausedOffline');
  });

  it('counts reading against the known source track count', () => {
    const reading = job({ phase: 'reading_source', sourceTracks: [track('a')] });
    expect(getJobProgress(reading).phases.reading).toEqual({ done: 1, total: null });
    const progress = getJobProgress(reading, { sourceTrackCount: 4 });
    expect(progress.phases.reading).toEqual({ done: 1, total: 4 });
    expect(progress.phases.matching).toEqual({ done: 0, total: null });
    expect(progress.overall).toBeCloseTo(0.025);
  });

  it('weights the phases', () => {
    const progress = getJobProgress(
      job({ phase: 'matching', sourceTracks: [track('a'), track('b')], matchQueue: ['b'] }),
    );
    expect(progress.phases.reading).toEqual({ done: 2, total: 2 });
    expect(progress.phases.matching).toEqual({ done: 1, total: 2 });
    expect(progress.phases.writing).toEqual({ done: 0, total: null });
    expect(progress.overall).toBeCloseTo(0.325);
  });

  it('sums the write cursors and clamps them to the plan', () => {
    const writes = plan({
      toAdd: ['a', 'b'],
      toRemove: [{ trackId: 'c', position: 0 }],
      reinserts: [{ trackId: 'd', position: 1 }],
    });
    const adding = job({ phase: 'adding', plan: writes, removeCursor: 1, reinsertCursor: 1 });
    expect(getJobProgress(adding).phases.writing).toEqual({ done: 2, total: 4 });
    expect(getJobProgress({ ...adding, addCursor: 9 }).phases.writing.done).toBe(4);
  });

  it('is full when completed', () => {
    const progress = getJobProgress(job({ phase: 'completed', plan: plan({ toAdd: ['a'] }) }));
    expect(progress.overall).toBe(1);
    expect(progress.phases.writing).toEqual({ done: 1, total: 1 });
  });

  it('flags a pending review, also while paused', () => {
    expect(getJobProgress(job({ phase: 'awaiting_review' })).awaitingReview).toBe(true);
    const paused = job({ phase: 'paused', resumePhase: 'awaiting_review' });
    expect(getJobProgress(paused).awaitingReview).toBe(true);
    expect(getJobProgress(job({ phase: 'matching' })).awaitingReview).toBe(false);
  });

  it('counts from the matches before there is a plan', () => {
    const matches = {
      a: match('a', { confidence: 'exact' }),
      b: match('b', { confidence: 'medium' }),
      c: match('c', { reason: 'not_found' }),
      d: match('d', { reason: 'unplayable' }),
    };
    expect(getJobProgress(job({ matches })).counts).toEqual({
      added: 0,
      duplicates: 0,
      needsReview: 2,
      notFound: 2,
    });
  });

  it('counts from the plan once there is one', () => {
    const progress = getJobProgress(
      job({
        stats: { added: 3, removed: 0, unmatched: 0, requests: 0 },
        resumeAt: 123,
        plan: plan({
          alreadyPresent: 6,
          flagged: [match('a', { confidence: 'medium' })],
          unmatched: [
            match('b', { reason: 'not_found' }),
            match('c', { reason: 'unplayable' }),
            match('d', { skipped: true }),
          ],
        }),
      }),
    );
    expect(progress.counts).toEqual({ added: 3, duplicates: 6, needsReview: 2, notFound: 2 });
    expect(progress.resumeAt).toBe(123);
  });
});

describe('uiPhaseOf', () => {
  it('maps interrupted phases to reading', () => {
    expect(uiPhaseOf('paused')).toBe('reading');
    expect(uiPhaseOf('cancelled')).toBe('reading');
  });
});

describe('createEtaEstimator', () => {
  it('estimates from the rate between the oldest and newest samples', () => {
    const eta = createEtaEstimator();
    expect(eta.update(0.1, 1_000)).toBeUndefined();
    expect(eta.update(0.2, 11_000)).toBe(80);
  });

  it('needs 5 seconds of samples and some progress', () => {
    const eta = createEtaEstimator();
    eta.update(0.1, 0);
    expect(eta.update(0.2, 4_999)).toBeUndefined();
    const stalled = createEtaEstimator();
    stalled.update(0.1, 0);
    expect(stalled.update(0.1, 10_000)).toBeUndefined();
  });

  it('drops samples older than the window', () => {
    const eta = createEtaEstimator(20_000);
    eta.update(0, 0);
    eta.update(0.5, 10_000);
    // The t=0 sample is gone, so the rate is 0.1 per 20 s.
    expect(eta.update(0.6, 30_000)).toBe(80);
  });

  it('resets when progress goes backwards', () => {
    const eta = createEtaEstimator();
    eta.update(0.5, 0);
    expect(eta.update(0.3, 10_000)).toBeUndefined();
    expect(eta.update(0.4, 20_000)).toBe(60);
  });
});
