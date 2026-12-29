# ADR 0004 — YouTube Music writes: InnerTube by default, Data API v3 as fallback

Status: accepted · Date: 2026-12-29

## Context
The official YouTube Data API v3 has a default quota of 10,000 units/day; `playlistItems.insert` and `playlistItems.delete` cost 50 units each, `playlists.insert` 50, list calls 1 ⇒ about **190 track adds per day**. Users have 700–800+ track playlists. The unofficial InnerTube API (what music.youtube.com itself uses) has no published quota and accepts up to ~100 video ids per `browse/edit_playlist` call, but needs the user's browser cookie and can break without notice.

## Decision
- **Reads + search always use InnerTube** through Netlify functions with `youtubei.js@18.3.0` (search works anonymously; reading private playlists needs the cookie). The Data API is never used for search (`search.list` has its own 100 calls/day cap).
- **Write backend `innertube` (default)**: user pastes their `music.youtube.com` cookie once; client stores it in secure storage and sends it as `X-YT-Cookie` per request; functions create a per-request `Innertube` session (`Innertube.create({ cookie, retrieve_player: false })`) and discard it. Adds via `PlaylistManager.addVideos` (≤ 100 ids), create via `PlaylistManager.create`, removals via a direct `browse/edit_playlist` call with `ACTION_REMOVE_VIDEO` + `setVideoId` (exact occurrence).
- **Write backend `data-api` (fallback)**: Google OAuth (scope `https://www.googleapis.com/auth/youtube`), client calls `www.googleapis.com/youtube/v3` directly. Engine tracks a local quota budget (`9,500` units/day, reset at midnight America/Los_Angeles) and moves the job to `waiting_quota` instead of failing.
- **Switching**: automatic when an InnerTube write fails with `cookie_invalid` or `backend_unavailable` twice in a row **and** Google is connected (banner: "YouTube Music cookie stopped working — continuing with the official API (≈190 songs/day)"); otherwise the job pauses with a banner asking to reconnect. Manual toggle in Settings (`settings.ytWriteBackend`). Switching is per job and persisted in `SyncJob.ytBackend`.
- Both backends write to the same YouTube playlist ids (YT Music playlists are YouTube playlists), so a job can switch mid-way and resume from `addCursor` after re-reading the target.

## Consequences
- + 800-track copy completes in minutes by default; the official path remains as a slow-but-reliable safety net.
- − Cookie = full Google account session. Mitigations: never logged/stored server-side, HTTPS only, clear explanation in UI, "Disconnect" wipes it.
- − Requests come from Netlify's US datacenter IP while the cookie was minted on the user's IP; Google may challenge or revoke the session (risk, monitored).
- − InnerTube responses change; `youtubei.js` is pinned and wrapped behind our own `/api/yt/*` contract so fixes are local to `netlify/functions`.
- − Google OAuth app stays in "Testing" (≤ 100 test users). In Testing, refresh tokens expire after 7 days, so the fallback needs a re-consent weekly. Accepted.
