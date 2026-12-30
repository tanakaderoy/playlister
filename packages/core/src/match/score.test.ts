import { describe, expect, it } from 'vitest';
import type { Track } from '../model';
import { confidenceFor, durationScore, scoreCandidate, THRESHOLDS, tokenSet } from './score';

const track = (overrides: Partial<Track> = {}): Track => ({
  id: 'id',
  provider: 'spotify',
  title: 'Song',
  artists: ['Artist'],
  durationMs: 200000,
  playable: true,
  ...overrides,
});

describe('tokenSet', () => {
  it('divides the shared words by the smaller set', () => {
    expect(tokenSet('one two', 'two one three')).toBe(1);
    expect(tokenSet('one two', 'two three')).toBe(0.5);
  });

  it('is 0 when either side is empty', () => {
    expect(tokenSet('', 'one')).toBe(0);
    expect(tokenSet('one', '  ')).toBe(0);
  });
});

describe('durationScore', () => {
  it.each([
    [201500, 1],
    [204000, 0.8],
    [209000, 0.5],
    [219000, 0.2],
    [260000, 0],
  ])('scores 200000 against %i as %f', (other, expected) => {
    expect(durationScore(200000, other)).toBe(expected);
    expect(durationScore(other, 200000)).toBe(expected);
  });

  it('is neutral when either side is unknown', () => {
    expect(durationScore(undefined, 200000)).toBe(0.5);
    expect(durationScore(200000, undefined)).toBe(0.5);
  });
});

describe('scoreCandidate', () => {
  it('short-circuits on an identical ISRC', () => {
    const result = scoreCandidate(
      track({ isrc: 'GBARL9300135' }),
      track({ title: 'Other', artists: ['Someone'], isrc: 'GBARL9300135' }),
    );
    expect(result).toEqual({
      score: 1,
      method: 'isrc',
      title: 1,
      artist: 1,
      duration: 1,
      penalty: 0,
    });
    expect(confidenceFor(result.score, result.method)).toBe('exact');
  });

  it('falls back to fuzzy scoring when the ISRCs differ', () => {
    const result = scoreCandidate(track({ isrc: 'GBARL9300135' }), track({ isrc: 'USRC17607839' }));
    expect(result.method).toBe('fuzzy');
    expect(result.score).toBe(1);
  });

  it('penalizes a different version', () => {
    const result = scoreCandidate(track(), track({ title: 'Song (Live)' }));
    expect(result.penalty).toBe(-0.35);
    expect(result.score).toBeLessThan(THRESHOLDS.medium);
    expect(confidenceFor(result.score, result.method)).toBe('none');
  });

  it('accepts an official music video upload', () => {
    const title = 'Never Gonna Give You Up';
    const result = scoreCandidate(
      track({ title, artists: ['Rick Astley'], durationMs: 213000 }),
      track({
        provider: 'youtube-music',
        title: `Rick Astley - ${title} (Official Music Video)`,
        artists: ['Rick Astley'],
        durationMs: 213000,
        ytKind: 'video',
      }),
    );
    expect(result.score).toBeGreaterThanOrEqual(THRESHOLDS.high);
  });

  it('gives a YouTube song a small bonus', () => {
    const candidate = (ytKind: 'song' | 'video') =>
      track({ provider: 'youtube-music', durationMs: 215000, ytKind });
    const song = scoreCandidate(track(), candidate('song')).score;
    const video = scoreCandidate(track(), candidate('video')).score;
    expect(song - video).toBeCloseTo(0.03);
  });

  it('counts featured artists from the candidate title', () => {
    const result = scoreCandidate(
      track({ artists: ['Guest'] }),
      track({ title: 'Song (feat. Guest)', artists: ['Host'] }),
    );
    expect(result.artist).toBe(1);
  });
});

describe('confidenceFor', () => {
  it('uses the D2 thresholds', () => {
    expect(THRESHOLDS).toEqual({ high: 0.85, medium: 0.7 });
  });

  it.each([
    [0.85, 'high'],
    [0.849, 'medium'],
    [0.7, 'medium'],
    [0.699, 'none'],
  ])('maps %f to %s', (score, expected) => {
    expect(confidenceFor(score, 'fuzzy')).toBe(expected);
  });

  it('trusts ISRC and manual matches', () => {
    expect(confidenceFor(1, 'isrc')).toBe('exact');
    expect(confidenceFor(0.1, 'manual')).toBe('high');
  });
});
