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

describe('scoreCandidate guards', () => {
  const score = (source: Partial<Track>, candidate: Partial<Track>) => {
    const result = scoreCandidate(track(source), track(candidate));
    return { ...result, confidence: confidenceFor(result.score, result.method) };
  };

  it.each([
    ['Stay', 'Stay With Me'],
    ['Home', 'Take Me Home Tonight'],
    ['Love', 'Love Story'],
  ])('does not treat %s as %s on a shared word', (a, b) => {
    const result = score({ title: a }, { title: b });
    expect(result.title).toBeLessThan(0.6);
    expect(result.confidence).toBe('none');
  });

  it('still uses the word sets for close multi-word titles', () => {
    expect(score({ title: 'Time After Time Again' }, { title: 'Again Time After' }).title).toBe(
      0.95,
    );
  });

  it.each([
    ['Exchange', 'Exchange Pt. 2'],
    ['Song (Part 1)', 'Song (Part 2)'],
  ])('rejects %s against %s', (a, b) => {
    const result = score({ title: a }, { title: b });
    expect(result.penalty).toBe(-0.35);
    expect(result.confidence).toBe('none');
  });

  it('reads roman and arabic part numbers as equal', () => {
    const result = score({ title: 'Exchange, Pt. II' }, { title: 'Exchange (Part 2)' });
    expect(result.penalty).toBe(0);
    // Not `high`: the titles themselves still differ by the part wording.
    expect(result.confidence).toBe('medium');
  });

  it.each([
    ['Love Story', "Love Story (Taylor's Version)"],
    ['Hello', 'Hello - From the Vault'],
    ['Song - Morning', 'Song - Night'],
  ])('flags %s against %s for review', (a, b) => {
    expect(score({ title: a }, { title: b }).confidence).toBe('medium');
    expect(score({ title: b }, { title: a }).confidence).toBe('medium');
  });

  it.each([
    [
      'Sunflower - Spider-Man: Into the Spider-Verse',
      'Sunflower (Spider-Man: Into the Spider-Verse)',
    ],
    ['Africa - 2019 Mix', 'Africa'],
  ])('accepts %s as %s', (a, b) => {
    expect(score({ title: a }, { title: b }).confidence).toBe('high');
  });

  it('applies the version penalty once', () => {
    expect(score({ title: 'Song' }, { title: 'Song (Live) Part 2' }).penalty).toBe(-0.35);
  });

  it('rejects a same-title cover of the same length', () => {
    const result = score(
      { title: 'Hallelujah', artists: ['Jeff Buckley'] },
      { title: 'Hallelujah', artists: ['Leonard Cohen'] },
    );
    expect(result.score).toBeLessThan(THRESHOLDS.medium);
    expect(result.confidence).toBe('none');
  });

  it('keeps an ISRC match whatever the artist', () => {
    const isrc = 'GBARL9300135';
    expect(score({ isrc }, { isrc, artists: ['Someone'] }).confidence).toBe('exact');
  });

  it.each(['Remix', 'Edit'])('flags a different %s for review', (kind) => {
    const result = score({ title: `Song - A ${kind}` }, { title: `Song - B ${kind}` });
    expect(result.confidence).toBe('medium');
  });

  it('accepts the same remix', () => {
    expect(score({ title: 'Song - A Remix' }, { title: 'Song (A Remix)' }).confidence).toBe('high');
  });
});

describe('scoreCandidate artist names', () => {
  it.each([
    ['Earth, Wind & Fire', ['Earth', 'Wind', 'Fire']],
    ['Simon & Garfunkel', ['Simon', 'Garfunkel']],
    ['Florence + The Machine', ['Florence', 'The Machine']],
  ])('matches %s however it is split', (whole, parts) => {
    const single = track({ artists: [whole] });
    const split = track({ provider: 'apple-music', artists: parts });
    expect(scoreCandidate(single, split).artist).toBe(1);
    expect(scoreCandidate(split, single).artist).toBe(1);
  });

  it.each([['Earth, Wind & Fire'], ['Simon & Garfunkel']])(
    'still rejects an unrelated cover of %s',
    (artist) => {
      const source = track({ artists: [artist] });
      const cover = track({ artists: ['Pentatonix'] });
      for (const result of [scoreCandidate(source, cover), scoreCandidate(cover, source)]) {
        expect(confidenceFor(result.score, result.method)).toBe('none');
      }
    },
  );
});

describe('scoreCandidate with artists that are only alike', () => {
  const source = track({
    title: 'Mthande (feat. Riky Rick, Sha Sha)',
    artists: ['Mas Musiq', 'DJ Maphorisa', 'Kabza De Small', 'Riky Rick', 'Sha Sha'],
    durationMs: 377000,
  });
  const other = (durationMs: number) =>
    scoreCandidate(
      source,
      track({ title: 'Mthande', artists: ['Mash-Ken', 'TA Bisto', 'IV Musiq'], durationMs }),
    ).score;

  it('rejects another song of the same name and another length', () => {
    expect(confidenceFor(other(263000), 'fuzzy')).toBe('none');
  });

  it('asks about one of the same length', () => {
    expect(confidenceFor(other(377000), 'fuzzy')).toBe('medium');
  });

  it('still offers another length by the same artist', () => {
    const edit = track({ title: 'Mthande', artists: ['Mas Musiq'], durationMs: 263000 });
    expect(confidenceFor(scoreCandidate(source, edit).score, 'fuzzy')).toBe('medium');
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
