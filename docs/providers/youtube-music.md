# YouTube Music provider

One provider (`packages/core/src/providers/youtube-music/`), two write backends (ADR 0004):

| Operation | `innertube` backend (default) | `data-api` backend (fallback) |
|---|---|---|
| Search | `/api/yt/search` (InnerTube, anonymous) | same |
| List my playlists | `/api/yt/playlists` (cookie) | `GET youtube/v3/playlists?mine=true` |
| Read entries | `/api/yt/playlist-items` (cookie optional for public) | `GET youtube/v3/playlistItems` |
| Create | `/api/yt/playlist-create` | `POST youtube/v3/playlists` |
| Add | `/api/yt/playlist-add` (≤ 100 ids/call) | `POST youtube/v3/playlistItems` (1 id/call, 50 units) |
| Remove | `/api/yt/playlist-remove` (≤ 100 setVideoIds/call) | `DELETE youtube/v3/playlistItems?id=` (1/call, 50 units) |

YouTube Music playlists **are** YouTube playlists (ids `PL…`; YT Music's own "Liked Music" is `LM` and is read-only for us). Both backends address the same ids, so a job can switch backend mid-way.

---

## A. InnerTube backend (`youtubei.js@18.3.0` in Netlify functions)

### A1. Library facts (from reading the 18.3.0 package source)
- ESM-only (`"type": "module"`), `exports.node` → `dist/src/platform/node.js`. Runs on Node 22/24 ⇒ fine on Netlify functions (Node 24 runtime). Pure JS deps (`@bufbuild/protobuf`, `meriyah`, `fflate`); no native modules.
- Session: `Innertube.create({ cookie, retrieve_player: false, generate_session_locally: true, lang: 'en', location: 'US', fetch? })`. `retrieve_player: false` skips downloading the player JS (not needed: we never stream) ⇒ faster cold path. `generate_session_locally: true` avoids one extra network round-trip for visitor data (verify it still works logged-in; fall back to `false`).
- Signed-in requests: youtubei.js derives the `SAPISIDHASH` `Authorization` header from `SAPISID`/`__Secure-3PAPISID` in the cookie. Cookie must therefore include those.
- Brand accounts: `Innertube.create({ ..., on_behalf_of_user: '<pageId>' })` or `account_index`. v1 supports the default account only; note in UI.
- `session.logged_in` tells us whether the cookie was accepted ⇒ map `false` to `cookie_invalid`.
- `yt.music.search(query, { type: 'song' | 'video' })` → `Search` with `.songs` / `.videos` `MusicShelf`, items are `MusicResponsiveListItem` with `id` (videoId), `title`, `artists[{name}]`, `album{name}`, `duration{seconds}`, `item_type` (`'song' | 'video' | …`).
- `yt.playlist.create(title, videoIds, privacy?, description?)` → `{ success, playlist_id }` (uses `createPlaylistServiceEndpoint`; accepts initial video ids).
- `yt.playlist.addVideos(playlistId, videoIds)` → one `browse/edit_playlist` call with `ACTION_ADD_VIDEO` per id.
- `yt.playlist.removeVideos(playlistId, ids, useSetVideoIds)` exists **but re-reads the whole playlist on every call** and throws if any id is missing ⇒ **do not use it**. Instead call the endpoint directly:
  ```ts
  await yt.actions.execute('/browse/edit_playlist', {
    playlistId,
    actions: setVideoIds.map((setVideoId) => ({ action: 'ACTION_REMOVE_VIDEO', setVideoId })),
  });
  ```
- `yt.music.getPlaylist(id)` parses items as `MusicResponsiveListItem` but **does not expose `playlistSetVideoId`**, and its continuation lives inside a JS object (not serializable). Therefore `/api/yt/playlist-items` uses the raw endpoint:
  - First page: `yt.actions.execute('/browse', { browseId: 'VL' + playlistId, client: 'YTMUSIC' })`.
  - Next pages: `yt.actions.execute('/browse', { continuation: token, client: 'YTMUSIC' })`.
  - From the raw JSON take each `musicResponsiveListItemRenderer` (first page under `contents.twoColumnBrowseResultsRenderer.secondaryContents.sectionListRenderer.contents[0].musicPlaylistShelfRenderer.contents`; continuation pages under `onResponseReceivedActions[0].appendContinuationItemsAction.continuationItems`), read `playlistItemData.{videoId, playlistSetVideoId}` from the raw node, and parse display fields with `Parser.parseItem(node, YTNodes.MusicResponsiveListItem)`. The next token is the `continuationItemRenderer.continuationEndpoint.continuationCommand.token` of the last item. **These JSON paths are from current YT Music responses and must be confirmed with a recorded fixture in the first implementation ticket.**
- Listing own playlists: `yt.actions.execute('/browse', { browseId: 'FEmusic_liked_playlists', client: 'YTMUSIC' })` (YT Music "Library → Playlists" page; grid of `musicTwoRowItemRenderer`). Keep only editable ones (ids starting `PL`; exclude `LM`, `SE`). Ownership flag is not explicit; treat `PL…` playlists whose subtitle author equals the account name as owned (`/api/yt/playlists` returns `isOwned` best-effort; `playlist-add` errors with `forbidden` otherwise).

### A2. Cookie: how the user obtains it (shown in-app on the "Connect YouTube Music" screen)
1. On a desktop browser, open a **private/incognito window**, go to <https://music.youtube.com> and sign in.
2. Open DevTools → **Network**, filter `browse`, click any request to `music.youtube.com/youtubei/v1/browse`.
3. Under **Request Headers**, copy the full value of `cookie` (one long line containing `SAPISID=` and `__Secure-3PAPISID=`).
4. Close the private window **without signing out** (signing out invalidates the cookie).
5. Paste into Playlister. On Android the cookie still has to come from a desktop browser; transfer it with a synced clipboard or a note-to-self, then paste. The app validates it with `GET /api/yt/whoami` before saving to `secureStore` key `auth:ytcookie`.

Client-side validation before sending: must contain `SAPISID=` or `__Secure-3PAPISID=`; trim; reject if > 8 KB.

### A3. Limits
- No published quota. Batch sizes: add ≤ 100 ids per `edit_playlist` call (ytmusicapi uses the same), remove ≤ 100, search 1 query per InnerTube call.
- Throttle: function runs ≤ 10 searches with concurrency 2; client calls `/api/yt/search` ≤ 1/s ⇒ ~2–3 InnerTube req/s. On HTTP 429 or a "sorry"/captcha HTML response ⇒ `rate_limited` with `retryAfterMs: 30000`.
- Max playlist size on YouTube: 5,000 items. Engine refuses to add beyond 5,000 (`invalid_input`).
- Cost per 800-track sync (Netlify credits): ~100 function calls × ~2 s × 1 GB ≈ 0.06 GB-h ≈ 0.6 credits.

### A4. Error mapping (inside functions → JSON error code)
| Condition | Code |
|---|---|
| `session.logged_in === false` on a cookie-required route, or 401 | `cookie_invalid` |
| 403 on edit (`not editable`) | `forbidden` |
| 404 / `browse` returns alert "playlist does not exist" | `not_found` |
| 429 / "unusual traffic" / captcha | `rate_limited` |
| `ParsingError`, missing expected nodes | `backend_unavailable` |
| 5xx / fetch failure | `upstream_error` |

---

## B. YouTube Data API v3 backend

### B1. Google Cloud setup (user, once)
Parts scriptable with `gcloud`:
```sh
gcloud auth login
gcloud projects create playlister-<random6> --name="Playlister"
gcloud config set project playlister-<random6>
gcloud services enable youtube.googleapis.com
```
Console-only steps (the public OAuth consent screen and "Web application" OAuth clients cannot be created with `gcloud`):
1. <https://console.cloud.google.com/auth/branding> → **Get started**: app name `Playlister`, support email = yours, audience **External**, contact email → Create.
2. **Audience** → leave publishing status **Testing** → **Add users**: your Google account(s) (≤ 100).
3. **Data access** → **Add or remove scopes** → add `https://www.googleapis.com/auth/youtube` → Save.
4. **Clients** → **Create client** → type **Web application**, name `Playlister Web`:
   - Authorized JavaScript origins: `https://<site>.netlify.app`, `https://main--<site>.netlify.app`, `http://127.0.0.1:8081`
   - Authorized redirect URIs: `https://<site>.netlify.app/oauth/google`, `https://main--<site>.netlify.app/oauth/google`, `http://127.0.0.1:8081/oauth/google`
5. Copy client id → `EXPO_PUBLIC_GOOGLE_CLIENT_ID` (GitHub repo variable + local `.env`) **and** Netlify env `GOOGLE_CLIENT_ID`; client secret → Netlify env `GOOGLE_CLIENT_SECRET` (`netlify env:set GOOGLE_CLIENT_SECRET <value> --context production deploy-preview branch-deploy`).

We use **one Web client for web and Android** (no Android OAuth client, no SHA-1 registration). Android uses an HTTPS bounce page because Google does not accept custom-scheme redirect URIs for Web clients.

### B2. Auth flow
1. Client builds PKCE pair + `state` (JSON base64url `{ n: nonce, p: 'web' | 'native' }`).
2. Open `https://accounts.google.com/o/oauth2/v2/auth?client_id=…&redirect_uri=<origin>/oauth/google&response_type=code&scope=https://www.googleapis.com/auth/youtube&access_type=offline&prompt=consent&include_granted_scopes=true&code_challenge=…&code_challenge_method=S256&state=…`
   - Web: full-page or popup via `expo-auth-session`.
   - Android: `WebBrowser.openAuthSessionAsync(url, 'playlister://oauth/google')` with `redirect_uri = https://<prod site>/oauth/google`.
3. Google redirects to `/oauth/google?code&state`. The web route `apps/app/src/app/oauth/google.tsx`:
   - `state.p === 'native'` → immediately `window.location.replace('playlister://oauth/google?' + query)` (the auth session on Android catches it).
   - else hands `code` to the in-page flow.
4. Client → `POST /api/google/token { code, codeVerifier, redirectUri }` → function exchanges with `client_secret` at `https://oauth2.googleapis.com/token` → `{ accessToken, expiresIn, refreshToken, scope }`.
5. Store `auth:google` `{ accessToken, refreshToken, expiresAt }`. Refresh via `POST /api/google/refresh { refreshToken }`.
6. Testing-mode caveat: refresh tokens for External apps in Testing expire after **7 days** ⇒ `auth_invalid` → UI asks to reconnect.

### B3. Endpoints (base `https://www.googleapis.com/youtube/v3`, `Authorization: Bearer`, CORS-enabled ⇒ called directly from client)

| Purpose | Request | Quota units |
|---|---|---|
| My playlists | `GET /playlists?part=snippet,contentDetails&mine=true&maxResults=50&pageToken=` | 1 |
| Entries | `GET /playlistItems?part=snippet,contentDetails&playlistId=…&maxResults=50&pageToken=` → `items[].id` (= `entryId`), `contentDetails.videoId`, `snippet.title`, `snippet.videoOwnerChannelTitle` | 1 |
| Create | `POST /playlists?part=snippet,status` body `{ snippet: { title, description }, status: { privacyStatus: 'private' } }` | 50 |
| Add | `POST /playlistItems?part=snippet` body `{ snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } }` | 50 |
| Remove | `DELETE /playlistItems?id=<playlistItemId>` | 50 |

Reads in this backend still prefer InnerTube when a cookie is present (0 quota); Data API reads are used only without a cookie.

### B4. Quota strategy
- Default 10,000 units/day per Google Cloud project, reset at **midnight America/Los_Angeles**. Budget 9,500 (headroom): 1 create (50) + list calls (~20) ⇒ ≈ **188 adds/day**. 800 tracks ⇒ ~5 days.
- Engine keeps `job.quota = { day, unitsUsed }`, increments before each call, and moves to `waiting_quota` when the next call would exceed the budget, with `resumeAt` = next PT midnight + 60 s.
- API error `403` with `error.errors[0].reason === 'quotaExceeded'` (or `dailyLimitExceeded`) ⇒ `quota_exceeded` regardless of local count.
- `409 SERVICE_UNAVAILABLE` / `500` / `503` on insert are transient ⇒ retry (inserts are not idempotent: on retry after an ambiguous failure, the `verifying` phase cleans up duplicates).
- Do **not** request a quota increase (requires an audit).

### B5. Error mapping
| Response | Code |
|---|---|
| 401 | `auth_expired` |
| 403 `quotaExceeded` / `dailyLimitExceeded` | `quota_exceeded` |
| 403 `rateLimitExceeded` | `rate_limited` |
| 403 `playlistItemsNotAccessible` / `forbidden` | `forbidden` |
| 404 `playlistNotFound` / `videoNotFound` | `not_found` (videoNotFound ⇒ mark that match unmatched, continue) |
| 400 | `invalid_input` |
| 5xx, 409 | `upstream_error` |

---

## C. Mapping to `Track`
`{ id: videoId, provider: 'youtube-music', title, artists: artists?.map(a=>a.name) ?? [authorWithoutTopic], album: album?.name, durationMs: duration.seconds*1000, playable: true, ytKind: item_type === 'song' ? 'song' : 'video', url: 'https://music.youtube.com/watch?v=' + videoId }`. No ISRC is available from YouTube.

## D. Uncertainties / spikes required
1. Raw JSON paths for playlist pages and the library playlists page (A1) — confirm with fixtures.
2. Whether requests from Netlify's datacenter (US) with a user cookie trigger Google security challenges or session revocation. Mitigation: low request rate, `X-Goog-AuthUser: 0`, and the Data API fallback.
3. `generate_session_locally: true` with a cookie — confirm `logged_in` and edits still work.
4. Exact per-call maximum for `ACTION_ADD_VIDEO` actions (100 is the safe community value; larger may work).
