import type { ProviderId } from '../model';

export type VersionTag =
  | 'live'
  | 'remix'
  | 'acoustic'
  | 'instrumental'
  | 'karaoke'
  | 'demo'
  | 'cover'
  | 'sped up'
  | 'slowed'
  | 'reverb'
  | 'extended'
  | 'a cappella'
  | 'orchestral'
  | 'piano version'
  | 'unplugged'
  | 'edit';

export interface ParsedTitle {
  core: string;
  featured: string[];
  tags: Set<VersionTag>;
  /** Part, volume and other numbers, as digit strings. */
  numbers: Set<string>;
}

export function normalizeText(s: string): string {
  return (
    s
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .normalize('NFC')
      .toLowerCase()
      .replace(/[&+]/g, ' and ')
      .replace(/[’‘`]/g, "'")
      .replace(/'/g, '')
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
      // A mark with no letter or number to sit on (e.g. an emoji variation selector).
      .replace(/(?<![\p{L}\p{N}]\p{M}*)\p{M}+/gu, '')
      .replace(/ +/g, ' ')
      .trim()
  );
}

/** Matches `source` only when it is not part of a longer word. */
const word = (source: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, 'iu');

const TAG_PATTERNS: ReadonlyArray<readonly [VersionTag, RegExp]> = [
  ['live', word('live')],
  ['remix', word('remix')],
  ['acoustic', word('acoustic')],
  ['instrumental', word('instrumental')],
  ['karaoke', word('karaoke')],
  ['demo', word('demo')],
  ['cover', word('cover')],
  ['sped up', word('sped\\s+up')],
  ['slowed', word('slowed')],
  ['reverb', word('reverb')],
  ['extended', word('extended')],
  ['a cappella', word('a\\s+cappella|acapella')],
  ['orchestral', word('orchestral')],
  ['piano version', word('piano\\s+version')],
  ['unplugged', word('unplugged')],
  // "radio edit" is a neutral suffix, not a version.
  ['edit', word('(?<!radio\\s+)edit')],
];

function findTags(s: string): Set<VersionTag> {
  return new Set(TAG_PATTERNS.filter(([, pattern]) => pattern.test(s)).map(([tag]) => tag));
}

const NOISE = [
  'official\\s+(?:music\\s+)?video',
  'official\\s+audio',
  'official\\s+lyric\\s+video',
  'lyrics?',
  'audio',
  'video',
  'visualizer',
  'hd',
  'hq',
  '4k',
  'mv',
  'm/v',
].join('|');

/** A bracketed segment made up of nothing but noise terms. */
const BRACKETED_NOISE = new RegExp(
  `[(\\[]\\s*(?:(?:${NOISE})(?![\\p{L}\\p{N}])\\s*)+[)\\]]`,
  'giu',
);
const NOISE_WORD = word(NOISE);

function cleanYouTubeTitle(rawTitle: string, artists: string[]): string {
  let title = rawTitle;
  const [, left, right] = /^(.+?)\s[-–—]\s(.+)$/.exec(title) ?? [];
  if (left !== undefined && right !== undefined) {
    const prefix = normalizeText(left);
    if (artists.some((artist) => dice(prefix, normalizeText(artist)) >= 0.8)) title = right;
  }
  title = title.replace(BRACKETED_NOISE, ' ');
  const segments = title.split('|');
  const noiseAt = segments.findIndex((segment, i) => i > 0 && NOISE_WORD.test(segment));
  return noiseAt === -1 ? title : segments.slice(0, noiseAt).join('|');
}

/** `(feat. X)`, `[with X]`: the only forms in which `with` introduces a credit. */
const BRACKETED_FEATURED = /[([]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]?/.source;
/** `feat. X`: the credit ends at a dash separator or a bracket. */
const TRAILING_FEATURED =
  /(?<![\p{L}\p{N}])(?:feat\.?|ft\.?|featuring)\s+((?:(?!\s+[-–—]\s)[^()[\]])+)/u.source;
const FEATURED = new RegExp(`\\s*(?:${BRACKETED_FEATURED}|${TRAILING_FEATURED})`, 'iu');
const FEATURED_SEPARATOR = /,| & | and | x /i;

function extractFeatured(rawTitle: string): { title: string; featured: string[] } {
  let title = rawTitle;
  const featured: string[] = [];
  for (let match = FEATURED.exec(title); match; match = FEATURED.exec(title)) {
    const names = (match[1] ?? match[2] ?? '').split(FEATURED_SEPARATOR).map(normalizeText);
    featured.push(...names.filter(Boolean));
    title = title.slice(0, match.index) + title.slice(match.index + match[0].length);
  }
  return { title, featured };
}

const NEUTRAL = [
  'remaster(?:ed)?(?: \\d{4})?',
  '\\d{4} remaster(?:ed)?',
  '(?:\\d{4} )?remastered version(?: \\d{4})?',
  'radio edit',
  'single version',
  'album version',
  'mono',
  'stereo',
  'deluxe(?: edition)?',
  'bonus track',
  'explicit',
  'clean',
  'original mix',
  'from "[^"]*"',
  'from the [^()\\[\\]]*? soundtrack',
].join('|');

const BRACKETED_NEUTRAL = new RegExp(`[(\\[]\\s*(?:${NEUTRAL})\\s*[)\\]]`, 'gi');
/** ` - <suffix>`, ending the title or followed by another suffix or bracket. */
const DASHED_NEUTRAL = new RegExp(
  `\\s+[-–—]\\s+(?:${NEUTRAL})(?=\\s*$|\\s*[(\\[]|\\s+[-–—]\\s)`,
  'gi',
);
const BRACKETED = /\([^()[\]]*\)|\[[^()[\]]*\]/g;

const PART_WORDS = new Set(['part', 'pt', 'vol', 'volume', 'chapter']);
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];

/** Every digit word outside brackets; inside them only a number that follows "part" and the like. */
function findNumbers(title: string): Set<string> {
  const numbers = new Set<string>();
  const collect = (segment: string, bracketed: boolean) => {
    const words = normalizeText(segment).split(' ');
    words.forEach((current, i) => {
      const afterPart = PART_WORDS.has(words[i - 1] ?? '');
      const roman = afterPart ? ROMAN.indexOf(current) + 1 : 0;
      if (roman > 0) numbers.add(String(roman));
      else if (/^\d+$/.test(current) && (afterPart || !bracketed)) {
        numbers.add(String(Number(current)));
      }
    });
  };
  for (const segment of title.match(BRACKETED) ?? []) collect(segment, true);
  collect(title.replace(BRACKETED, ' '), false);
  return numbers;
}

export function parseTitle(rawTitle: string, artists: string[], provider: ProviderId): ParsedTitle {
  const cleaned = provider === 'youtube-music' ? cleanYouTubeTitle(rawTitle, artists) : rawTitle;
  const { title, featured } = extractFeatured(cleaned);
  const tags = findTags(title);
  const neutral = title.replace(BRACKETED_NEUTRAL, ' ').replace(DASHED_NEUTRAL, '');
  const stripped = neutral.replace(BRACKETED, (segment) =>
    findTags(segment).size > 0 ? segment : ' ',
  );
  // A non-empty title never yields an empty core.
  const core = normalizeText(stripped) || normalizeText(rawTitle) || rawTitle.trim().toLowerCase();
  return { core, featured, tags, numbers: findNumbers(neutral) };
}

const ARTIST_SEPARATOR = /,| & | and | x | feat\. | ft\. /i;

export function normalizeArtists(artists: string[], provider: ProviderId): string[] {
  const names = artists
    .flatMap((entry) => entry.split(ARTIST_SEPARATOR))
    .map((part) => {
      let name = part.trim();
      if (provider === 'youtube-music') {
        name = name
          .replace(/ - Topic$/i, '')
          .replace(/vevo$/i, '')
          .replace(/(?<![\p{L}\p{N}])official(?![\p{L}\p{N}])/giu, '');
      }
      return normalizeText(name).replace(/^the /, '');
    })
    .filter(Boolean);
  return [...new Set(names)];
}

export function normalizePlaylistName(name: string): string {
  return normalizeText(name);
}

function bigrams(s: string): string[] {
  const chars = Array.from(s);
  return chars.slice(1).map((char, i) => `${chars[i]}${char}`);
}

/** Sørensen–Dice coefficient on character bigrams. */
export function dice(a: string, b: string): number {
  if (a === b) return a === '' ? 0 : 1;
  const left = bigrams(a);
  const right = bigrams(b);
  if (left.length === 0 || right.length === 0) return 0;
  const unmatched = new Map<string, number>();
  for (const gram of left) unmatched.set(gram, (unmatched.get(gram) ?? 0) + 1);
  let shared = 0;
  for (const gram of right) {
    const count = unmatched.get(gram) ?? 0;
    if (count > 0) {
      shared += 1;
      unmatched.set(gram, count - 1);
    }
  }
  return (2 * shared) / (left.length + right.length);
}
