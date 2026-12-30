# Architecture

Status: accepted (Phase 1). Decisions live in [`docs/adr/`](adr/). Domain types in [`core-domain.md`](core-domain.md), provider details in [`providers/`](providers/), serverless API in [`functions.md`](functions.md).

## 1. Overview

Playlister is a **client-heavy** app. The Expo app (web + Android) owns all user state and orchestrates every sync. A few stateless Netlify functions exist only where the browser/phone cannot talk to an upstream directly (a secret is needed, CORS blocks it, or the upstream needs a Node-only library). There is **no database and no server-side session**.

```mermaid
flowchart LR
  subgraph Client["apps/app (Expo: web + Android)"]
    UI["Screens (expo-router)\n+ packages/ui"]
    Engine["Sync engine\n(packages/core)"]
    Store[("Local storage\nSecureStore / localStorage\nAsyncStorage (jobs, links, match cache)")]
    UI --> Engine
    Engine <--> Store
  end

  subgraph Netlify["Netlify (static site + functions)"]
    Static["Static web export\n(apps/app/dist)"]
    FG["/api/google/*\ntoken exchange + refresh"]
    FA["/api/apple/*\ntoken scrape + catalog proxy"]
    FY["/api/yt/*\nyoutubei.js (InnerTube)"]
  end

  Spotify[("Spotify Web API\napi.spotify.com")]
  GoogleAuth[("Google OAuth\noauth2.googleapis.com")]
  YTData[("YouTube Data API v3\nwww.googleapis.com/youtube/v3")]
  InnerTube[("YouTube Music InnerTube\nmusic.youtube.com/youtubei/v1")]
  Apple[("Apple Music\nmusic.apple.com + amp-api.music.apple.com")]

  Engine -- "PKCE + Bearer (direct, CORS ok)" --> Spotify
  Engine -- "Bearer (direct, CORS ok)\nfallback writes only" --> YTData
  Engine --> FG --> GoogleAuth
  Engine --> FA --> Apple
  Engine -- "X-YT-Cookie header per request" --> FY --> InnerTube
  Client -. "loads" .-> Static
```

## 2. Package boundaries

| Workspace | Name | Depends on | Must NOT import | Responsibility |
|---|---|---|---|---|
| `packages/core` | `@playlister/core` | nothing at runtime | `react`, `react-native`, `expo-*`, `youtubei.js`, any HTTP lib, Node built-ins | Domain types, provider interface, provider **clients** (Spotify, YT Data API, function-backed YT InnerTube + Apple clients) built on an injected `fetch`, normalization, matching, dedupe, diff/plan, sync engine state machine, retry/throttle utilities, `KeyValueStore` interface. 100% unit-testable in Vitest with fake `fetch`. |
| `packages/ui` | `@playlister/ui` | `react`, `react-native` (peer) | `@playlister/core`, `expo-router`, network code | Design tokens + presentational components (specs in `docs/design/`). Ships TS source, no build step. |
| `apps/app` | `@playlister/app` | `@playlister/core`, `@playlister/ui`, Expo libs | `youtubei.js`, Node built-ins | Routes/screens, auth flows (`expo-auth-session`), platform storage adapters, wiring of core providers, background-safe job runner hook. |
| `netlify/functions` | `@playlister/functions` | `@playlister/core` (types + normalizers), `youtubei.js`, `zod`, `@netlify/functions` (types) | `react*`, `expo-*` | Stateless HTTP handlers (see `functions.md`). Each request must finish in **< 8 s** wall time. |

Rules:
- `core` and `ui` export **TypeScript source** (`"exports": { ".": "./src/index.ts" }`). Metro (app) and esbuild (Netlify) transpile them. No `build` step for libraries ⇒ faster CI and no stale `dist/`.
- Dependency direction: `app → core, ui`; `functions → core`. Never `core → anything`.
- Shared wire types for function requests/responses live in `packages/core/src/api/*.ts` so the client and functions agree at compile time.

## 3. Data flow for one sync

Example: Spotify playlist "Road Trip" (800 tracks) → YouTube Music, InnerTube backend.

1. **Select**: user picks source playlist (Spotify `GET /me/playlists`, paged 50) and target provider.
2. **Create job**: engine creates a `SyncJob` (id = ULID-like string), persists it to `AsyncStorage` key `job:<id>`, phase `resolving_target`.
3. **Resolve target** (never duplicate a playlist):
   1. `links` store has `spotify:<srcId> → youtube-music:<tgtId>` and that playlist still exists → use it.
   2. else `findPlaylistByName("Road Trip")` on target (owned playlists only, normalized-name compare) → use it (if several, ask the user to pick; default = the one with most tracks).
   3. else mark `target.create = true` (playlist is created lazily in `adding`, with the first batch).
   The link is saved as soon as a target id is known.
4. **Read source**: page through source entries (Spotify 100/page) → `Track[]`; persist cursor after every page.
5. **Read target** (if it exists): page through target entries (`/api/yt/playlist-items`, ~100/page incl. `setVideoId`) → `PlaylistEntry[]`.
6. **Match**: for each unique source track (source deduped first), look up the local **match cache**; otherwise batch-search the target (`/api/yt/search`, 10 queries/call, ≤ 8 s). Score candidates (ISRC → fuzzy). Persist after each batch.
7. **Plan**: `buildSyncPlan()` → `toRemove` (duplicate occurrences already in target, only when the user turned on "Remove duplicates in target"), `toAdd` (matched target ids not already present, in source order), `unmatched`.
8. **Review** (optional, UI): user can fix low-confidence/unmatched tracks; overrides go into the match cache.
9. **Apply**: remove duplicates first, if enabled (`/api/yt/playlist-remove`, ≤ 100 per call), then add (`/api/yt/playlist-add` or `/api/yt/playlist-create` for the first batch, ≤ 100 per call). Persist `addCursor` after each call.
10. **Verify**: re-read target count; mark `completed`; write a history entry.

An 800-track copy ≈ 8 source pages + 80 search calls + 8 add calls ≈ 100 requests ≈ 2–4 minutes at the throttles in `core-domain.md §8`. The engine is resumable at every step (`core-domain.md §7`).

If the target backend is the **YouTube Data API** fallback, step 9 uses one `playlistItems.insert` per track (50 quota units each). When quota is exhausted the job enters `waiting_quota` with `resumeAt` = next midnight America/Los_Angeles and resumes automatically next time the app is open after that instant.

## 4. Where each secret lives

| Secret / credential | Lives in | Sent to | Notes |
|---|---|---|---|
| Spotify client ID | `EXPO_PUBLIC_SPOTIFY_CLIENT_ID` (build-time, public) | Spotify | Public by design (PKCE, no secret). |
| Spotify access + refresh token | Client secure storage | `api.spotify.com`, `accounts.spotify.com` | Refresh via PKCE refresh grant (no secret). Refresh tokens rotate: always store the new one. |
| Google OAuth client ID | `EXPO_PUBLIC_GOOGLE_CLIENT_ID` (public) + Netlify env `GOOGLE_CLIENT_ID` | Google | Same "Web application" client for web and Android. |
| Google OAuth client secret | **Netlify env only** `GOOGLE_CLIENT_SECRET` | `oauth2.googleapis.com` from `/api/google/*` | Never shipped to the client, never in git. |
| Google access + refresh token | Client secure storage | Data API direct; refresh via `/api/google/refresh` | Function is a pass-through; it does not log or store tokens. |
| YouTube Music cookie | Client secure storage | `/api/yt/*` as header `X-YT-Cookie` (HTTPS) | Never persisted or logged server-side. Treat as a password (it is full account access). |
| Apple Music web token | Netlify function memory (module-scope cache) | `amp-api.music.apple.com` | Scraped from public JS; never sent to the client. |
| Netlify auth token / site id | GitHub Actions secrets | Netlify API (CI only) | |
| Android keystore + passwords | GitHub Actions secrets | Gradle (CI only) | Keystore file never committed (`*.keystore`, `*.jks` in `.gitignore`). |

## 5. Client storage (no database)

All persistence goes through `KeyValueStore` (interface in `core`, adapters in `apps/app/src/storage/`):

| Store | Android | Web | Contents |
|---|---|---|---|
| `secureStore` | `expo-secure-store` (Android Keystore-backed) | `localStorage` (prefixed `playlister.secure.`) | `auth:spotify`, `auth:google`, `auth:ytcookie` — each value is small JSON (< 2 KB; SecureStore values should stay small). |
| `dataStore` | `@react-native-async-storage/async-storage` | same lib (uses `localStorage` on web) | `jobs:index` (string[] of job ids), `job:<id>` (SyncJob JSON), `links` (PlaylistLink[]), `match:<srcProvider>:<tgtProvider>` (match cache map, chunked per 500 entries if > 1 MB), `settings`, `history` (last 50). |

Notes:
- Web `localStorage` is not encryption; this is acceptable for a personal tool and is stated on the "Connect YouTube Music" screen. Tokens are cleared on "Disconnect".
- Android AsyncStorage has a default ~6 MB total cap; we stay far below it by pruning `job:*` entries 7 days after completion and keeping only `MatchCacheEntry` (≈ 120 bytes each).
- Nothing is stored server-side. Clearing app data = full reset.

## 6. Runtime environments

| Env | URL | OAuth works? |
|---|---|---|
| Local web | `http://127.0.0.1:8081` (`expo start --web`), functions via `netlify dev` on `http://127.0.0.1:8888` | Yes (loopback redirect URIs registered) |
| PR preview | `https://pr-<n>--<site>.netlify.app` | **No** (dynamic URL can't be registered). Use for UI review only. |
| Main | `https://main--<site>.netlify.app` | Yes (registered) |
| Production | `https://<site>.netlify.app` | Yes |
| Android APK | `playlister://` scheme; API base `EXPO_PUBLIC_API_BASE_URL` = production URL (test builds: the `main` deploy) | Yes |

Netlify **production** deploys cost 15 credits each on the free plan (300 credits/month, sites pause when exhausted), so production deploys happen on `v*` tags / manual dispatch only; every push to `main` deploys to the free `main--` alias. See [`ci.md`](ci.md) and ADR 0007.

## 7. Cross-cutting rules

- Every network call in `core` takes an `AbortSignal` and goes through `withRetry` + the provider's `Throttle`.
- Every function validates input with `zod`, returns JSON `{ error: { code, message, retryAfterMs? } }` on failure using the `SyncErrorCode` taxonomy, and enforces an internal 8 s deadline (returns partial results with a continuation instead of timing out).
- Logs never include tokens, cookies or full request bodies.
- Apple Music is read-only. YouTube Music write backend = `innertube` (default) or `data-api` (fallback) — ADR 0004.
