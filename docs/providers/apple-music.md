# Apple Music provider (source only)

Read public playlists from share links using the music.apple.com web-player developer token (ADR 0005). No user login, no Apple developer account. All upstream calls happen in Netlify functions (`/api/apple/*`); the client provider (`packages/core/src/providers/apple-music/`) only calls our functions.

Capabilities: `canRead: true`, everything else `false`. Apple never appears as a sync target.

## 1. User setup
None. The user pastes a playlist share link, e.g. `https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb`.

## 2. Parsing the share URL (`packages/core/src/providers/apple-music/url.ts`)
```
^https?://(?:embed\.)?music\.apple\.com/([a-z]{2})/playlist/(?:[^/]+/)?(pl\.[A-Za-z0-9.\-_]+)
```
- Group 1 = storefront (`us`, `gb`, …), group 2 = playlist id (`pl.<32 hex>` curated, `pl.u-<id>` user-shared).
- Strip query (`?l=en-GB`, `?i=…`). Invalid → `invalid_input` ("Paste a link to an Apple Music playlist").

## 3. Token acquisition (`netlify/functions/lib/apple-token.ts`)
Verified 2026-12-29:
1. `GET https://music.apple.com/us/browse` with a desktop `User-Agent`. HTML (~2.5 MB) contains `<script type="module" crossorigin src="/assets/index~<hash>.js">`.
   - Regex: `/src="(\/assets\/index[~-][A-Za-z0-9_-]+\.js)"/`.
2. `GET https://music.apple.com<path>` (~3.4 MB JS).
3. Find JWTs: `/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g`. Decode each payload (base64url JSON) and take the first with `iss === 'AMPWebPlay'`. Observed: header `{"alg":"ES256","kid":"WebPlayKid"}`, payload `{"iss":"AMPWebPlay","iat":…,"exp":…(+70 days),"root_https_origin":["apple.com"]}`.
4. Cache `{ token, exp }` in a module-level variable (survives warm invocations). Refresh when `exp*1000 - now < 24 h` or on any 401.
5. Total cold cost ≈ 6 MB download, ~1–2 s. Warm: 0.
6. Fallbacks if step 1/2 fail to find it: try `https://music.apple.com/us/new`; if still none → `backend_unavailable`.

## 4. Catalog endpoints (base `https://amp-api.music.apple.com`)
Required headers: `Authorization: Bearer <token>`, **`Origin: https://music.apple.com`** (without it → 401), `Accept: application/json`, desktop `User-Agent`.

| Purpose | Request | Notes |
|---|---|---|
| Playlist | `GET /v1/catalog/{sf}/playlists/{id}` | `data[0].attributes`: `name`, `curatorName`, `description.standard`, `artwork.url` (`{w}x{h}` placeholders), `url`, `lastModifiedDate`, `playlistType`. Includes the first tracks page under `relationships.tracks`. |
| Tracks page | `GET /v1/catalog/{sf}/playlists/{id}/tracks?limit=100&offset=N` | `limit` ≤ 300 accepted (301 → 400 "must be ≤ 300"). Use **100** (safe page size; `next` drives pagination). Response `{ data: Song[], next?: "/v1/catalog/…/tracks?offset=100" }`. Absent `next` = last page. |

Song resource (`type: "songs"`; skip `type: "music-videos"` or map as unplayable):
```json
{ "id": "585972803", "type": "songs",
  "attributes": { "name": "…", "artistName": "…", "albumName": "…", "durationInMillis": 214000,
                  "isrc": "USUM71703861", "url": "https://music.apple.com/…", "playParams": { "id": "…" },
                  "contentRating": "explicit" } }
```
Mapping → `Track`: `{ id, provider: 'apple-music', title: name, artists: splitArtists(artistName), album: albumName, durationMs: durationInMillis, isrc, explicit: contentRating === 'explicit', playable: !!playParams, url }`. `splitArtists` splits on `, ` and ` & ` (Apple concatenates: "A, B & C").

## 5. Limits & behavior
- No documented rate limit for this unofficial use. Function throttles itself to ≤ 3 upstream calls/s; client ≤ 2 function calls/s.
- 800-track playlist = 8 tracks pages ≈ 8 function calls.
- Errors: 401 after a fresh token → `backend_unavailable`; 404 → `not_found` ("Playlist is private or was removed"); 429 → `rate_limited`; 5xx → `upstream_error`.
- Storefront matters: songs unavailable in a storefront may be missing from the response.

## 6. Uncertainties
1. **User-shared playlists (`pl.u-…`)** have not been verified against the catalog endpoint; they are expected to work if the user enabled sharing ("Show on My Profile and in Search" / shared link). First implementation ticket must test with a real `pl.u-` link; if it fails, try `GET /v1/catalog/{sf}/playlists/{id}?l=en-US&extend=…` or report unsupported.
2. Resolved: `next` appears on playlists over 100 tracks (seen on a 150-track one) and is absent on the last page, even a full one. An offset past the end is a 404, so never guess another page from `data.length === limit`. `meta.total` was not returned.
3. Apple may change the bundle file name pattern, move the token, or block datacenter IPs. All scraping logic is isolated and covered by a fixture-based unit test (store a trimmed HTML + JS fixture, not the 3 MB file).
4. Terms of use: unofficial and unsupported by Apple. Personal, read-only use of public playlists.
