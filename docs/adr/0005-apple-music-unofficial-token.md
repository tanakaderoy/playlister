# ADR 0005 — Apple Music as a read-only source via the web-player token

Status: accepted · Date: 2026-12-29

## Context
The official Apple Music API needs a paid Apple Developer membership to mint developer tokens (MusicKit key). We only need to **read public playlists** from share links. The music.apple.com web player embeds a developer token (ES256 JWT, `iss: "AMPWebPlay"`, `root_https_origin: ["apple.com"]`) in its main JS bundle; `amp-api.music.apple.com` accepts it when the request carries `Origin: https://music.apple.com`.

Verified on 2026-12-29: without the `Origin` header the catalog API returns 401; with it, `GET /v1/catalog/us/playlists/{id}` and `/tracks?limit=…` return 200; song attributes include `isrc`, `durationInMillis`, `name`, `artistName`, `albumName`; `limit` > 300 is rejected; token lifetime ≈ 70 days.

## Decision
- Netlify function `/api/apple/*` obtains the token: fetch `https://music.apple.com/us/browse` → find `<script ... src="/assets/index~<hash>.js">` → fetch it → regex `eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+` → first match whose decoded payload has `iss === "AMPWebPlay"`. Cache in module scope until `exp - 1 day`; on any 401 from amp-api, drop the cache and retry once.
- The function proxies catalog reads (browsers cannot set `Origin`, and the token must not reach the client).
- Apple provider in `core`: `capabilities = { canRead: true, canWrite: false, canSearch: false, canRemove: false }`. Input is a pasted share URL `https://music.apple.com/{storefront}/playlist/{slug}/{id}`.
- ISRC from Apple makes Apple → Spotify matching near-exact.

## Consequences
- + Free, no Apple account needed, no user login.
- − Unofficial: Apple can change the bundle layout, bind the token tighter, or block datacenter IPs. Failure surfaces as `backend_unavailable` with a clear message; the scrape regex and bundle path pattern are isolated in one file (`netlify/functions/lib/apple-token.ts`) with a unit test against a fixture.
- − Only playlists reachable through the public catalog endpoint. Curated `pl.<hex>` ids are verified; user-shared `pl.u-<id>` ids are expected to work the same way but are **not yet verified** (first implementation ticket must test one).
- − Writes to Apple Music (would need a user Music-User-Token) remain out of scope.
