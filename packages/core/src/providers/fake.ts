import { ProviderError, type SyncErrorCode } from '../errors';
import { normalizePlaylistName, normalizeText } from '../match/normalize';
import type { Page, Playlist, PlaylistEntry, PlaylistRef, ProviderId, Track } from '../model';
import type {
  CreatePlaylistInput,
  MusicProvider,
  ProviderCapabilities,
  RemoveTarget,
  SearchResult,
  TrackQuery,
} from './types';

export interface FakeFailure {
  method: keyof MusicProvider;
  times: number;
  error: Error;
  /** Calls of `method` to let through before the first failure. Default 0. */
  skip?: number;
  /** 'after' applies the write and then throws, like a lost reply. Default 'before'. */
  when?: 'before' | 'after';
}

export interface FakeProviderOptions {
  id: ProviderId;
  /** Defaults: all can* true, maxAdd/Remove 100, maxSearch 10, isrcSearch false. */
  capabilities?: Partial<ProviderCapabilities>;
  playlists?: Array<{ playlist: Playlist; entries: Track[] }>;
  /** Search space. */
  catalog?: Track[];
  /** Default 100. */
  pageSize?: number;
  /** 'occurrence' (YouTube, default) or 'all-occurrences' (Spotify). */
  removeSemantics?: 'occurrence' | 'all-occurrences';
  /** Throw `error` on the next `times` calls of `method`. */
  failures?: FakeFailure[];
  /** Reads show the playlists as they were `lagMs()` ago, like a service that lags behind writes. */
  staleReads?: { now: () => number; lagMs: () => number };
}

interface Item {
  entryId: string;
  track: Track;
}

interface Stored {
  playlist: Playlist;
  items: Item[];
}

const MAX_CANDIDATES = 5;

const copyTrack = (track: Track): Track => ({ ...track, artists: [...track.artists] });

/** In-memory `MusicProvider` for tests. */
export class FakeProvider implements MusicProvider {
  readonly id: ProviderId;
  readonly capabilities: ProviderCapabilities;
  calls: Array<{ method: string; args: unknown[] }> = [];

  private readonly playlists = new Map<string, Stored>();
  private readonly tracks = new Map<string, Track>();
  private readonly catalog: Array<{ track: Track; title: string }>;
  private readonly pageSize: number;
  private readonly removeSemantics: 'occurrence' | 'all-occurrences';
  private readonly failures: Array<FakeFailure & { skip: number }>;
  private readonly staleReads: FakeProviderOptions['staleReads'];
  /** The playlists as they were before each write. */
  private readonly past: Array<{ until: number; playlists: Map<string, Stored> }> = [];
  /** Playlists the user removed from their library. */
  private readonly unfollowed = new Set<string>();
  private entryCounter = 0;
  private playlistCounter = 0;

  constructor(opts: FakeProviderOptions) {
    this.id = opts.id;
    this.capabilities = {
      canRead: true,
      canWrite: true,
      canRemove: true,
      canSearch: true,
      maxAddBatch: 100,
      maxRemoveBatch: 100,
      maxSearchBatch: 10,
      isrcSearch: false,
      ...opts.capabilities,
    };
    this.staleReads = opts.staleReads;
    this.pageSize = opts.pageSize ?? 100;
    this.removeSemantics = opts.removeSemantics ?? 'occurrence';
    this.failures = (opts.failures ?? []).map((f) => ({ ...f, skip: f.skip ?? 0 }));
    this.catalog = (opts.catalog ?? []).map((track) => ({
      track,
      title: normalizeText(track.title),
    }));
    for (const { track } of this.catalog) this.tracks.set(track.id, track);
    for (const { playlist, entries } of opts.playlists ?? []) {
      for (const track of entries) this.tracks.set(track.id, track);
      this.playlists.set(playlist.id, {
        playlist: { ...playlist },
        items: entries.map((track) => this.newItem(track)),
      });
    }
  }

  /** Test helper. */
  entriesOf(playlistId: string): PlaylistEntry[] {
    return this.entries(this.stored(playlistId));
  }

  /** Test helper: like Spotify, `getPlaylist` and `getEntries` still find the playlist. */
  unfollow(playlistId: string): void {
    this.unfollowed.add(playlistId);
  }

  private library(): Stored[] {
    return [...this.visible().values()].filter((s) => !this.unfollowed.has(s.playlist.id));
  }

  private entries({ items }: Stored): PlaylistEntry[] {
    return items.map((item, position) => ({
      track: copyTrack(item.track),
      position,
      entryId: item.entryId,
    }));
  }

  async listPlaylists(cursor: string | null, signal?: AbortSignal): Promise<Page<Playlist>> {
    return this.call('listPlaylists', [cursor, signal], signal, () =>
      this.page(
        this.library().map((stored) => this.meta(stored)),
        cursor,
      ),
    );
  }

  async getPlaylist(ref: PlaylistRef, signal?: AbortSignal): Promise<Playlist> {
    return this.call('getPlaylist', [ref, signal], signal, () => {
      const playlists = this.visible();
      if ('id' in ref) return this.meta(this.stored(ref.id, playlists));
      const found = [...playlists.values()].find((s) => s.playlist.url === ref.url);
      if (!found) throw this.error('not_found', 'not found');
      return this.meta(found);
    });
  }

  async getEntries(
    playlistId: string,
    cursor: string | null,
    signal?: AbortSignal,
  ): Promise<Page<PlaylistEntry>> {
    return this.call('getEntries', [playlistId, cursor, signal], signal, () =>
      this.page(this.entries(this.stored(playlistId, this.visible())), cursor),
    );
  }

  async findPlaylistsByName(name: string, signal?: AbortSignal): Promise<Playlist[]> {
    return this.call('findPlaylistsByName', [name, signal], signal, () => {
      const wanted = normalizePlaylistName(name);
      return this.library()
        .filter((s) => s.playlist.isOwned && normalizePlaylistName(s.playlist.name) === wanted)
        .map((s) => this.meta(s));
    });
  }

  async isInLibrary(playlistId: string, signal?: AbortSignal): Promise<boolean> {
    return this.call('isInLibrary', [playlistId, signal], signal, () =>
      this.library().some((s) => s.playlist.id === playlistId),
    );
  }

  async createPlaylist(input: CreatePlaylistInput, signal?: AbortSignal): Promise<Playlist> {
    return this.call('createPlaylist', [input, signal], signal, () => {
      this.require(this.capabilities.canWrite);
      const ids = input.initialTrackIds ?? [];
      this.requireBatch(ids.length, this.capabilities.maxAddBatch);
      let id = `pl${++this.playlistCounter}`;
      while (this.playlists.has(id)) id = `pl${++this.playlistCounter}`;
      const stored: Stored = {
        playlist: {
          id,
          provider: this.id,
          name: input.name,
          description: input.description,
          isPublic: input.isPublic ?? false,
          isOwned: true,
        },
        items: ids.map((trackId) => this.newItem(this.trackFor(trackId))),
      };
      this.remember();
      this.playlists.set(id, stored);
      return this.meta(stored);
    });
  }

  async addTracks(
    playlistId: string,
    trackIds: string[],
    opts?: { position?: number },
    signal?: AbortSignal,
  ): Promise<{ snapshot?: string }> {
    return this.call('addTracks', [playlistId, [...trackIds], opts, signal], signal, () => {
      this.require(this.capabilities.canWrite);
      this.requireBatch(trackIds.length, this.capabilities.maxAddBatch);
      const { items } = this.stored(playlistId);
      const added = trackIds.map((trackId) => this.newItem(this.trackFor(trackId)));
      this.remember();
      items.splice(opts?.position ?? items.length, 0, ...added);
      return {};
    });
  }

  async removeEntries(
    playlistId: string,
    entries: RemoveTarget[],
    signal?: AbortSignal,
  ): Promise<{ snapshot?: string }> {
    return this.call('removeEntries', [playlistId, [...entries], signal], signal, () => {
      this.require(this.capabilities.canRemove);
      this.requireBatch(entries.length, this.capabilities.maxRemoveBatch);
      this.remember();
      const stored = this.stored(playlistId);
      if (this.removeSemantics === 'all-occurrences') {
        const gone = new Set(entries.map((e) => e.trackId));
        stored.items = stored.items.filter((item) => !gone.has(item.track.id));
      } else {
        if (entries.some((e) => !e.entryId)) {
          throw this.error('invalid_input', 'entryId required');
        }
        const gone = new Set(entries.map((e) => e.entryId));
        stored.items = stored.items.filter((item) => !gone.has(item.entryId));
      }
      return {};
    });
  }

  async searchBatch(
    queries: TrackQuery[],
    signal?: AbortSignal,
  ): Promise<{ results: SearchResult[]; remaining: string[] }> {
    return this.call('searchBatch', [[...queries], signal], signal, () => {
      this.require(this.capabilities.canSearch);
      this.requireBatch(queries.length, this.capabilities.maxSearchBatch);
      const results = queries.map((query) => {
        const title = normalizeText(query.title);
        const sameIsrc = (track: Track) => query.isrc !== undefined && track.isrc === query.isrc;
        const hits = this.catalog
          .filter((c) => sameIsrc(c.track) || c.title === title)
          .map((c) => c.track)
          .sort((a, b) => Number(sameIsrc(b)) - Number(sameIsrc(a)));
        return { key: query.key, candidates: hits.slice(0, MAX_CANDIDATES).map(copyTrack) };
      });
      return { results, remaining: [] };
    });
  }

  /** Records the call, honors an aborted signal and applies the configured failures. */
  private call<T>(
    method: keyof MusicProvider,
    args: unknown[],
    signal: AbortSignal | undefined,
    run: () => T,
  ): T {
    this.calls.push({ method, args });
    if (signal?.aborted) {
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    let failure: FakeFailure | undefined;
    for (const rule of this.failures) {
      if (rule.method !== method || rule.times <= 0) continue;
      if (rule.skip > 0) rule.skip -= 1;
      else if (!failure) {
        rule.times -= 1;
        failure = rule;
      }
    }
    if (!failure) return run();
    if (failure.when === 'after') run();
    throw failure.error;
  }

  private error(code: SyncErrorCode, message: string): ProviderError {
    return new ProviderError({ code, provider: this.id, message });
  }

  private require(capability: boolean): void {
    if (!capability) throw this.error('unsupported', 'unsupported');
  }

  private requireBatch(size: number, max: number): void {
    if (size > max) throw this.error('invalid_input', `batch of ${size} exceeds ${max}`);
  }

  private remember(): void {
    if (!this.staleReads) return;
    const copy = [...this.playlists].map(
      ([id, { playlist, items }]) => [id, { playlist, items: [...items] }] as [string, Stored],
    );
    this.past.push({ until: this.staleReads.now(), playlists: new Map(copy) });
  }

  /** What a read sees. */
  private visible(): Map<string, Stored> {
    if (!this.staleReads) return this.playlists;
    const at = this.staleReads.now() - this.staleReads.lagMs();
    return this.past.find((p) => p.until > at)?.playlists ?? this.playlists;
  }

  private stored(playlistId: string, playlists = this.playlists): Stored {
    const stored = playlists.get(playlistId);
    if (!stored) throw this.error('not_found', 'not found');
    return stored;
  }

  private meta({ playlist, items }: Stored): Playlist {
    return { ...playlist, trackCount: items.length };
  }

  private newItem(track: Track): Item {
    return { entryId: `e${++this.entryCounter}`, track };
  }

  private trackFor(id: string): Track {
    return (
      this.tracks.get(id) ?? {
        id,
        provider: this.id,
        title: id,
        artists: ['Unknown Artist'],
        playable: true,
      }
    );
  }

  private page<T>(items: T[], cursor: string | null): Page<T> {
    const start = Number(cursor ?? 0);
    const end = start + this.pageSize;
    return {
      items: items.slice(start, end),
      next: end < items.length ? String(end) : null,
      total: items.length,
    };
  }
}
