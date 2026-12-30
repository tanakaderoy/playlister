import { describe, expect, it } from 'vitest';
import type { ProviderId } from '../model';
import {
  dice,
  normalizeArtists,
  normalizePlaylistName,
  normalizeText,
  parseStrictTitle,
  parseTitle,
  type VersionTag,
} from './normalize';

interface Row {
  input: string;
  core: string;
  featured?: string[];
  tags?: VersionTag[];
  provider?: ProviderId;
  artists?: string[];
}

const yt = 'youtube-music';

const rows: Row[] = [
  { input: 'Song (feat. X) - 2011 Remaster', core: 'song', featured: ['x'] },
  { input: 'Song - Live at Wembley', core: 'song live at wembley', tags: ['live'] },
  { input: 'Song (Remix)', core: 'song remix', tags: ['remix'] },
  { input: 'Song', core: 'song' },
  { input: 'Song [Radio Edit]', core: 'song' },
  { input: 'Song (Edit)', core: 'song edit', tags: ['edit'] },
  { input: 'Song (Acoustic Version)', core: 'song acoustic version', tags: ['acoustic'] },
  { input: 'Song - Sped Up', core: 'song sped up', tags: ['sped up'] },
  { input: 'Song (with A & B)', core: 'song', featured: ['a', 'b'] },
  { input: 'Song ft. A, B', core: 'song', featured: ['a', 'b'] },
  { input: 'Song - Remastered 2009', core: 'song' },
  { input: 'Song (Deluxe Edition)', core: 'song' },
  { input: 'Song (From "Movie")', core: 'song' },
  { input: 'Café del Mar', core: 'cafe del mar' },
  { input: 'Don’t Stop Me Now', core: 'dont stop me now' },
  { input: 'Rock & Roll', core: 'rock and roll' },
  {
    input: 'Rick Astley - Never Gonna Give You Up (Official Music Video)',
    core: 'never gonna give you up',
    provider: yt,
    artists: ['Rick Astley'],
  },
  { input: 'Artist - Song (Official Video)', core: 'song', provider: yt, artists: ['Artist'] },
  { input: 'Song (Lyrics)', core: 'song', provider: yt },
  { input: 'Song | Official Audio', core: 'song', provider: yt },
  { input: 'Other - Song', core: 'other song', provider: yt, artists: ['Artist'] },
  { input: 'Song (Instrumental)', core: 'song instrumental', tags: ['instrumental'] },
  { input: 'Song (A Cappella)', core: 'song a cappella', tags: ['a cappella'] },
  { input: 'Song (Acapella)', core: 'song acapella', tags: ['a cappella'] },
  { input: 'Song (Piano Version)', core: 'song piano version', tags: ['piano version'] },
  { input: 'Song (Live) [Remastered]', core: 'song live', tags: ['live'] },

  { input: 'Song (Karaoke Version)', core: 'song karaoke version', tags: ['karaoke'] },
  { input: 'Song - Demo', core: 'song demo', tags: ['demo'] },
  { input: 'Song [Cover]', core: 'song cover', tags: ['cover'] },
  {
    input: 'Song (Slowed + Reverb)',
    core: 'song slowed and reverb',
    tags: ['slowed', 'reverb'],
  },
  { input: 'Song (Extended Mix)', core: 'song extended mix', tags: ['extended'] },
  { input: 'Song - Orchestral', core: 'song orchestral', tags: ['orchestral'] },
  { input: 'Song (MTV Unplugged)', core: 'song mtv unplugged', tags: ['unplugged'] },
  { input: 'Song - Radio Edit', core: 'song' },
  { input: 'Song - Single Version', core: 'song' },
  { input: 'Song (Album Version)', core: 'song' },
  { input: 'Song - Mono', core: 'song' },
  { input: 'Song [Stereo]', core: 'song' },
  { input: 'Song - Deluxe', core: 'song' },
  { input: 'Song - Bonus Track', core: 'song' },
  { input: 'Song [Explicit]', core: 'song' },
  { input: 'Song - Clean', core: 'song' },
  { input: 'Song (Original Mix)', core: 'song' },
  { input: 'Song - From "Movie"', core: 'song' },
  { input: 'Song - From the Movie Soundtrack', core: 'song' },
  { input: 'Song - Mono - Remastered', core: 'song' },
  { input: 'Song [ft. A and B]', core: 'song', featured: ['a', 'b'] },
  { input: 'Song featuring A x B', core: 'song', featured: ['a', 'b'] },
  { input: 'Song (Part 2)', core: 'song' },
  { input: 'Alive', core: 'alive' },
  { input: 'Credit', core: 'credit' },
  { input: 'Song [HD]', core: 'song', provider: yt },
  { input: 'Song (M/V)', core: 'song', provider: yt },
  { input: 'Song (Official Lyric Video) | 4K', core: 'song', provider: yt },
  { input: 'Song | Part 2', core: 'song part 2', provider: yt },
  { input: 'Artist – Song', core: 'song', provider: yt, artists: ['Artist'] },
  // Outside YouTube the dash starts a subtitle, never an artist prefix.
  { input: 'Artist - Song', core: 'artist', artists: ['Artist'] },
  { input: 'Stay With Me', core: 'stay with me' },
  { input: 'With or Without You', core: 'with or without you' },
  { input: 'Soft Rock', core: 'soft rock' },
  { input: 'Left Behind', core: 'left behind' },
  { input: 'Defeat the Purpose', core: 'defeat the purpose' },
  { input: 'Gift of Love', core: 'gift of love' },
  { input: 'Song ft. A - Live at X', core: 'song live at x', featured: ['a'], tags: ['live'] },
  { input: 'Song feat. A – Live', core: 'song live', featured: ['a'], tags: ['live'] },
  { input: 'Song featuring A — Demo', core: 'song demo', featured: ['a'], tags: ['demo'] },
  { input: 'Song ft. A (Remix)', core: 'song remix', featured: ['a'], tags: ['remix'] },
  { input: 'Song ft. A [Live]', core: 'song live', featured: ['a'], tags: ['live'] },
  { input: 'Song (Remix feat. A)', core: 'song remix', featured: ['a'], tags: ['remix'] },
  { input: 'Song feat. Jay-Z', core: 'song', featured: ['jay z'] },
  { input: '(Untitled)', core: 'untitled' },
  { input: '!!!', core: '!!!' },
  { input: 'がぎぐ', core: 'がぎぐ' },
  { input: 'Song - Remastered Version', core: 'song' },
  { input: 'Song - 2011 Remastered Version', core: 'song' },
  { input: 'Song (Remastered Version 2011)', core: 'song' },
];

describe('parseTitle', () => {
  it.each(rows)('$input', ({ input, core, featured = [], tags = [], provider, artists }) => {
    expect(parseTitle(input, artists ?? [], provider ?? 'spotify')).toEqual({
      core,
      featured,
      tags: new Set(tags),
      numbers: expect.any(Set),
      dropped: expect.any(String),
    });
  });

  it.each([
    [
      'Sunflower - Spider-Man: Into the Spider-Verse',
      'sunflower',
      'spider man into the spider verse',
    ],
    [
      'Sunflower (Spider-Man: Into the Spider-Verse)',
      'sunflower',
      'spider man into the spider verse',
    ],
    ['Hello - From the Vault', 'hello', 'from the vault'],
    ["Love Story (Taylor's Version)", 'love story', 'taylors version'],
    ['Song - One - Two', 'song', 'one two'],
    ['Africa - 2019 Mix', 'africa', ''],
    ['Africa (2019 Mix)', 'africa', ''],
    ['Song (feat. A) - Remastered 2011', 'song', ''],
    ['Song - Part 2', 'song part 2', ''],
    ['Song - Live at Wembley', 'song live at wembley', ''],
    ['Song (Live - Tokyo)', 'song live tokyo', ''],
    ['(Untitled)', 'untitled', ''],
    ['- Intro', 'intro', ''],
  ])('splits %s into core and dropped text', (input, core, dropped) => {
    expect(parseTitle(input, [], 'spotify')).toMatchObject({ core, dropped });
  });

  it.each([
    ['Coldplay - Yellow', '7clouds', 'coldplay yellow'],
    ['Coldplay - Yellow (Lyrics)', '7clouds', 'coldplay yellow'],
    ['Coldplay - Yellow', 'Coldplay', 'yellow'],
    ['Coldplay - Yellow - From the Vault', 'Coldplay', 'yellow'],
  ])('keeps the title of the YouTube upload %s by %s', (input, uploader, core) => {
    expect(parseTitle(input, [uploader], 'youtube-music').core).toBe(core);
  });

  it('leaves subtitles in the strict core', () => {
    expect(parseStrictTitle('Hello - From the Vault', [], 'spotify').core).toBe(
      'hello from the vault',
    );
  });

  it.each([
    ['Exchange Pt. 2', ['2']],
    ['Song (Part 1)', ['1']],
    ['Song, Pt. II', ['2']],
    ['Song [Vol. IV]', ['4']],
    ['Song Chapter x', ['10']],
    ['Mambo No. 05', ['5']],
    ['22', ['22']],
    ['Song (2019)', []],
    ['Song - 2011 Remaster', []],
    ['Song (Remastered 2011)', []],
    ['Song (feat. 21 Savage)', []],
    ['I V X', []],
  ])('reads the numbers of %s', (input, expected) => {
    expect(parseTitle(input, [], 'spotify').numbers).toEqual(new Set(expected));
  });
});

describe('normalizeText', () => {
  it.each(rows)('is idempotent for $input', ({ input }) => {
    const once = normalizeText(input);
    expect(normalizeText(once)).toBe(once);
  });

  it.each([
    ['  Beyoncé  ', 'beyonce'],
    ['A+B', 'a and b'],
    ["Rock `n‘ Roll's", 'rock n rolls'],
    ['!!!', ''],
    ['が', 'が'],
    ['か', 'か'],
    ['か\u3099', 'が'],
    ['Май', 'май'],
    ['Ά Café', 'α cafe'],
    ['हिन्दी गीत', 'हिन्दी गीत'],
    ['한글', '한글'],
    ['Love ❤️', 'love'],
  ])('%s', (input, expected) => {
    expect(normalizeText(input)).toBe(expected);
  });
});

describe('normalizeArtists', () => {
  it.each<[string[], ProviderId, string[]]>([
    [['Artist - Topic'], yt, ['artist']],
    [['The Beatles'], 'spotify', ['beatles']],
    [['A & B', 'A'], 'spotify', ['a', 'b']],
    [['ArtistVEVO'], yt, ['artist']],
    [['Artist Official'], yt, ['artist']],
    [['A, B and C x D feat. E ft. F'], 'spotify', ['a', 'b', 'c', 'd', 'e', 'f']],
    [['!!!'], 'spotify', []],
  ])('%j (%s)', (input, provider, expected) => {
    expect(normalizeArtists(input, provider)).toEqual(expected);
  });
});

describe('normalizePlaylistName', () => {
  it('normalizes like text', () => {
    expect(normalizePlaylistName('Road  Trip!')).toBe('road trip');
  });

  it('keeps emoji-only names apart', () => {
    expect(normalizePlaylistName(' 🔥 ')).toBe('🔥');
    expect(normalizePlaylistName('🔥')).not.toBe(normalizePlaylistName('💧'));
  });
});

describe('dice', () => {
  it('scores shared bigrams', () => {
    expect(dice('night', 'nacht')).toBeCloseTo(0.25, 2);
  });

  it.each([
    ['a', 'a', 1],
    ['a', 'b', 0],
    ['a', 'ab', 0],
    ['', '', 0],
    ['song', 'song', 1],
  ])('dice(%j, %j) = %d', (a, b, expected) => {
    expect(dice(a, b)).toBe(expected);
  });
});
