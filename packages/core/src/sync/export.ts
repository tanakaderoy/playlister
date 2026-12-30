import type { SyncJob } from './types';

export interface NotFoundRow {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  isrc?: string;
  sourceUrl?: string;
  reason: 'not_found' | 'unplayable' | 'skipped';
}

export function notFoundRows(job: SyncJob): NotFoundRow[] {
  const order = new Map<string, number>();
  job.sourceTracks.forEach((track, index) => {
    if (!order.has(track.id)) order.set(track.id, index);
  });
  const position = (id: string) => order.get(id) ?? job.sourceTracks.length;

  return [...(job.plan?.unmatched ?? [])]
    .sort((a, b) => position(a.sourceTrackId) - position(b.sourceTrackId))
    .map(({ source, skipped, reason }) => ({
      title: source.title,
      artist: source.artists.join(', '),
      album: source.album,
      durationMs: source.durationMs,
      isrc: source.isrc,
      sourceUrl: source.url,
      reason: skipped ? 'skipped' : reason === 'unplayable' ? 'unplayable' : 'not_found',
    }));
}

export function toNotFoundText(rows: NotFoundRow[]): string {
  return rows.map((row) => `${row.artist} – ${row.title}`).join('\n');
}

const CSV_COLUMNS = [
  'title',
  'artist',
  'album',
  'durationMs',
  'isrc',
  'sourceUrl',
  'reason',
] as const;

function csvField(value: string | number | undefined): string {
  const raw = String(value ?? '');
  // Spreadsheets run cells starting with these characters as formulas; an apostrophe makes them text.
  const text = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toNotFoundCsv(rows: NotFoundRow[]): string {
  const lines = rows.map((row) => CSV_COLUMNS.map((column) => csvField(row[column])).join(','));
  return `${[CSV_COLUMNS.join(','), ...lines].join('\n')}\n`;
}

// Same steps as `normalizeText` in docs/core-domain.md §4.1.
// TODO(#6): import it from '../match/normalize' once that module is on main.
function normalizeText(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[&+]/g, ' and ')
    .replace(/[’‘`']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function slugify(name: string): string {
  const slug = Array.from(normalizeText(name).replaceAll(' ', '-')).slice(0, 60).join('');
  return slug || 'playlist';
}
