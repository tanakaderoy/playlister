import { describe, expect, it } from 'vitest';
import type { MatchResult } from '../match/types';
import type { Track } from '../model';
import { applyReviewDecisions, type ReviewDecision } from './review';

const tr = (id: string): Track => ({
  id,
  provider: 'spotify',
  title: `Song ${id}`,
  artists: ['Artist'],
  playable: true,
});

const medium = (id: string): MatchResult => ({
  sourceTrackId: id,
  source: tr(id),
  target: tr(`target-${id}`),
  score: 0.75,
  method: 'fuzzy',
  confidence: 'medium',
  candidates: [],
});

const notFound = (id: string): MatchResult => ({
  sourceTrackId: id,
  source: tr(id),
  score: 0.4,
  method: 'fuzzy',
  confidence: 'none',
  candidates: [],
  reason: 'not_found',
});

const NOW = 1000;

function run(
  matches: Record<string, MatchResult>,
  decisions: Record<string, ReviewDecision>,
): ReturnType<typeof applyReviewDecisions> {
  const before = structuredClone(matches);
  const result = applyReviewDecisions(matches, decisions, NOW);
  expect(matches).toEqual(before);
  return result;
}

describe('applyReviewDecisions', () => {
  it('accepts the current target', () => {
    const { matches, cacheUpdates } = run({ a: medium('a') }, { a: { kind: 'accept' } });
    expect(matches.a).toEqual({
      ...medium('a'),
      method: 'manual',
      confidence: 'high',
      skipped: false,
    });
    expect(cacheUpdates).toEqual({ a: { t: 'target-a', s: 0.75, m: 'manual', at: NOW } });
  });

  it('ignores an accept without a target and a decision for an unknown id', () => {
    const { matches, cacheUpdates } = run(
      { a: notFound('a') },
      { a: { kind: 'accept' }, zzz: { kind: 'skip' } },
    );
    expect(matches).toEqual({ a: notFound('a') });
    expect(cacheUpdates).toEqual({});
  });

  it('skips', () => {
    const { matches, cacheUpdates } = run({ a: medium('a') }, { a: { kind: 'skip' } });
    expect(matches.a).toMatchObject({ skipped: true, method: 'manual', confidence: 'none' });
    expect(matches.a?.target).toBeUndefined();
    expect(cacheUpdates).toEqual({ a: { t: '', s: 0, m: 'manual', at: NOW } });
  });

  it('picks another track, with a default score of 1', () => {
    const { matches, cacheUpdates } = run(
      { a: notFound('a'), b: medium('b') },
      { a: { kind: 'pick', track: tr('P') }, b: { kind: 'pick', track: tr('Q'), score: 0.6 } },
    );
    expect(matches.a).toMatchObject({
      target: tr('P'),
      score: 1,
      method: 'manual',
      confidence: 'high',
      skipped: false,
    });
    expect(matches.a?.reason).toBeUndefined();
    expect(cacheUpdates).toEqual({
      a: { t: 'P', s: 1, m: 'manual', at: NOW },
      b: { t: 'Q', s: 0.6, m: 'manual', at: NOW },
    });
  });

  it('leaves undecided results untouched', () => {
    const input = { a: medium('a'), b: notFound('b') };
    const { matches, cacheUpdates } = run(input, {});
    expect(matches).toEqual(input);
    expect(matches).not.toBe(input);
    expect(cacheUpdates).toEqual({});
  });
});
