# Playlister — bootstrap plan

## Context
Goal: a free, TypeScript app (website + Android APK) that copies playlists between YouTube Music, Spotify and Apple Music; if the target playlist exists, update it and dedupe instead of duplicating. Work is split across subagents (designer, PM, tech lead, then engineers) whose output is detailed enough that cheaper Sonnet agents can execute tickets step by step.

Decisions made:
- **Public GitHub repo** `tanakaderoy/playlister` (unlimited free Actions minutes).
- **Expo (managed) + expo-router + react-native-web**; web exported statically to **Netlify**; APK built in **GitHub Actions** via `expo prebuild` + Gradle (no EAS), attached to GitHub Releases.
- **Apple Music = source only** this iteration, via the unofficial web-player token (read public playlist share links). Writes to Apple Music are out of scope; provider interface leaves room for it.

## Recommended stack (tech lead will confirm/expand)
- **Yarn 4 (Berry) workspaces** monorepo, `nodeLinker: node-modules` (Metro/Expo don't support PnP), version pinned via `packageManager` field + Corepack (`npm i -g corepack && corepack enable`, since recent Node no longer bundles Corepack). **Turborepo** orchestrates tasks with caching.
  - `apps/app` — Expo app (web + Android)
  - `packages/core` — pure TS: provider interface, track normalization, matching (ISRC first, then fuzzy title/artist/duration), dedupe, sync/diff engine. Vitest.
  - `packages/ui` — design system tokens + shared components
  - `netlify/functions` — TS serverless: Google OAuth code exchange/refresh (needs client secret), Apple Music token fetch + catalog proxy (CORS), YouTube Music search proxy
- Providers:
  - **Spotify**: Web API, Authorization Code + PKCE (no secret, client-side). Dev-mode app (allowlisted users) is fine for personal use.
  - **YouTube Music** — two write backends behind one provider interface:
    - **Default: unofficial InnerTube** via `youtubei.js` in Netlify functions, authenticated with the user's YouTube Music browser cookie (pasted once, stored client-side and sent per request; never persisted server-side). Batch-adds hundreds of videos per request, no quota → an 800-song copy takes minutes. Also used for search/matching (quota-free).
    - **Fallback: official YouTube Data API v3** + Google OAuth. 10k units/day, insert = 50 units → ~190 adds/day. Sync engine keeps a resumable queue (persisted locally) that continues the next day. Automatic switch when InnerTube calls fail (with a visible banner), plus a manual toggle in settings.
  - **Large playlists (700–800+ songs, tested up to YT Music's 5,000 limit)**: all reads paginated; Netlify functions have a ~10s limit, so the **client orchestrates** work in small batches (e.g. 25 searches / 100 adds per function call) with progress UI, throttling (~2 req/s for InnerTube search), retry with backoff, and resumability after app close. Matching prefers ISRC (Spotify↔Apple), then fuzzy title/artist/duration; matches cached locally so re-syncs only search new tracks.
  - **Apple Music**: fetch public token from music.apple.com, call `amp-api` catalog endpoints for a pasted playlist URL; cached in function.
- Tooling chosen for speed: **Biome** (lint + format in one Rust binary, replaces ESLint+Prettier), **Vitest** for `core`/`functions`/`ui` logic, `tsc --noEmit` per package via Turbo, **Lefthook** pre-commit running Biome on staged files only.
- Tokens stored client-side (SecureStore on Android, localStorage on web); no database.

## Fast CI/CD design (GitHub Actions; tech lead details it in `docs/ci.md`, a PM ticket implements it)
- **`ci.yml`** (PRs + main): one job (avoids per-job setup overhead), `concurrency: cancel-in-progress`, `setup-node` with `cache: yarn` + cached `node_modules` keyed on `yarn.lock` → `yarn install --immutable` is ~instant on hit. Turbo cache (`.turbo`) persisted with `actions/cache` so unchanged packages skip lint/typecheck/test; on PRs run only affected packages (`turbo run lint typecheck test --filter=...[origin/main]`). Biome runs `biome ci` (seconds).
- **`web.yml`**: build Expo web export + Netlify functions in Actions (reuses Turbo cache) and deploy with `netlify deploy` (`--prod` on main, `--alias pr-<n>` preview on PRs). Netlify's own auto-builds are disabled → saves the free-tier build minutes and is faster. Path filters skip it when only docs/CI/android-only files change.
- **`android-release.yml`** (on `v*` tag, plus `workflow_dispatch`): `setup-java` 17, `gradle/actions/setup-gradle` (Gradle + build cache), cache `~/.gradle` and the prebuilt `android/` dir keyed on `app.json` + native deps hash, build **only `arm64-v8a`** (`reactNativeArchitectures`), skip Gradle lint (`-x lint`), sign with keystore from secrets, upload APK to the GitHub Release via `gh release create`. Optional `android-check` on PRs only when native config changes.
- Free 4-vCPU `ubuntu-latest` runners (public repo). Dependabot/Renovate grouped weekly to keep caches stable.
- Target times: warm CI < 1 min, web deploy < 2 min, APK ~6–8 min warm.

## Execution phases

### Phase 0 — repo bootstrap (me)
1. `git init`, `.gitignore`, `README.md` stub, `CLAUDE.md` (conventions: TS strict, Yarn 4 workspaces + Turbo, Biome, Conventional Commits, one PR per issue, "Closes #N").
2. `gh repo create tanakaderoy/playlister --public --source . --push`.
3. Create labels (`area:core|app|ui|functions|ci`, `type:feature|chore|docs`, `size:S|M|L`, `agent:sonnet-ready`) and milestones (M0 Foundation, M1 Spotify + Apple Music import, M2 YouTube Music, M3 Release polish — reordered 2026-12-29: Spotify first).

### Phase 1 — planning agents
Run **Tech Lead** and **Designer** in parallel (Opus, background), then **PM** once both finish (it needs their docs). Each commits its docs on a branch and opens a PR I review/merge.

- **Tech Lead** → `docs/architecture.md`, `docs/adr/000x-*.md` (stack, monorepo, auth flows per provider, matching/dedupe algorithm, quota strategy, sync engine state machine, error handling), `docs/providers/{spotify,youtube-music,apple-music}.md` (endpoints, scopes, rate limits, setup steps), `docs/dependencies.md` (exact packages + versions), `docs/ci.md` (web deploy + APK release workflows, signing secrets).
- **Designer** → `docs/design/design-system.md` (tokens: color light/dark, type scale, spacing, radius, motion), `docs/design/screens.md` (flows: connect services, pick source playlist, pick/create target, match review with unmatched tracks, sync progress, history), `docs/design/components.md` (component specs + props for `packages/ui`: Button, Card, ServiceBadge, PlaylistRow, TrackRow, ProgressBar, Toast, EmptyState…). Optional: publish a visual mock artifact for you to view.
- **PM** → `docs/roadmap.md` + GitHub issues via `gh issue create`, each with: goal, files to create/modify, numbered implementation steps, code snippets/interfaces, acceptance criteria, test commands, dependencies ("Blocked by #N"), labels, milestone. Sized so one Sonnet agent can finish one issue in one PR.

**Checkpoint:** you review architecture, design and roadmap before engineering starts.

### Phase 2 — engineering agents
- Engineer agents run on **Sonnet**, one issue each, `isolation: worktree`, branch `feat/<issue#>-slug`, open PR with "Closes #N". Independent issues run in parallel; blocked ones wait.
- I review each PR (`/code-review`-style check + run tests/typecheck) before merging, and re-dispatch fixes.
- Expected M0 issues: monorepo scaffold, Expo app shell + routing, `packages/ui` tokens/components, `packages/core` types + matching/dedupe with tests, Netlify config + function skeleton, CI (lint/typecheck/test), web deploy, Android release workflow.

## Things you'll need to do (I'll prompt at the right time)
1. **Spotify**: create app at developer.spotify.com → client ID, add redirect URIs (Netlify URL + `playlister://` scheme), allowlist your account.
2. **Google Cloud**: project, enable YouTube Data API v3, OAuth consent screen (testing mode, add yourself), Web + Android OAuth clients.
3. **Netlify**: create a site (no auto-builds), give me a personal access token + site ID to store as GitHub secrets `NETLIFY_AUTH_TOKEN`/`NETLIFY_SITE_ID`; set function env vars (`GOOGLE_CLIENT_SECRET`, etc.) in Netlify UI.
4. **Android signing**: done. The keystore lives in the `ANDROID_*` GitHub Actions secrets and must never be regenerated.
Toolchain: Node 24 and Yarn 4 via Corepack (`corepack enable`).

## Verification
- Phase 0: repo visible on GitHub, labels/milestones exist (`gh label list`, `gh api repos/:owner/:repo/milestones`).
- Phase 1: docs PRs merged; `gh issue list` shows milestone-ordered, fully specified issues.
- Phase 2 per PR: `yarn turbo run lint typecheck test` green in CI, and a second CI run with no changes shows Turbo "FULL TURBO" cache hits (<1 min); Netlify deploy preview loads the web app; tagging `v*` produces a GitHub Release with an APK attached; end-to-end manual test: copy a Spotify playlist to YouTube Music, rerun → no duplicates; import an Apple Music share link into Spotify; copy one of your ~800-song playlists to YouTube Music via InnerTube (minutes), and verify the official-API fallback resumes after quota exhaustion.

## Status
- [x] Phase 0 — repo, Yarn 4, labels, milestones (2026-12-29)
- [x] Phase 1a — Tech Lead (PR #2) + Designer (PR #1) docs
- [x] Phase 1b — PM roadmap (PR #65) + issues #3–#64 (M0 #3–#29, M1 #30–#46, M2 #47–#58, M3 #59–#64)
- [x] Checkpoint: PRs #1, #2, #65 approved and merged (2026-12-30). Duplicate removal is now opt-in and interruption-safe (roadmap D4, D24)
- [x] `main` is protected: changes go through PRs
- [x] Human setup: GCP project `playlister-54e276` (YouTube API on), Netlify site `playlister-app`, Spotify app; repo vars `NETLIFY_SITE_ID`, `EXPO_PUBLIC_SPOTIFY_CLIENT_ID`
- [x] Human setup: `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`, Android keystore secrets, `WEB_ORIGIN` variable
- [x] `verify` is a required check on `main` (#29)
- [ ] Human setup: Google OAuth client (#47, M2)
- [x] Human setup, M1: Spotify allowlist confirmed
- [x] Phase 2 — engineering, M0 (#3–#29), complete 2026-12-30. Signed APKs build in GitHub Actions
- [ ] Phase 2 — engineering, M1:
  - [x] Services: #30, #31, #32, #33, #34, #35. Spotify sign-in works on the web with a real account; Android is still to be tried
  - [x] Re-sync coverage: #45
  - [x] App: #36–#44
  - [x] Found while testing: #119 (a chosen target playlist is never replaced), #124 (the same recording is not added twice), #128 (copies within one service keep the exact tracks), #130 (unavailable tracks are looked up)
  - [x] Trial with a real Spotify account on the web: a copy of about 400 tracks, then an Apple Music playlist merged into it
  - [ ] Follow-ups: #122
  - [ ] Manual end-to-end test: #46, checklist written, still to be run
- [ ] Phase 2 — engineering, M3:
  - [x] Settings #60, History #59, onboarding #61, error handling #62, user guide #63
  - [ ] First release: #64. v0.1.0 covers Spotify and Apple Music; YouTube Music (M2) comes in a later version
