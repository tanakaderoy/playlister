# Netlify functions (`netlify/functions`)

Stateless TypeScript handlers using the modern Netlify Functions API (`export default async (req: Request, ctx: Context) => Response` + `export const config: Config = { path }`). Shared code in `netlify/functions/lib/`, entries in `netlify/functions/handlers/*.mts` (one file per route). Wire types (`*Request`, `*Response`) live in `packages/core/src/api/` and are imported by both sides.

## 1. Platform facts (Netlify docs, checked 2026-12-29)
- Synchronous functions: documented limit **60 s**, 1024 MB, 6 MB buffered payload. Project rule: **every handler must return within 8 s** (CLAUDE.md budgets 10 s). Each handler gets a `deadline = Date.now() + 8000` and stops starting new upstream calls after `deadline - 1500`.
- Runtime: matches build Node version if it's a supported Lambda runtime, else Node 24. We build with Node 24 ⇒ `nodejs24.x`. Do **not** set `AWS_LAMBDA_JS_RUNTIME` unless needed.
- `.mts` files are always ESM (needed for `youtubei.js`, which is ESM-only).
- Default region `cmh` (US East, Ohio). Region selection is Pro-only; keep default.
- Free plan: 300 credits/month; compute 10 credits/GB-hour; web requests 2 credits/10k. Our usage is negligible (< 5 credits/month for personal use).

## 2. `netlify.toml` (repo root)
```toml
[build]
  # Builds happen in GitHub Actions; Netlify auto-builds are disabled in the UI.
  publish = "apps/app/dist"
  command = "echo 'built in CI'"

[functions]
  directory = "netlify/functions/handlers"
  node_bundler = "esbuild"
  # youtubei.js is ESM with dynamic imports; bundle it. If bundling breaks, move it here:
  # external_node_modules = ["youtubei.js"]

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200

[[headers]]
  for = "/*"
  [headers.values]
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "strict-origin-when-cross-origin"
    X-Frame-Options = "DENY"
```
Function paths are declared in each handler's `config.path` (they take precedence over the SPA redirect).

## 3. Common conventions (`netlify/functions/lib/http.ts`)
- **Request/response**: JSON, `Content-Type: application/json; charset=utf-8`. GET for idempotent reads with small inputs, POST otherwise.
- **Validation**: `zod` schema per route; failure → `400 { error: { code: 'invalid_input', message } }`.
- **Error body** (all routes): `{ "error": { "code": SyncErrorCode, "message": string, "retryAfterMs"?: number } }` with HTTP status: `invalid_input` 400, `cookie_invalid`/`auth_invalid` 401, `forbidden` 403, `not_found` 404, `rate_limited`/`quota_exceeded` 429 (+ `Retry-After` header), `backend_unavailable` 502, `upstream_error` 502, `timeout` 504.
- **CORS**: web app calls same-origin; Android's native fetch ignores CORS. Still answer preflight for local dev: allow origins from env `ALLOWED_ORIGINS` (comma-separated; default `http://127.0.0.1:8081`). Headers: `Access-Control-Allow-Origin: <matched origin>`, `Access-Control-Allow-Methods: GET,POST,OPTIONS`, `Access-Control-Allow-Headers: Content-Type, X-YT-Cookie`, `Access-Control-Max-Age: 86400`, `Vary: Origin`. `OPTIONS` → 204.
- **Secrets hygiene**: never log request headers/bodies; log `{ route, status, ms, code }` only. `Cache-Control: no-store` on every response.
- **Cookie**: header `X-YT-Cookie` (raw cookie string). Max 8 KB. Never echoed, logged or stored.

## 4. Routes

### 4.1 `GET /api/health`
→ `200 { "ok": true, "version": "<git sha>" }` (`COMMIT_REF` env, set by CI deploy via `--message`/env; else `"dev"`).

### 4.2 `POST /api/google/token`
Exchange an auth code (Data API fallback).
```jsonc
// in
{ "code": "4/0A…", "codeVerifier": "…", "redirectUri": "https://<site>/oauth/google" }
// out 200
{ "accessToken": "ya29…", "expiresIn": 3599, "refreshToken": "1//0g…", "scope": "https://www.googleapis.com/auth/youtube" }
```
Upstream: `POST https://oauth2.googleapis.com/token` form: `grant_type=authorization_code, code, code_verifier, redirect_uri, client_id=GOOGLE_CLIENT_ID, client_secret=GOOGLE_CLIENT_SECRET`. `redirectUri` must be in an allowlist built from `ALLOWED_REDIRECT_ORIGINS` (+ `/oauth/google`). Upstream 400 `invalid_grant` → 401 `auth_invalid`.

### 4.3 `POST /api/google/refresh`
```jsonc
// in
{ "refreshToken": "1//0g…" }
// out 200
{ "accessToken": "ya29…", "expiresIn": 3599, "scope": "…" }
```
Upstream `grant_type=refresh_token`. `invalid_grant` → 401 `auth_invalid` (7-day Testing-mode expiry).

### 4.4 `GET /api/apple/playlist?url=<encoded share url>`
→ `200 { "playlist": Playlist, "storefront": "us" }` (`Playlist.provider = 'apple-music'`, `isOwned: false`, `trackCount` if known). Upstream: token (cached) + `GET /v1/catalog/{sf}/playlists/{id}`.

### 4.5 `GET /api/apple/tracks?sf=us&id=pl.xxx&offset=0`
→ `200 { "entries": PlaylistEntry[], "next": "100" | null }` (page of 100). Cursor = offset string.

### 4.6 `GET /api/yt/whoami` (header `X-YT-Cookie` required)
→ `200 { "loggedIn": true, "name": "…", "channelId": "UC…" | null }` or 401 `cookie_invalid`. Used to validate a pasted cookie.

### 4.7 `POST /api/yt/search` (cookie optional)
```jsonc
// in (1–10 queries)
{ "queries": [ { "key": "spotify:4uLU6hMCjMI75M1A2tKUQC", "q": "rick astley never gonna give you up", "filter": "song" } ] }
// out 200
{ "results": [ { "key": "spotify:4uLU6hMCjMI75M1A2tKUQC", "candidates": [Track, …≤5] } ],
  "remaining": [] }   // keys not processed before the 8 s deadline; client re-queues them
```
`filter`: `"song" | "video"`. Concurrency 2 inside the function. Candidates are already mapped to `Track` (core mapper `mapYtMusicItem`), scoring happens on the client.

### 4.8 `GET /api/yt/playlists?cursor=` (cookie required)
→ `200 { "items": Playlist[], "next": string | null }` (library playlists; `isOwned` best-effort, see providers/youtube-music.md A1).

### 4.9 `POST /api/yt/playlist-items` (cookie required for private playlists)
```jsonc
// in
{ "playlistId": "PLxxxx", "cursor": null, "positionOffset": 0 }   // cursor = InnerTube continuation token; positionOffset = entries already read
// out 200
{ "playlist": Playlist | null,              // only on first page
  "entries": [ { "track": Track, "position": 0, "entryId": "<playlistSetVideoId>" } ],
  "next": "4qmFsgK…" | null }
```
POST because continuation tokens are long. `position = positionOffset + index in page`. One InnerTube page (~100 items) per call.

### 4.10 `POST /api/yt/playlist-create` (cookie required)
```jsonc
// in
{ "name": "Road Trip", "description": "Synced by Playlister", "privacy": "PRIVATE", "videoIds": ["dQw4w9WgXcQ"] } // videoIds ≤ 100, may be []
// out 200
{ "playlist": Playlist }
```
Before creating, the function does **not** dedupe by name (the engine already did; keep functions dumb).

### 4.11 `POST /api/yt/playlist-add` (cookie required)
```jsonc
// in
{ "playlistId": "PLxxxx", "videoIds": ["…"] }   // 1–100
// out 200
{ "added": 100 }
```

### 4.12 `POST /api/yt/playlist-remove` (cookie required)
```jsonc
// in
{ "playlistId": "PLxxxx", "setVideoIds": ["56B44F6D10557CC6"] } // 1–100
// out 200
{ "removed": 1 }
```
Direct `browse/edit_playlist` with `ACTION_REMOVE_VIDEO` (see providers/youtube-music.md A1).

## 5. Environment variables

Netlify (site → Configuration → Environment variables; scopes: Functions; contexts: all):

| Name | Required | Example | Used by |
|---|---|---|---|
| `GOOGLE_CLIENT_ID` | yes (for fallback) | `1234-abc.apps.googleusercontent.com` | google/* |
| `GOOGLE_CLIENT_SECRET` | yes (for fallback) | `GOCSPX-…` | google/* |
| `ALLOWED_ORIGINS` | no | `http://127.0.0.1:8081,http://127.0.0.1:8888` | CORS |
| `ALLOWED_REDIRECT_ORIGINS` | yes | `https://<site>.netlify.app,https://main--<site>.netlify.app,http://127.0.0.1:8081` | google/token |

App build-time (`EXPO_PUBLIC_*` are inlined into the JS bundle — public values only): GitHub repo **variables** for CI, `apps/app/.env` locally.

| Name | Example |
|---|---|
| `EXPO_PUBLIC_SPOTIFY_CLIENT_ID` | `0123456789abcdef0123456789abcdef` |
| `EXPO_PUBLIC_GOOGLE_CLIENT_ID` | `1234-abc.apps.googleusercontent.com` |
| `EXPO_PUBLIC_API_BASE_URL` | `""` on web (same origin); `https://<site>.netlify.app` for Android builds |
| `EXPO_PUBLIC_WEB_ORIGIN` | `https://<site>.netlify.app` (Google redirect host used by Android) |

### `.env.example` (repo root; copy to `.env` for `netlify dev`, and to `apps/app/.env` for Expo)
```dotenv
# ---- Netlify functions (server-side; never prefix with EXPO_PUBLIC_) ----
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=replace-me
ALLOWED_ORIGINS=http://127.0.0.1:8081,http://127.0.0.1:8888
ALLOWED_REDIRECT_ORIGINS=http://127.0.0.1:8081

# ---- Expo app (public, inlined into the bundle) ----
EXPO_PUBLIC_SPOTIFY_CLIENT_ID=your-spotify-client-id
EXPO_PUBLIC_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
# Empty = same origin (web). Android/dev: URL where functions run, e.g. http://127.0.0.1:8888
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8888
EXPO_PUBLIC_WEB_ORIGIN=http://127.0.0.1:8081
```

## 6. Local development
- `yarn dev:functions` → `netlify dev --functions netlify/functions/handlers --offline` (serves functions on `:8888`).
- `yarn dev:web` → `expo start --web --port 8081` in `apps/app`; open **`http://127.0.0.1:8081`** (not `localhost`, Spotify requires loopback IP).
- Function unit tests: Vitest, calling the default export with a `new Request(...)` and a stubbed `fetch` (`vi.stubGlobal('fetch', …)`) and recorded InnerTube/Apple fixtures under `netlify/functions/test/fixtures/`.
