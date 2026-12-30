import { describe, expect, it } from 'vitest';
import { chosenCandidate, diffFields, type MatchCandidate, reviewLabel } from './review';

const source = { artist: 'Miles Davis', durationMs: 337_000 };

describe('diffFields', () => {
  it('ignores a 3 s difference for the same artist', () => {
    expect(diffFields(source, { artist: 'Miles Davis', durationMs: 340_000 })).toEqual({
      artist: false,
      duration: false,
    });
  });

  it('ignores case and surrounding space in the artist', () => {
    expect(diffFields(source, { artist: '  miles davis ' }).artist).toBe(false);
  });

  it('flags a different artist', () => {
    expect(diffFields(source, { artist: 'Bill Evans' }).artist).toBe(true);
  });

  it.each([331_000, 343_000])('flags a 6 s difference (%i ms)', (durationMs) => {
    expect(diffFields(source, { artist: 'Miles Davis', durationMs }).duration).toBe(true);
  });

  it('allows exactly 5 s', () => {
    expect(diffFields(source, { artist: 'Miles Davis', durationMs: 342_000 }).duration).toBe(false);
  });

  it('does not flag an unknown duration', () => {
    expect(diffFields(source, { artist: 'Miles Davis' }).duration).toBe(false);
    expect(
      diffFields({ artist: 'Miles Davis' }, { artist: 'Miles Davis', durationMs: 1000 }).duration,
    ).toBe(false);
  });
});

describe('reviewLabel', () => {
  const track = { title: 'Blue in Green', artist: 'Miles Davis' };
  const candidate = { title: 'Blue in Green (Live)', artist: 'Miles Davis', confidence: 0.64 };

  it('reads the position, the source and the best match', () => {
    expect(reviewLabel(track, candidate, 3, 14)).toBe(
      'Track 3 of 14: Blue in Green by Miles Davis. Best match: Blue in Green (Live) by Miles Davis, 64 percent.',
    );
  });

  it('says when there is no match', () => {
    expect(reviewLabel(track, undefined, 3, 14)).toBe(
      'Track 3 of 14: Blue in Green by Miles Davis. No match found.',
    );
  });

  it('leaves out an incomplete position', () => {
    expect(reviewLabel(track, undefined, 3)).toBe('Blue in Green by Miles Davis. No match found.');
  });
});

describe('chosenCandidate', () => {
  const make = (id: string): MatchCandidate => ({ id, title: id, artist: 'a', confidence: 0.7 });
  const best = make('best');
  const other = make('other');

  it('takes the best candidate when accepted', () => {
    expect(chosenCandidate('accepted', best, [other])).toBe(best);
  });

  it('finds a picked candidate by id', () => {
    expect(chosenCandidate({ pickedId: 'other' }, best, [other])).toBe(other);
    expect(chosenCandidate({ pickedId: 'best' }, best)).toBe(best);
  });

  it('returns nothing for an unknown id', () => {
    expect(chosenCandidate({ pickedId: 'searched' }, best, [other])).toBeUndefined();
  });
});
