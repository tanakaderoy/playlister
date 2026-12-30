import { describe, expect, it } from 'vitest';
import type { MatchResult } from '../match/types';
import type { Track } from '../model';
import { type NotFoundRow, notFoundRows, slugify, toNotFoundCsv, toNotFoundText } from './export';
import type { SyncJob } from './types';

const track = (id: string, extra: Partial<Track> = {}): Track => ({
  id,
  provider: 'spotify',
  title: `Title ${id}`,
  artists: ['Artist'],
  playable: true,
  ...extra,
});

const match = (source: Track, extra: Partial<MatchResult> = {}): MatchResult => ({
  sourceTrackId: source.id,
  source,
  score: 0,
  method: 'fuzzy',
  confidence: 'none',
  candidates: [],
  ...extra,
});

describe('notFoundRows', () => {
  it('lists unmatched tracks in source order with their reason', () => {
    const a = track('a', {
      artists: ['One', 'Two'],
      album: 'Album',
      durationMs: 1000,
      isrc: 'USABC1234567',
      url: 'https://example.com/a',
    });
    const b = track('b');
    const c = track('c');
    const job = {
      sourceTracks: [a, b, c],
      plan: {
        unmatched: [
          match(c, { reason: 'unplayable' }),
          match(b, { skipped: true }),
          match(a, { reason: 'not_found' }),
        ],
      },
    } as SyncJob;

    const rows = notFoundRows(job);
    expect(rows.map((r) => [r.title, r.reason])).toEqual([
      ['Title a', 'not_found'],
      ['Title b', 'skipped'],
      ['Title c', 'unavailable'],
    ]);
    expect(rows[0]).toEqual({
      title: 'Title a',
      artist: 'One, Two',
      album: 'Album',
      durationMs: 1000,
      isrc: 'USABC1234567',
      sourceUrl: 'https://example.com/a',
      reason: 'not_found',
    });
  });

  it('tells a local file from an unavailable track', () => {
    const file = track('local:3', { playable: false });
    const gone = track('g', { playable: false });
    const job = {
      sourceTracks: [file, gone],
      plan: {
        unmatched: [match(file, { reason: 'unplayable' }), match(gone, { reason: 'unplayable' })],
      },
    } as SyncJob;

    const rows = notFoundRows(job);
    expect(rows.map((r) => r.reason)).toEqual(['local_file', 'unavailable']);
    expect(toNotFoundCsv(rows)).toContain(',local_file\n');
  });

  it('is empty without a plan', () => {
    expect(notFoundRows({ sourceTracks: [] as Track[] } as SyncJob)).toEqual([]);
  });
});

const rows: NotFoundRow[] = [
  { title: 'Hello, "World"', artist: 'A, B', durationMs: 1000, reason: 'not_found' },
  { title: 'Two\nLines', artist: 'C', reason: 'skipped' },
];

describe('toNotFoundText', () => {
  it('writes one "artist – title" line per row with an en dash', () => {
    expect(
      toNotFoundText([
        { title: 'Song', artist: 'Band', reason: 'not_found' },
        { title: 'Other', artist: 'Singer', reason: 'skipped' },
      ]),
    ).toBe('Band \u2013 Song\nSinger \u2013 Other');
  });
});

describe('toNotFoundCsv', () => {
  it('quotes per RFC 4180 and ends with a newline', () => {
    expect(toNotFoundCsv(rows)).toBe(
      'title,artist,album,durationMs,isrc,sourceUrl,reason\n' +
        '"Hello, ""World""","A, B",,1000,,,not_found\n' +
        '"Two\nLines",C,,,,,skipped\n',
    );
  });

  it('keeps spreadsheets from running a title as a formula', () => {
    const csv = toNotFoundCsv([{ title: '=1+1', artist: '@x', reason: 'not_found' }]);
    expect(csv.split('\n')[1]).toBe("'=1+1,'@x,,,,,not_found");
  });

  it('is only the header when there are no rows', () => {
    expect(toNotFoundCsv([])).toBe('title,artist,album,durationMs,isrc,sourceUrl,reason\n');
  });
});

describe('slugify', () => {
  it.each([
    ['Late Night Jazz!', 'late-night-jazz'],
    ['Café & Bar', 'cafe-and-bar'],
    ['Don’t Stop', 'dont-stop'],
    ['!!!', 'playlist'],
    ['a'.repeat(80), 'a'.repeat(60)],
  ])('%s -> %s', (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });
});
