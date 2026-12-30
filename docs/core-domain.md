# Core domain (`packages/core`)

Everything here is pure TypeScript (no React, no Expo, no Node built-ins, no HTTP libraries). Network access only through the injected `fetch`. All code is covered by Vitest unit tests in `packages/core/src/**/*.test.ts`.

Suggested file layout (see also [`repo-layout.md`](repo-layout.md)):

```
packages/core/src/
  index.ts                 # re-exports public API
  model.ts                 # §1 Track, Playlist, PlaylistEntry, ProviderId, Page
  errors.ts                # §9 SyncErrorCode, ProviderError
  storage.ts               # KeyValueStore interface
  providers/
    types.ts               # §2–3 MusicProvider, ProviderContext, capabilities
    spotify/               # SpotifyProvider (direct REST)
    youtube-music/         # YouTubeMusicProvider + backends/{innertube,data-api}.ts
    apple-music/           # AppleMusicProvider (via /api/apple/*)
    fake.ts                # FakeProvider for tests
  api/                     # wire types shared with netlify/functions (functions.md)
  match/
    normalize.ts           # §4.1
    score.ts               # §4.2
    matcher.ts             # §4.3 search strategy + cache
  dedupe.ts                # §5
  sync/
    plan.ts                # §6 buildSyncPlan
    job.ts                 # §7 SyncJob, phases
    engine.ts              # §7 step() + runJob()
  util/
    retry.ts               # §8 withRetry
    throttle.ts            # §8 Throttle
    ids.ts                 # newId()
```

## 1. Model

```ts
// model.ts
export type ProviderId = 'spotify' | 'youtube-music' | 'apple-music';

export interface Track {
  /** Provider-native id: Spotify track id, YouTube videoId, Apple catalog song id. */
  id: string;
  provider: ProviderId;
  title: string;
  /** Display names, primary artist first. Never empty (use ['Unknown Artist']). */
  artists: string[];
  album?: string;
  durationMs?: number;
  /** Uppercased, no dashes, 12 chars. Spotify + Apple only. */
  isrc?: string;
  explicit?: boolean;
  /** Spotify: false for local files / unavailable; YT: false for deleted/private videos. */
  playable: boolean;
  /** YouTube only: 'song' (ATV, official audio) | 'video' (OMV/UGC). */
  ytKind?: 'song' | 'video';
  /** Web URL for "open in app" links. */
  url?: string;
}

export interface PlaylistEntry {
  track: Track;
  /** 0-based position in the playlist. */
  position: number;
  /**
   * Identifies this *occurrence* (needed to delete one duplicate only).
   * YouTube InnerTube: setVideoId. YouTube Data API: playlistItem id. Spotify/Apple: undefined.
   */
  entryId?: string;
}

export interface Playlist {
  id: string;
  provider: ProviderId;
  name: string;
  description?: string;
  trackCount?: number;
  /** True if the connected user can modify it. Only owned playlists are sync targets. */
  isOwned: boolean;
  isPublic?: boolean;
  imageUrl?: string;
  url?: string;
  /** Spotify snapshot_id; opaque elsewhere. */
  snapshot?: string;
}

/** A user-supplied reference: provider id or a share URL (Apple). */
export type PlaylistRef = { provider: ProviderId; id: string } | { provider: ProviderId; url: string };

export interface Page<T> {
  items: T[];
  /** Opaque cursor for the next page; null when done. Must be JSON-serializable (persisted in jobs). */
  next: string | null;
  total?: number;
}
```

`KeyValueStore`:

```ts
// storage.ts
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}
```

## 2. Provider context

```ts
// providers/types.ts
export interface ProviderContext {
  fetch: typeof globalThis.fetch;
  /** Returns a valid access token, refreshing if needed. Throws ProviderError('auth_expired'). */
  getAccessToken?: () => Promise<string>;
  /** YouTube cookie for InnerTube calls (sent as X-YT-Cookie). */
  getYtCookie?: () => Promise<string | null>;
  /** Base URL of Netlify functions, e.g. "https://playlister.netlify.app" or "" for same-origin web. */
  apiBaseUrl: string;
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  throttle: Throttle; // §8, one instance per provider
}
```

## 3. Provider interface

```ts
export interface ProviderCapabilities {
  canRead: boolean;
  canWrite: boolean;   // create playlist + add tracks
  canRemove: boolean;  // remove specific occurrences
  canSearch: boolean;
  /** Max ids per addTracks call. */
  maxAddBatch: number;
  /** Max entries per removeEntries call. */
  maxRemoveBatch: number;
  /** Max queries per searchBatch call. */
  maxSearchBatch: number;
  /** ISRC lookup available in search (Spotify only). */
  isrcSearch: boolean;
  /** Daily write budget in operations if quota-limited (YT Data API ≈ 190), else undefined. */
  dailyWriteBudget?: number;
}

export interface TrackQuery {
  /** Caller-chosen key echoed back in results (use source track id). */
  key: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  isrc?: string;
}

export interface SearchResult {
  key: string;
  candidates: Track[]; // best-first as returned by the provider, max 5
}

export interface CreatePlaylistInput {
  name: string;
  description?: string; // default: "Synced by Playlister"
  isPublic?: boolean;   // default false (private)
  /** Optional first batch of track ids (InnerTube create accepts ids). */
  initialTrackIds?: string[];
}

export interface MusicProvider {
  readonly id: ProviderId;
  readonly capabilities: ProviderCapabilities;

  /** Owned + followed playlists of the connected user. */
  listPlaylists(cursor: string | null, signal?: AbortSignal): Promise<Page<Playlist>>;
  /** Resolve an id or a share URL to playlist metadata. */
  getPlaylist(ref: PlaylistRef, signal?: AbortSignal): Promise<Playlist>;
  /** Entries in playlist order, one page per call. */
  getEntries(playlistId: string, cursor: string | null, signal?: AbortSignal): Promise<Page<PlaylistEntry>>;
  /** Owned playlists whose normalizedName equals normalizePlaylistName(name). */
  findPlaylistsByName(name: string, signal?: AbortSignal): Promise<Playlist[]>;
  /** Whether listPlaylists still includes the playlist. getPlaylist may find one it does not. */
  isInLibrary(playlistId: string, signal?: AbortSignal): Promise<boolean>;
  createPlaylist(input: CreatePlaylistInput, signal?: AbortSignal): Promise<Playlist>;
  /** Append ids in order (length ≤ maxAddBatch). Optional insert position (Spotify only). */
  addTracks(playlistId: string, trackIds: string[], opts?: { position?: number }, signal?: AbortSignal): Promise<{ snapshot?: string }>;
  /** Remove exact occurrences (length ≤ maxRemoveBatch). */
  removeEntries(playlistId: string, entries: RemoveTarget[], signal?: AbortSignal): Promise<{ snapshot?: string }>;
  /** Batch search (length ≤ maxSearchBatch). May return fewer results + `remaining` keys on deadline. */
  searchBatch(queries: TrackQuery[], signal?: AbortSignal): Promise<{ results: SearchResult[]; remaining: string[] }>;
}

export interface RemoveTarget {
  trackId: string;
  /** Required where capabilities need occurrence ids (YouTube). */
  entryId?: string;
  /** Position of the occurrence (informational; Spotify removes all occurrences of a uri). */
  position: number;
}
```

Capability values:

| Provider | canRead | canWrite | canRemove | canSearch | maxAdd | maxRemove | maxSearch | isrcSearch | dailyWriteBudget |
|---|---|---|---|---|---|---|---|---|---|
| spotify | ✓ | ✓ | ✓ | ✓ | 100 | 100 | 1 (direct API, throttled) | ✓ | – |
| youtube-music (innertube) | ✓ | ✓ | ✓ | ✓ | 100 | 100 | 10 | ✗ | – |
| youtube-music (data-api) | ✓ (reads still InnerTube) | ✓ | ✓ | ✓ (InnerTube) | 1 | 1 | 10 | ✗ | 190 |
| apple-music | ✓ | ✗ | ✗ | ✗ | 0 | 0 | 0 | ✗ | – |

Unsupported methods throw `new ProviderError({ code: 'unsupported', provider, retryable: false })`.

## 4. Matching

### 4.1 Normalization (`match/normalize.ts`)

`normalizeText(s)` — applied to titles, artists, albums, playlist names:
1. `normalize('NFKD')`, strip combining marks (U+0300–036F) that follow a Latin or Greek letter, `normalize('NFC')` (so `й` stays distinct from `и`, `が` from `か`, and Indic vowel signs survive), lowercase.
2. Replace `&` → ` and `, `+` → ` and `, `’` / `‘` / `` ` `` → `'`, then remove `'`.
3. Replace any char not `[\p{L}\p{N}\p{M}]` with a space, drop marks that follow no letter or number (e.g. emoji variation selectors); collapse whitespace; trim. The result may be `''`.

`parseTitle(rawTitle, artists, provider)` → `{ core: string; featured: string[]; tags: Set<VersionTag>; numbers: Set<string>; dropped: string }`:
1. **YouTube cleanup first** (only when `provider === 'youtube-music'`): if the title matches `^(.+?)\s[-–—]\s(.+)$` and the left part fuzzy-equals (Dice ≥ 0.8) one of the artists, keep only the right part. Remove noise segments (case-insensitive) in `()`/`[]` or after `|`: `official (music )?video`, `official audio`, `official lyric video`, `lyrics?`, `audio`, `video`, `visualizer`, `hd`, `hq`, `4k`, `mv`, `m/v`.
2. **Featured artists**: repeatedly extract and remove credits, then split X on `,`, ` & `, ` and `, ` x `. Two forms (case-insensitive):
   - bracketed: `(feat. X)`, `[ft. X]`, `(featuring X)`, `(with X)`. `with` introduces a credit only in this form.
   - unbracketed: `feat. X`, `ft. X`, `featuring X`, where the keyword is not part of a longer word (`Soft Rock` has none). X ends before a dash separator (` - `, ` – `, ` — `) or an opening or closing bracket.
3. **Version tags** — detect (anywhere in title, including ` - ` suffixes and brackets) and record into `tags`:
   `live`, `remix`, `acoustic`, `instrumental`, `karaoke`, `demo`, `cover`, `sped up`, `slowed`, `reverb`, `extended`, `a cappella`/`acapella`, `orchestral`, `piano version`, `unplugged`, `edit` (except `radio edit`).
4. **Strip neutral suffixes** (removed, not recorded): `remaster(ed)?( \d{4})?`, `\d{4} remaster(ed)?`, `remastered version` (optional year before or after), `radio edit`, `single version`, `album version`, `mono`, `stereo`, `deluxe( edition)?`, `bonus track`, `explicit`, `clean`, `original mix`, `\d{4} mix`, `from ".*"` / `from the .* soundtrack`. Pattern applies to ` - <suffix>` and bracketed forms.
5. Remove all remaining bracketed segments **only if** they contain no tag word. Then repeatedly remove a trailing ` - <subtitle>` that has no tag word and no part number (a number following `part`, `pt`, `vol`, `volume` or `chapter`) and is not inside brackets. In a YouTube title this applies only when step 1 removed an `Artist - ` prefix, since otherwise the dash may separate artist and title. The removed brackets and subtitles, normalized and sorted, are returned as `dropped`. Then `normalizeText` the rest. `parseStrictTitle` (dedupe) skips this step.
6. A non-empty title never yields an empty core: fall back to `normalizeText(rawTitle)`, and if that is also empty, to the trimmed, lowercased raw title.

`normalizeArtists(artists, provider)`:
- Split each entry on `,`, ` & `, ` and `, ` x `, ` feat. `, ` ft. `; YouTube: strip trailing ` - Topic`, `VEVO` suffix (`/vevo$/i`), `official`.
- `normalizeText`, drop leading `the `, dedupe, keep order (primary first).

`normalizePlaylistName(name)` = `normalizeText(name)`, or the trimmed, lowercased raw name when that is empty (e.g. an emoji-only name) (used for find-by-name; exact equality).

### 4.2 Scoring (`match/score.ts`)

Similarity primitive: **Sørensen–Dice on character bigrams** of the normalized strings (`dice(a, b)` ∈ [0,1], `dice('', '') = 0`). Token-set variant: `tokenSet(a, b) = |A∩B| / min(|A|,|B|)` on word sets. It counts towards the title score only when the smaller word set has at least 2 words and is at least 0.6 times the size of the larger; otherwise a one-word title would match every title containing it.

```
titleScore    = dice(src.core, cand.core), or if the word sets are comparable (see above)
                max(dice, tokenSet(src.core, cand.core) * 0.95)
artistScore   = max over (s in srcArtists, c in candArtists ∪ cand.featured) of dice(s, c)
                (+0.1, capped at 1, if the primary artists are equal)
durationScore = unknown on either side → 0.5
                |Δ| ≤ 2 s → 1.0 ; ≤ 5 s → 0.8 ; ≤ 10 s → 0.5 ; ≤ 20 s → 0.2 ; else 0
versionPenalty = the tag sets differ, or the number sets differ → −0.35 (once)
kindBonus      = cand.ytKind === 'song' → +0.03
score = clamp01(0.50·titleScore + 0.30·artistScore + 0.20·durationScore + versionPenalty + kindBonus)
titleScore < 0.6 or artistScore < 0.5 → score capped at 0.699 (none)
artistScore < 0.8 (names only alike)  → score capped at 0.849 (never high), or at 0.699 (none) when durationScore is 0
the two sides' `dropped` text differs → score capped at 0.849 (never high)
remix or edit tag on both sides, and the core word sets differ → score capped at 0.849 (never high)
```

Number sets: the pure-digit words of the title, plus roman numerals i–x directly after `part`, `pt`, `vol`, `volume` or `chapter`, read as digits (`Pt. II` = `Part 2`). They are read after featured credits, neutral suffixes and YouTube noise are removed, but before untagged brackets are dropped. Inside brackets only a number following one of those words counts, so `(2019)` is ignored.

Joined artist names: providers split credits differently (`Earth, Wind & Fire`), so `artistScore` also compares each side's normalized artists joined in order, without the words `and` and `the`, with the other side's joined string and with its individual artists. The primary-artist bonus applies when the joined strings are equal too.

ISRC rule: if both sides have `isrc` and they are equal → `score = 1`, `method = 'isrc'` (no fuzzy scoring, penalties or caps).

Thresholds:

| Score | `confidence` | Default behavior |
|---|---|---|
| ISRC equal | `exact` | auto-accept |
| ≥ 0.85 | `high` | auto-accept |
| 0.70 – 0.85 | `medium` | auto-accept, flagged in review list |
| < 0.70 | `none` | unmatched; keep top 3 candidates for manual pick |

### 4.3 Match result & search strategy (`match/matcher.ts`)

```ts
export type MatchMethod = 'isrc' | 'fuzzy' | 'cache' | 'manual';
export type MatchConfidence = 'exact' | 'high' | 'medium' | 'none';

export interface MatchResult {
  sourceTrackId: string;
  source: Track;
  /** Chosen target track; undefined when unmatched or user-skipped. */
  target?: Track;
  score: number;            // 0..1
  method: MatchMethod;
  confidence: MatchConfidence;
  /** Up to 3 best alternatives (for the review screen). */
  candidates: Array<{ track: Track; score: number }>;
  /** User chose "skip this track". */
  skipped?: boolean;
}

export interface MatchCacheEntry {
  t: string;        // target track id ('' = user said skip)
  s: number;        // score
  m: MatchMethod;
  at: number;       // epoch ms
}
/** Persisted under `match:<sourceProvider>:<targetProvider>` as Record<sourceTrackId, MatchCacheEntry>. */
export type MatchCache = Record<string, MatchCacheEntry>;
```

Algorithm per unique source track:
1. **Cache**: hit with `m` = `manual` or `isrc` or `s ≥ 0.85` → reuse (`method: 'cache'`, keep original confidence). Medium-score cache hits are reused too but stay flagged.
2. **Spotify target**: if `isrc` → search `q=isrc:<ISRC>&type=track&limit=5`; first playable result → `exact`. Otherwise `q=track:"<core title>" artist:"<primary artist>"&type=track&limit=10`; if best < 0.70 retry plain `q=<core title> <primary artist>`.
3. **YouTube Music target**: query `<primary artist> <core title>` with filter `song` (top 5); if best < 0.70, same query with filter `video` (top 5), merged.
4. Score all candidates (§4.2), pick max; ties → shorter duration delta, then earlier rank.
5. Write cache entry for `exact/high/medium`; for `none` store nothing (so later syncs retry). Cache hits (`method: 'cache'`) are never written back, so a manual pick keeps `m: 'manual'`.

## 5. Dedupe (`dedupe.ts`)

```ts
export function identityKey(t: Track): string;
// 'isrc:' + isrc            if isrc
// 'id:' + provider + ':' + id  otherwise for exact same-provider identity
export function softKey(t: Track): string;
// core + '|' + primary normalized artist + '|' + featured artists (sorted, ',') + '|' + Math.round((durationMs ?? 0) / 3000)

/** Whether one of `tracks` is the same recording, on any release. Used by the sync plan (§6). */
export function recordingLookup(tracks: Track[]): (track: Track) => boolean;
export function dedupeSource(tracks: Track[]): { unique: Track[]; unplayable: Track[]; dropped: number };
export function findTargetDuplicates(entries: PlaylistEntry[], opts: { soft: boolean }): PlaylistEntry[];
// the extra occurrences (entries to remove), by ascending position
```

- **Source**: keep the first occurrence per `identityKey` (ISRC-equal tracks on Spotify are the same recording on different albums); of a playable and an unplayable track with one key, keep the playable one. `dropped` counts the duplicates removed.
- **Unplayable source tracks** (greyed out, removed, local files) are matched like any other (§7, "Unplayable tracks"). Only those with nothing to search for — no ISRC, and no title or no artist other than `Unknown Artist` — are set aside in `unplayable` and reported as unmatched with reason `unplayable`.
- **`softKey` core**: from `parseStrictTitle`, which drops only the neutral suffixes (remaster, radio edit, clean/explicit, …) and featured credits and keeps all other bracketed text, so `(Part 1)`/`(Part 2)`, `(Reprise)` or `(Club Mix)` stay distinct. Featured artists are part of the key. Durations on either side of a bucket edge are not matched, which only misses a duplicate.
- **Target hard duplicates** (only when `options.removeDuplicates` is on; default **off**): group entries by `track.id`; keep the lowest `position`; every other occurrence is returned. Empty ids never match.
- **Target soft duplicates** (setting `aggressiveDedupe`, default **off**): additionally group the survivors by `isrc` (Spotify), then by `softKey`; keep lowest position. Both soft passes skip unplayable entries, so one is never kept in place of a playable track. The `softKey` pass also skips entries without a duration.
- **Spotify removal caveat**: `DELETE /playlists/{id}/items` removes **all** occurrences of a URI. Therefore for each duplicated Spotify track: remove the URI once, then re-insert one copy with `POST /items { uris:[uri], position: <first position> }`. The plan represents this as one `RemoveTarget` plus one `reinsert` entry (see `SyncPlan.reinserts`). Process duplicate groups in ascending first-position order and recompute positions after each removal.
- **Interrupted reinserts must never lose a track**: outstanding reinserts are persisted in `SyncJob.pendingReinserts` before the first DELETE and restored on resume, retry or cancel (§7.2 "Reinsert safety").
- **YouTube removal**: by `entryId` (setVideoId / playlistItem id) — removes exactly the extra occurrences.

## 6. Sync plan (`sync/plan.ts`)

```ts
export interface SyncTarget {
  provider: ProviderId;
  /** Known once resolved/created. */
  playlistId?: string;
  name: string;
  /** True when no existing playlist was found and one must be created on first add. */
  create: boolean;
  /** How it was resolved. */
  resolvedBy?: 'link' | 'name' | 'created' | 'user';
  /** With `create`: playlists that already had this name; the create guard ignores them. */
  sameNameIds?: string[];
}

export interface SyncPlan {
  /** Target ids to append, in source order, excluding ones already present. */
  toAdd: string[];
  /** Duplicate occurrences to remove from the target (hard + optional soft). */
  toRemove: RemoveTarget[];
  /** Spotify only: [trackId, position] to re-insert after removals (see §5). */
  reinserts: Array<{ trackId: string; position: number }>;
  unmatched: MatchResult[];       // confidence 'none' or unplayable
  flagged: MatchResult[];         // confidence 'medium'
  alreadyPresent: number;
  sourceCount: number;            // after source dedupe
}

export function buildSyncPlan(input: {
  sourceTracks: Track[];                 // deduped, in order
  matches: Record<string, MatchResult>;  // by source track id
  targetEntries: PlaylistEntry[];        // [] if target will be created
  targetProvider: ProviderId;
  aggressiveDedupe: boolean;
  removeDuplicates: boolean;             // default off; false => no removals
  /** Reinserts left over from an interrupted run; missing ones are restored. */
  pendingReinserts?: SyncPlan['reinserts'];
}): SyncPlan;
```

Rules: a target id is "present" if any target entry has that `track.id`, or if a playable entry is another release of the same recording (`recordingLookup`, compared with both the match and the source track): the same ISRC, or the same strict title, credited artists and length within 3 s. An unplayable source track that nothing was found for also counts as already present if the target holds another release of it. An unplayable source track of which the source also has a playable release is the same song and adds nothing. Tracks that the job itself added only count by id. Two source tracks matching the same target id add it once. `flagged` leaves out manual matches, and cached ones whose target is already present (they were shown in an earlier sync). A soft duplicate that a source track matches is never removed completely, or the next sync would add it again. Known limit: a second interruption while restoring can put a restored track in a slightly wrong place; no track is lost. Mode is **merge** only: tracks in the target that are not in the source are never removed (mirror mode is a future option).

Playlist links:

```ts
export interface PlaylistLink {
  source: { provider: ProviderId; playlistId: string };
  target: { provider: ProviderId; playlistId: string };
  name: string;
  lastSyncedAt?: number;
}
// persisted under `links` as PlaylistLink[]
```

## 7. Sync engine (`sync/job.ts`, `sync/engine.ts`)

### 7.1 Job state (persisted JSON, `job:<id>`)

```ts
export type SyncPhase =
  | 'resolving_target' | 'reading_source' | 'reading_target' | 'matching'
  | 'planning' | 'awaiting_review' | 'removing' | 'adding' | 'verifying'
  | 'completed' | 'paused' | 'waiting_quota' | 'needs_auth' | 'failed' | 'cancelled';

export interface SyncJob {
  v: 1;                                   // schema version; bump + migrate on change
  id: string;
  createdAt: number;
  updatedAt: number;
  phase: SyncPhase;
  /** Phase to return to from paused / waiting_quota / needs_auth. */
  resumePhase?: SyncPhase;
  source: { provider: ProviderId; playlistId: string; name: string };
  target: SyncTarget;
  ytBackend?: 'innertube' | 'data-api';
  options: { reviewBeforeApply: boolean; aggressiveDedupe: boolean; removeDuplicates: boolean };

  sourceCursor: string | null;           // Page.next
  sourceTracks: Track[];
  targetCursor: string | null;
  targetEntries: PlaylistEntry[];

  matchQueue: string[];                  // source track ids still to match
  matches: Record<string, MatchResult>;
  plan?: SyncPlan;

  removeCursor: number;                  // index into plan.toRemove
  reinsertCursor: number;
  /** Reinserts not yet confirmed. Persisted before the first DELETE. */
  pendingReinserts?: SyncPlan['reinserts'];
  /** Cancelled mid-removal: restore missing tracks, then become 'cancelled'. */
  cancelRequested?: boolean;
  addCursor: number;                     // index into plan.toAdd
  /** Last write attempt, successful or not. Reads wait until 5 s after it. */
  lastWriteAt?: number;
  /** verifying found tracks missing and is reading the target a second time. */
  verifyReread?: boolean;

  resumeAt?: number;                     // for waiting_quota
  quota?: { day: string; unitsUsed: number }; // data-api only; day = YYYY-MM-DD in America/Los_Angeles
  consecutiveBackendFailures: number;
  error?: SyncErrorInfo;
  stats: { added: number; removed: number; unmatched: number; requests: number };
}
```

### 7.2 State machine

```mermaid
stateDiagram-v2
  [*] --> resolving_target
  resolving_target --> reading_source
  reading_source --> reading_source: next page
  reading_source --> reading_target: done & target exists
  reading_source --> matching: done & target.create
  reading_target --> reading_target: next page
  reading_target --> matching
  matching --> matching: next batch
  matching --> planning: queue empty
  planning --> awaiting_review: options.reviewBeforeApply or unmatched/flagged > 0
  planning --> removing
  awaiting_review --> removing: user confirms
  removing --> removing: next batch
  removing --> adding
  adding --> adding: next batch
  adding --> verifying
  verifying --> completed
  completed --> [*]

  state "any active phase" as any
  any --> paused: user pause / app background / abort
  any --> waiting_quota: quota_exceeded
  any --> needs_auth: auth_expired after refresh / cookie_invalid w/o fallback
  any --> failed: non-retryable error
  any --> cancelled: user cancel
  paused --> any: resume (resumePhase)
  waiting_quota --> any: now >= resumeAt
  needs_auth --> any: user reconnects
  failed --> any: user "Retry"
```

Phase details (each `step()` = one bounded network batch, then persist):

| Phase | One step does | Exit |
|---|---|---|
| `resolving_target` | a chosen playlist → verify via `getPlaylist`, `failed` if gone. Otherwise link lookup → verify via `isInLibrary` and `getPlaylist`; else `findPlaylistsByName`; 0 → `create=true`; 1 → use; >1 → pick max `trackCount` (UI may override before start) | `reading_source` |
| `reading_source` | `getEntries(source, sourceCursor)`; append | when `next === null`: dedupe source, fill `matchQueue` |
| `reading_target` | `getEntries(target, targetCursor)` | when done |
| `matching` | within one service only unplayable tracks are queued, because `reading_source` used each playable track as its own match. Take ≤ `maxSearchBatch` ids from `matchQueue` (cache hits are resolved without network, unlimited per step; a cached `medium` match that is not in the target yet is searched again, so that review can show it); `searchBatch`; score; re-queue `remaining` | queue empty |
| `planning` | pure `buildSyncPlan` | review or `removing` |
| `removing` | ≤ `maxRemoveBatch` from `toRemove`, then Spotify `reinserts` one per step | cursors at end |
| `adding` | if `target.create`: `createPlaylist({ name, initialTrackIds: first batch on InnerTube })`, persist `playlistId` + link **immediately**; then `addTracks` ≤ `maxAddBatch` | `addCursor === toAdd.length` |
| `verifying` | re-read target (one page per step) and compute missing = `toAdd` − present; if non-empty, wait 5 s and read it all once more; if still non-empty and this is the first retry, set `toAdd = missing`, `addCursor = 0`, go back to `adding` once | `completed` |

Unplayable tracks (`playable: false` in the source), between any two services:
- They are searched and scored with the normal thresholds, and a `medium` match is reviewed like any other. Within one service the track itself is never a candidate (the engine filters it out, and Spotify search leaves it out so that its fallback queries still run).
- Without a match the result has `reason: 'unplayable'`: no review, not cached, and nothing is added. A greyed-out track is never added to the target.
- Spotify gives local files and removed items no id, so theirs is made from the position (`local:<n>`, `unavailable:<n>`). The match cache keys them by title, artists and duration (`matchCacheKey`), so that a later sync reuses the match and the user's review choice for the same file.
- The result screen, the review list and the export tell a local file from a track that is no longer available (`NotFoundRow.reason`: `local_file` / `unavailable`).

Idempotency guards:
- Before `createPlaylist`, call `findPlaylistsByName` again; if one now exists that is not in `target.sameNameIds`, use it (protects against crash after create but before persist). Playlists that had the name before the job started are left alone, because the user chose a new playlist.
- On every resume into `adding`/`removing`, also after a plain pause (it can cut off a request the service already applied), re-run `reading_target` first and rebuild the plan from the stored matches. If the playlist isn't created yet, the create guard does this job instead.

Reads after writes: a service may still show the old state for a moment. `lastWriteAt` is set on every write attempt, also one that failed or was aborted, and on resume into `adding`/`removing` (the app may have died before recording it). The first page of `reading_target` and `verifying`, the create guard's name lookup and the `not_found` confirmation wait until 5 s after it, with an abortable sleep.

Chosen playlist: a target with `resolvedBy: 'user'` and `create: false` is the existing playlist the user saw on the confirm screen. The job writes to it or to nothing. If it is gone, in any phase, the job is `failed` with `not_found`; a retry checks the same playlist again. Nothing is created, and no other playlist is looked up. It keeps `pendingReinserts`, so a retry can restore them if the playlist is back, and a cancel still ends `cancelled`. A chosen playlist that is the source playlist fails with `invalid_input` (D22).

`not_found` on the target: confirm with `getPlaylist` first. Only if that also says `not_found` is a target that the user did not choose resolved again (§9). If the playlist is there, the job is `failed` with the original error and keeps `target`, `linkId` and `pendingReinserts`, so a retry re-reads the target and restores what is missing.

Reinsert safety (Spotify): removing one duplicate deletes every occurrence of a track, so an interruption before the reinsert could lose it.
- When a plan is stored, set `pendingReinserts = plan.reinserts`. `runJob` persists this before any DELETE. Drop each entry only after its reinsert succeeds.
- `restartFromTargetRead` keeps `pendingReinserts`. The rebuilt plan reinserts every pending track that is missing from the freshly read target, whether or not it is in the source playlist and whatever `removeDuplicates` is.
- Resuming a `failed` job in `removing` always re-reads the target first.
- Cancelling while `pendingReinserts` is non-empty, in any phase, sets `cancelRequested`, re-reads the target, restores missing tracks without any other write, then becomes `cancelled`.

### 7.3 Runner

```ts
export interface EngineDeps {
  providers: Record<ProviderId, MusicProvider>;
  store: KeyValueStore;          // dataStore
  matchCache: MatchCacheStore;   // get/set per provider pair
  now: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>; // default: a timer
}
export async function step(job: SyncJob, deps: EngineDeps, signal: AbortSignal): Promise<SyncJob>;
export async function runJob(job: SyncJob, deps: EngineDeps, opts: {
  signal: AbortSignal;
  onProgress: (job: SyncJob) => void;
}): Promise<SyncJob>; // loops step() + persist until terminal or paused-like phase
```

Progress for the UI: `{ phase, done, total }` derived from cursors (`sourceTracks.length / playlist.trackCount`, `matches / sourceCount`, `addCursor / toAdd.length`).

## 8. Retry, backoff, throttling (`util/`)

```ts
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts?: {
  maxAttempts?: number;   // default 5
  baseMs?: number;        // default 1000
  maxMs?: number;         // default 30000
  signal?: AbortSignal;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Promise<T>;
```
- Retries only `ProviderError` with `retryable: true` (`network`, `timeout`, `rate_limited`, `upstream_error` 5xx).
- POST requests are retried only on `rate_limited` unless the caller opts in, because any other failure may hide a write that succeeded (roadmap D25).
- Delay = `retryAfterMs` if present, else full jitter `random(0, min(maxMs, baseMs·2^attempt))`.
- `rate_limited` with `retryAfterMs > 60 s` is not retried inline → job `paused` with `resumeAt`.

`Throttle` = token bucket, one instance per upstream:

| Upstream | Rate | Burst | Notes |
|---|---|---|---|
| Spotify API (client → api.spotify.com) | 4 req/s | 4 | Rolling-window limit is unpublished; honor `Retry-After`. |
| `/api/yt/search` (client → function) | 1 call/s | 1 | Function internally runs its ≤10 queries with concurrency 2 (~2–3 InnerTube req/s). |
| `/api/yt/*` writes | 1 call/s | 1 | |
| YouTube Data API | 5 req/s | 5 | Quota, not rate, is the constraint. |
| `/api/apple/*` | 2 req/s | 2 | |

## 9. Error taxonomy (`errors.ts`)

```ts
export type SyncErrorCode =
  | 'network'             // fetch threw / offline                      retryable
  | 'timeout'             // client abort after 15 s or function deadline retryable
  | 'rate_limited'        // HTTP 429 (no quota reason)                 retryable (Retry-After)
  | 'quota_exceeded'      // Spotify 429 reason QUOTA_EXCEEDED, YT 403 quotaExceeded → waiting_quota
  | 'auth_expired'        // 401; engine refreshes once then needs_auth
  | 'auth_invalid'        // refresh failed / revoked                   → needs_auth
  | 'cookie_invalid'      // InnerTube says not logged in / 401         → fallback or needs_auth
  | 'forbidden'           // 403 other (not owner, Spotify user not allowlisted)
  | 'not_found'           // playlist deleted/unavailable
  | 'backend_unavailable' // InnerTube/Apple scrape broke (parse error, unexpected shape)
  | 'unsupported'         // capability missing
  | 'invalid_input'       // bad URL, validation failure (400)
  | 'upstream_error'      // 5xx                                         retryable
  | 'unknown';

export interface SyncErrorInfo {
  code: SyncErrorCode;
  provider?: ProviderId;
  message: string;        // human-readable, no secrets
  status?: number;
  retryAfterMs?: number;
  at: number;
}

export class ProviderError extends Error {
  readonly code: SyncErrorCode;
  readonly provider?: ProviderId;
  readonly retryable: boolean;
  readonly status?: number;
  readonly retryAfterMs?: number;
  constructor(init: Omit<SyncErrorInfo, 'at'> & { retryable?: boolean; cause?: unknown });
}

/** Maps an HTTP response to a ProviderError (shared by all providers and the functions client). */
export async function errorFromResponse(res: Response, provider: ProviderId): Promise<ProviderError>;
```

Engine reactions:
- `quota_exceeded` → `waiting_quota`, `resumeAt` = Spotify `Retry-After` / YT next midnight America/Los_Angeles (+1 min).
- `cookie_invalid` or `backend_unavailable` from YT writes twice consecutively → if Google connected: set `ytBackend='data-api'`, emit banner event, continue; else `needs_auth`.
- `not_found` on target in `adding`, confirmed by `getPlaylist` (§7.2) → clear link, set `target.create = true`, restart at `resolving_target` (once). A playlist the user chose → `failed` instead (§7.2).
- `forbidden` on Spotify → `failed` with message "Your Spotify account isn't on this app's allowlist (Spotify Personal tier allows 5 users)".

## 10. Testing requirements
- `normalize.test.ts`: table tests for every rule in §4.1 (≥ 40 cases incl. "Song (feat. X) - 2011 Remaster", "Artist - Song (Official Video)", "Song - Live at Wembley", "Song (Remix)" vs "Song").
- `score.test.ts`: thresholds, ISRC short-circuit, version penalty.
- `dedupe.test.ts`, `plan.test.ts`: Spotify reinsert logic, YT entryIds.
- `engine.test.ts`: full run with `FakeProvider` (800 tracks), pause/resume at every phase, crash-after-create idempotency, quota → `waiting_quota` → resume, backend switch.
- Provider tests: recorded JSON fixtures in `packages/core/test/fixtures/<provider>/` with a fake `fetch`.
