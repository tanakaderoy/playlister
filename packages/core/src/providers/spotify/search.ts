import { parseTitle } from '../../match/normalize';
import { scoreCandidate, THRESHOLDS } from '../../match/score';
import type { Track } from '../../model';
import type { MusicProvider, SearchResult, TrackQuery } from '../types';
import type { SpotifyGet } from './index';
import { mapSpotifyTrack, type SpotifyTrackObject } from './map';

const MAX_CANDIDATES = 5;
/** Spotify rejects a longer `q`. */
const MAX_QUERY_LENGTH = 250;
/** Room kept for the title when the artist name is very long. */
const MAX_ARTIST_LENGTH = 80;
const FIELD_QUERY_OVERHEAD = 'track:"" artist:""'.length;

interface SearchResponse {
  tracks?: { items?: Array<SpotifyTrackObject | null> };
}

/**
 * Drops what would change the meaning of a query (quotes end a phrase, colons start a field filter)
 * and lone surrogates, which cannot be URL-encoded.
 */
const clean = (s: string): string =>
  s
    .replace(/\p{Surrogate}/gu, '')
    .replace(/[":\s]+/g, ' ')
    .trim();

/** At most `max` UTF-16 units, cut between words where possible and never inside a character. */
function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  let out = '';
  for (const char of s) {
    if (out.length + char.length > max) break;
    out += char;
  }
  const space = s[out.length] === ' ' ? -1 : out.lastIndexOf(' ');
  return (space > 0 ? out.slice(0, space) : out).trim();
}

export function createSpotifySearch(get: SpotifyGet): MusicProvider['searchBatch'] {
  async function search(
    q: string,
    limit: number,
    own: string | undefined,
    signal?: AbortSignal,
  ): Promise<Track[]> {
    const data = await get<SearchResponse>(
      `/search?type=track&limit=${limit}&q=${encodeURIComponent(q)}`,
      signal,
    );
    return (data.tracks?.items ?? [])
      .flatMap((item) => (item?.id ? [mapSpotifyTrack({ ...item, id: item.id })] : []))
      .filter((track) => track.playable && track.id !== own);
  }

  async function candidatesFor(query: TrackQuery, signal?: AbortSignal): Promise<Track[]> {
    const isrc = query.isrc?.toUpperCase();
    const sourceProvider = query.sourceProvider ?? 'spotify';
    // A Spotify track is only searched for in Spotify to find another release of it.
    const own = sourceProvider === 'spotify' ? query.key : undefined;
    if (isrc) {
      const found = await search(`isrc:${isrc}`, MAX_CANDIDATES, own, signal);
      if (found.some((track) => track.isrc === isrc)) return found.slice(0, MAX_CANDIDATES);
    }

    const source: Track = {
      id: query.key,
      provider: sourceProvider,
      title: query.title,
      artists: query.artists.length > 0 ? query.artists : ['Unknown Artist'],
      durationMs: query.durationMs,
      isrc,
      playable: true,
    };
    const core = clean(parseTitle(query.title, query.artists, sourceProvider).core);
    // The model's placeholder is not a name to search for.
    const primary = clean(query.artists[0] === 'Unknown Artist' ? '' : (query.artists[0] ?? ''));
    const shortPrimary = truncate(primary, MAX_ARTIST_LENGTH);

    const scores = new Map<string, { track: Track; score: number }>();
    const collect = async (q: string) => {
      for (const track of await search(q, 10, own, signal)) {
        scores.set(track.id, { track, score: scoreCandidate(source, track).score });
      }
    };

    if (!primary) {
      // An empty `q` is a 400, which would fail the whole job.
      if (core) await collect(truncate(core, MAX_QUERY_LENGTH));
    } else {
      const title = truncate(core, MAX_QUERY_LENGTH - FIELD_QUERY_OVERHEAD - shortPrimary.length);
      if (title) await collect(`track:"${title}" artist:"${shortPrimary}"`);
      const weak = [...scores.values()].every(({ score }) => score < THRESHOLDS.medium);
      if (weak) {
        const plainTitle = truncate(core, MAX_QUERY_LENGTH - 1 - shortPrimary.length);
        await collect(`${plainTitle} ${shortPrimary}`.trim());
      }
    }

    return [...scores.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_CANDIDATES)
      .map(({ track }) => track);
  }

  return async (queries, signal) => {
    const results: SearchResult[] = [];
    const remaining = () => queries.slice(results.length).map((query) => query.key);
    for (const query of queries) {
      if (signal?.aborted) break;
      try {
        results.push({ key: query.key, candidates: await candidatesFor(query, signal) });
      } catch (e) {
        if (signal?.aborted) break;
        throw e;
      }
    }
    return { results, remaining: remaining() };
  };
}
