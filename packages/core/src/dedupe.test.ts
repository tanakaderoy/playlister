import { describe, expect, it } from 'vitest';
import {
  dedupeSource,
  findTargetDuplicates,
  identityKey,
  recordingLookup,
  softKey,
} from './dedupe';
import type { PlaylistEntry, Track } from './model';

function track(id: string, overrides: Partial<Track> = {}): Track {
  return {
    id,
    provider: 'spotify',
    title: `Song ${id}`,
    artists: ['Artist'],
    durationMs: 200_000,
    playable: true,
    ...overrides,
  };
}

const entry = (t: Track, position: number, entryId?: string): PlaylistEntry => ({
  track: t,
  position,
  ...(entryId === undefined ? {} : { entryId }),
});

const positions = (entries: PlaylistEntry[]): number[] => entries.map((e) => e.position);

describe('recordingLookup', () => {
  const song = track('a', { title: 'Mnike', artists: ['Tyler ICU', 'DJ Maphorisa'], isrc: 'ZA1' });
  const has = recordingLookup([song]);

  it.each<[string, Partial<Track>]>([
    ['the ISRC', { isrc: 'ZA1', title: 'Other', durationMs: 1000 }],
    ['title, artists and length', { isrc: 'ZA2' }],
    ['a length within 3 s', { isrc: undefined, durationMs: 203_000 }],
    ['artists in another order', { artists: ['DJ Maphorisa', 'Tyler ICU'], isrc: 'ZA2' }],
    [
      'a featured artist named in the title',
      { title: 'Mnike (feat. DJ Maphorisa)', artists: ['Tyler ICU'], isrc: 'ZA2' },
    ],
    [
      'the format of another service',
      { provider: 'apple-music', artists: ['Tyler ICU & DJ Maphorisa'], isrc: undefined },
    ],
  ])('finds another release by %s', (_, over) => {
    expect(has({ ...song, id: 'b', ...over })).toBe(true);
  });

  it.each<[string, Partial<Track>]>([
    ['a remix', { title: 'Mnike (Club Mix)' }],
    ['a live version', { title: 'Mnike (Live)' }],
    ['another length', { durationMs: 203_001 }],
    ['an unknown length', { durationMs: undefined }],
    ['another artist', { artists: ['Tyler ICU'] }],
    ['a cached match without a title', { title: '', artists: ['Unknown Artist'] }],
  ])('does not mix up %s', (_, over) => {
    expect(has({ ...song, id: 'b', isrc: undefined, ...over })).toBe(false);
  });

  it('ignores unplayable tracks', () => {
    expect(recordingLookup([{ ...song, playable: false }])(song)).toBe(false);
  });
});

describe('identityKey', () => {
  it('uses the ISRC when present', () => {
    expect(identityKey(track('a', { isrc: 'USABC1234567' }))).toBe('isrc:USABC1234567');
  });

  it('falls back to provider and id when the ISRC is missing or empty', () => {
    expect(identityKey(track('a'))).toBe('id:spotify:a');
    expect(identityKey(track('a', { isrc: '' }))).toBe('id:spotify:a');
    expect(identityKey(track('a', { provider: 'youtube-music' }))).toBe('id:youtube-music:a');
  });
});

describe('softKey', () => {
  it('joins the core title, primary artist and duration bucket', () => {
    const t = track('a', {
      title: 'Héllo - Remastered 2011',
      artists: ['The Band', 'Guest'],
      durationMs: 201_000,
    });
    expect(softKey(t)).toBe('hello|band||67');
  });

  it('includes the featured artists, sorted', () => {
    const t = track('a', { title: 'Hello (feat. Zed & Amy)' });
    expect(softKey(t)).toBe('hello|artist|amy,zed|67');
  });

  it('uses 0 for a missing duration and nothing for a missing artist', () => {
    const t = track('a', { title: 'Hello', artists: [] });
    delete t.durationMs;
    expect(softKey(t)).toBe('hello|||0');
  });
});

describe('dedupeSource', () => {
  it('keeps first occurrences and sets unplayable tracks aside', () => {
    const a = track('a');
    const b = track('b', { isrc: 'USABC1234567' });
    const c = track('c', { playable: false, artists: ['Unknown Artist'] });
    const reissue = track('b2', { isrc: 'USABC1234567' });
    expect(dedupeSource([a, b, a, c, reissue])).toEqual({
      unique: [a, b],
      unplayable: [c],
      dropped: 2,
    });
  });

  it('lists every unsearchable occurrence in order without counting it as dropped', () => {
    const c = track('c', { playable: false, artists: ['Unknown Artist'] });
    const d = track('d', { playable: false, title: ' ' });
    expect(dedupeSource([d, c, d])).toEqual({ unique: [], unplayable: [d, c, d], dropped: 0 });
  });

  it('keeps a playable track that follows an unplayable one with the same ISRC', () => {
    const gone = track('a', { isrc: 'USABC1234567', playable: false });
    const here = track('b', { isrc: 'USABC1234567' });
    expect(dedupeSource([gone, here])).toEqual({ unique: [here], unplayable: [], dropped: 1 });
  });

  it('keeps the playable track that comes before an unplayable one with the same ISRC', () => {
    const here = track('a', { isrc: 'USABC1234567' });
    const gone = track('b', { isrc: 'USABC1234567', playable: false });
    expect(dedupeSource([here, gone])).toEqual({ unique: [here], unplayable: [], dropped: 1 });
  });

  it('keeps the playable track at its own place', () => {
    const gone = track('a', { isrc: 'USABC1234567', playable: false });
    const between = track('c');
    const here = track('b', { isrc: 'USABC1234567' });
    expect(dedupeSource([gone, between, here]).unique).toEqual([between, here]);
  });

  it.each([
    ['a title and an artist', {}, true],
    ['an ISRC only', { title: '', artists: ['Unknown Artist'], isrc: 'USABC1234567' }, true],
    ['no artist', { artists: ['Unknown Artist'] }, false],
    ['no title', { title: '' }, false],
  ])('looks for an unplayable track with %s: %s', (_, extra, searched) => {
    const gone = track('local:0', { ...extra, playable: false });
    expect(dedupeSource([gone]).unique).toEqual(searched ? [gone] : []);
    expect(dedupeSource([gone]).unplayable).toEqual(searched ? [] : [gone]);
  });

  it('keeps tracks without ISRC that differ only by id', () => {
    const tracks = [track('a', { title: 'Same' }), track('b', { title: 'Same' })];
    expect(dedupeSource(tracks).unique).toEqual(tracks);
  });

  it('handles empty input', () => {
    expect(dedupeSource([])).toEqual({ unique: [], unplayable: [], dropped: 0 });
  });
});

describe('findTargetDuplicates', () => {
  const a = track('a');
  const b = track('b');
  const c = track('c');

  it.each([false, true])('returns the extra occurrences (soft: %s)', (soft) => {
    const entries = [a, b, a, c, b, a].map((t, i) => entry(t, i));
    expect(findTargetDuplicates(entries, { soft })).toEqual([entries[2], entries[4], entries[5]]);
  });

  it('keeps the lowest position of unsorted input and leaves the input alone', () => {
    const entries = [entry(a, 5), entry(b, 4), entry(a, 0), entry(b, 1), entry(a, 2)];
    const before = [...entries];
    expect(positions(findTargetDuplicates(entries, { soft: false }))).toEqual([2, 4, 5]);
    expect(entries).toEqual(before);
  });

  it('matches different ids with the same song only when soft', () => {
    const entries = [
      entry(track('x', { title: 'Same' }), 0),
      entry(track('y', { title: 'Same' }), 1),
    ];
    expect(findTargetDuplicates(entries, { soft: false })).toEqual([]);
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([entries[1]]);
  });

  it('matches equal ISRCs only when soft, whatever the titles', () => {
    const entries = [
      entry(track('x', { isrc: 'USABC1234567' }), 0),
      entry(track('y', { isrc: 'USABC1234567' }), 1),
    ];
    expect(findTargetDuplicates(entries, { soft: false })).toEqual([]);
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([entries[1]]);
  });

  it('reports each extra once across the passes, sorted by position', () => {
    const first = track('x', { title: 'One', isrc: 'USABC1234567' });
    const sameIsrc = track('y', { title: 'Two', isrc: 'USABC1234567' });
    const sameSong = track('z', { title: 'One' });
    const entries = [first, sameSong, sameIsrc, first].map((t, i) => entry(t, i));
    expect(positions(findTargetDuplicates(entries, { soft: true }))).toEqual([1, 2, 3]);
  });

  it.each([
    'Song (Live)',
    'Song - Live',
    'Song (Acoustic)',
    'Song [Someone Remix]',
    'Song - Instrumental',
    'Song (Sped Up)',
  ])('does not treat "%s" as a duplicate of "Song"', (title) => {
    const entries = [entry(track('x', { title: 'Song' }), 0), entry(track('y', { title }), 1)];
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([]);
  });

  it.each([
    ['Song (Part 1)', 'Song (Part 2)'],
    ['Song (Pt. I)', 'Song (Pt. II)'],
    ['Song', 'Song (Reprise)'],
    ['Song', 'Song (Interlude)'],
    ['Song', "Song (Taylor's Version)"],
    ['Song', 'Song (VIP Mix)'],
    ['Song', 'Song (Club Mix)'],
    ['Song', 'Song (Remixed)'],
    ['Song (feat. A)', 'Song (feat. B)'],
    ['Song', 'Song (feat. A)'],
  ])('does not soft-match "%s" with "%s"', (left, right) => {
    const entries = [entry(track('x', { title: left }), 0), entry(track('y', { title: right }), 1)];
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([]);
  });

  it('keeps YouTube parts apart', () => {
    const video = (id: string, part: number) =>
      track(id, { provider: 'youtube-music', title: `Artist - Song (Part ${part})` });
    const entries = [entry(video('x', 1), 0), entry(video('y', 2), 1)];
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([]);
  });

  it.each(['Song (Clean)', 'Song (Explicit)', 'Song - Radio Edit', 'Song (Remastered 2011)'])(
    'soft-matches "%s" with "Song"',
    (title) => {
      const entries = [entry(track('x', { title: 'Song' }), 0), entry(track('y', { title }), 1)];
      expect(findTargetDuplicates(entries, { soft: true })).toEqual([entries[1]]);
    },
  );

  it.each([{ title: 'Same' }, { isrc: 'USABC1234567' }])(
    'never soft-matches an unplayable entry (%o)',
    (shared) => {
      const gone = track('x', { ...shared, playable: false });
      const here = track('y', shared);
      const alsoGone = track('z', { ...shared, playable: false });
      const entries = [gone, here, alsoGone].map((t, i) => entry(t, i));
      expect(findTargetDuplicates(entries, { soft: true })).toEqual([]);
    },
  );

  it('still removes a repeated id when the entries are unplayable', () => {
    const gone = track('x', { playable: false });
    const entries = [entry(gone, 0), entry(gone, 1)];
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([entries[1]]);
  });

  it.each([undefined, 0])('does not soft-match entries with duration %s', (durationMs) => {
    const entries = ['x', 'y'].map((id, i) => {
      const t = track(id, { title: 'Same' });
      if (durationMs === undefined) delete t.durationMs;
      else t.durationMs = durationMs;
      return entry(t, i);
    });
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([]);
  });

  it.each([false, true])('never treats empty ids as duplicates (soft: %s)', (soft) => {
    const entries = ['One', 'Two', 'Three'].map((title, i) => entry(track('', { title }), i));
    expect(findTargetDuplicates(entries, { soft })).toEqual([]);
  });

  it('does not soft-match a clearly different duration or primary artist', () => {
    const entries = [
      entry(track('x', { title: 'Song' }), 0),
      entry(track('y', { title: 'Song', durationMs: 260_000 }), 1),
      entry(track('z', { title: 'Song', artists: ['Other'] }), 2),
    ];
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([]);
  });

  it('does not soft-match a missing duration with a known one', () => {
    const unknown = track('y', { title: 'Song' });
    delete unknown.durationMs;
    const entries = [entry(track('x', { title: 'Song' }), 0), entry(unknown, 1)];
    expect(findTargetDuplicates(entries, { soft: true })).toEqual([]);
  });

  it('preserves the YouTube entryId of each extra occurrence', () => {
    const video = track('v', { provider: 'youtube-music' });
    const entries = [entry(video, 0, 'set-0'), entry(video, 1, 'set-1'), entry(video, 2, 'set-2')];
    expect(findTargetDuplicates(entries, { soft: false }).map((e) => e.entryId)).toEqual([
      'set-1',
      'set-2',
    ]);
  });

  it.each([false, true])('handles empty input (soft: %s)', (soft) => {
    expect(findTargetDuplicates([], { soft })).toEqual([]);
  });
});
