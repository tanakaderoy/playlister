# Spotify provider

Official Web API, called **directly from the client** (CORS supported). Authorization Code + PKCE, no client secret. Implementation: `packages/core/src/providers/spotify/`.

Policy state (verified 2026-12-29 against Spotify changelogs Feb/Mar/Dec 2026):
- Development Mode was renamed **Personal tier** (Dec 2026). Personal tier: Spotify **Premium required**, **one Personal client id per developer**, **max 5 authorized users** per client id, quota counted per developer account (shared across your Personal apps).
- Playlist track endpoints moved from `/tracks` to **`/items`** (old routes removed). `POST /users/{id}/playlists` removed → use **`POST /me/playlists`**. `GET /users/{id}/playlists` removed → `GET /me/playlists`.
- `GET /search` `limit` max is now **10** (default 5).
- Track `external_ids` (ISRC) was removed in Feb 2026 and **restored** in Mar 2026.
- `GET /playlists/{id}/items` can read accessible playlists not owned by the user (Dec 2026 correction); Spotify-owned editorial playlists return 404.

## 1. Developer dashboard setup (user does this once)
1. Log in at <https://developer.spotify.com/dashboard> with a **Premium** account → **Create app**.
2. Name `Playlister`, description "Personal playlist sync". APIs used: **Web API**.
3. Redirect URIs (exact match required; add all):
   - `https://<site>.netlify.app/oauth/spotify`
   - `https://main--<site>.netlify.app/oauth/spotify`
   - `http://127.0.0.1:8081/oauth/spotify` (local web; `localhost` is **not** allowed, loopback must be an IP with a port)
   - `playlister://oauth/spotify` (Android)
4. Save → copy **Client ID** → GitHub repo variable `EXPO_PUBLIC_SPOTIFY_CLIENT_ID` and local `apps/app/.env` (see `functions.md` §`.env.example`).
5. **User Management** tab → add each user's name + Spotify account email (max 5). Users not listed get 403 from the API.

## 2. Auth flow (PKCE)
Use `expo-auth-session` (`useAuthRequest` with `usePKCE: true`, `responseType: 'code'`). Discovery:
```ts
const discovery = {
  authorizationEndpoint: 'https://accounts.spotify.com/authorize',
  tokenEndpoint: 'https://accounts.spotify.com/api/token',
};
```
1. Generate `code_verifier` (43–128 chars) + `code_challenge = base64url(sha256(verifier))` (done by expo-auth-session).
2. Open `GET https://accounts.spotify.com/authorize?client_id=…&response_type=code&redirect_uri=<platform uri>&code_challenge_method=S256&code_challenge=…&state=<random>&scope=<scopes>`.
   - Redirect URI: web = `${window.location.origin}/oauth/spotify`; Android = `playlister://oauth/spotify` (`AuthSession.makeRedirectUri({ scheme: 'playlister', path: 'oauth/spotify' })`).
3. On redirect, verify `state`, then `POST https://accounts.spotify.com/api/token` (form-encoded): `grant_type=authorization_code&code=…&redirect_uri=…&client_id=…&code_verifier=…`.
   → `{ access_token, token_type: "Bearer", scope, expires_in: 3600, refresh_token }`.
4. Refresh: `POST /api/token` `grant_type=refresh_token&refresh_token=…&client_id=…` → new `access_token` and **possibly a new `refresh_token` (store it if present)**.
5. Store `{ accessToken, refreshToken, expiresAt, scope, userId }` as JSON in `secureStore` key `auth:spotify`. Refresh when `expiresAt - now < 60 s`.
6. `GET https://api.spotify.com/v1/me` → `{ id, display_name }` (product/country/email fields were removed in 2026; do not rely on them).

Scopes: `playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private`.

## 3. Endpoints (base `https://api.spotify.com/v1`, header `Authorization: Bearer <token>`)

| Purpose | Request | Notes |
|---|---|---|
| List my playlists | `GET /me/playlists?limit=50&offset=N` | Paging object `{ items: SimplifiedPlaylist[], next, total }`. `isOwned = item.owner.id === me.id \|\| item.collaborative`. Item `items.total` (renamed from `tracks`) is only present for own playlists. |
| Playlist metadata | `GET /playlists/{id}?fields=id,name,description,owner(id),public,snapshot_id,images,external_urls,items(total)` | |
| Playlist entries | `GET /playlists/{id}/items?limit=100&offset=N&fields=next,total,items(is_local,item(id,name,uri,duration_ms,explicit,is_playable,external_ids(isrc),artists(name),album(name),type))` | `limit` 1–100. Use `item` (not deprecated `track`). Skip `item === null` / `type === 'episode'`; `is_local` → `playable=false`. Cursor = `next` URL or offset string. |
| Find by name | page `GET /me/playlists` (all pages, ≤ 50/page) and compare `normalizePlaylistName` | No server-side name search for own playlists. Cache the list for the job. |
| Create playlist | `POST /me/playlists` body `{ "name": "...", "public": false, "description": "Synced by Playlister" }` | → `201` Playlist (`id`, `snapshot_id`). |
| Add items | `POST /playlists/{id}/items` body `{ "uris": ["spotify:track:…", …], "position": 12? }` | **Max 100 uris.** → `{ snapshot_id }`. Omit `position` to append. |
| Remove items | `DELETE /playlists/{id}/items` body `{ "items": [{ "uri": "spotify:track:…" }], "snapshot_id": "…" }` | **Max 100.** Removes **all occurrences** of each uri (see core-domain §5 reinsert rule). Body key is `items` (was `tracks` before 2026). |
| Search (ISRC) | `GET /search?type=track&limit=5&q=isrc:USUM71703861` | `tracks.items[]`. |
| Search (fuzzy) | `GET /search?type=track&limit=10&q=track:"<title>" artist:"<artist>"` | **limit max 10**, `q` max 250 characters. Optional `best_match=true` (Dec 2026) — not needed. |
| Several tracks | `GET /tracks?ids=…` (≤ 50) | Restored for Personal tier in Dec 2026; not required by our flow. |

Mapping → `Track`: `{ id, provider:'spotify', title: name, artists: artists.map(a=>a.name), album: album.name, durationMs: duration_ms, isrc: external_ids?.isrc?.toUpperCase(), explicit, playable: !is_local && is_playable !== false, url: external_urls.spotify }`. Track ids for add/remove are converted to `spotify:track:<id>`.

## 4. Rate limits & quotas
- Rate limit: rolling 30-second window, numbers unpublished. HTTP **429** without `reason` → wait `Retry-After` seconds (header) then retry (≤ 5 attempts).
- Quota: Personal-tier quotas are bucketed per endpoint group per developer account, limits unpublished. HTTP **429 with body `reason: "QUOTA_EXCEEDED"`** → `quota_exceeded`: stop calling, `waiting_quota` until `Retry-After`.
- Our throttle: 4 req/s. An 800-track Spotify → Spotify-target sync ≈ 8 reads + ≤ 800 searches (most ISRC hits are 1 call) + 8 adds ≈ 820 calls ≈ 3.5 min.

## 5. Error mapping
| HTTP | Code |
|---|---|
| 400 | `invalid_input` |
| 401 | `auth_expired` (refresh once) |
| 403 | `forbidden` (often: user not in User Management allowlist, or not Premium) |
| 404 | `not_found` |
| 429 (`reason: QUOTA_EXCEEDED`) | `quota_exceeded` |
| 429 | `rate_limited` |
| 5xx | `upstream_error` |

## 6. Uncertainties
- Whether the Premium requirement applies to every authorized user or only the app owner is not stated by Spotify. Assume all users need Premium.
- Endpoint restrictions for pre-Feb-2026 dev apps were "postponed"; a new app is created under the new rules, so the doc above targets them.
