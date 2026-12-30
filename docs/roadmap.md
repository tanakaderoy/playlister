# Roadmap

Status: planning complete (Phase 1). Sources: architecture docs (PR #2: `docs/architecture.md`, `docs/adr/`, `docs/providers/`, `docs/core-domain.md`, `docs/functions.md`, `docs/ci.md`, `docs/dependencies.md`, `docs/repo-layout.md`) and design docs (PR #1: `docs/design/`). Work items are GitHub issues. Each one is sized for one Sonnet engineer agent and one PR (under about 600 changed lines excluding the lockfile), with numbered steps, acceptance criteria and verification commands.

**How to work an issue:** follow `CLAUDE.md` and the issue's "Workflow" section. Use the branch it names, gitmoji + Conventional Commits for commits and the PR title, and put `Closes #<n>` in the PR body. Start an issue only when everything in its "Blocked by" list is merged. Issues labelled `agent:sonnet-ready` are for engineer agents. Issues titled `[Human]` need console access, secrets or a release tag.

## Milestones at a glance

| Milestone | Goal | Issues |
|---|---|---|
| **M0 Foundation** | Monorepo, all of `packages/core` logic (matching, dedupe, plan, engine), the `packages/ui` design system, the Expo app shell, storage, the functions skeleton, and CI/CD (CI, web deploy, Android release) | 27 |
| **M1 Spotify + Apple Music import** | First real transfers: Spotify → Spotify (copy, merge, dedupe) and Apple Music → Spotify, with the full wizard, progress, review and result screens | 17 |
| **M2 YouTube Music** | YouTube Music as source and target: InnerTube by default, the official Data API + Google OAuth as a resumable fallback | 12 |
| **M3 Release polish** | History and Sync again, settings, onboarding, edge cases, docs, first release v0.1.0 | 6 |

The milestone order is sequential for the **UI**. Core, functions and provider work in M1/M2 can start as soon as their M0 blockers are merged, so the dependency graphs below are the real schedule.

## Decisions confirmed by the user
- Netlify **production** deploys only on `v*` tags or manual dispatch. Pushes to `main` deploy to the free `https://main--playlister-app.netlify.app` alias, and PRs get `pr-<n>` preview aliases (OAuth does not work on previews).
- The user has Spotify **Premium** (required by the Spotify Personal tier).
- The Google OAuth consent screen stays in **Testing** mode. A weekly re-login for the Data API fallback is accepted.
- Apple Music is **source-only** (public share links via the web-player token).
- YouTube Music writes use **InnerTube** by default, with the official **YouTube Data API** as the resumable fallback.
- CI must be as fast as possible (single job, cached `node_modules`, Turbo cache, `--affected` on PRs).
- **Priority:** Spotify first. YouTube Music is its own later milestone (M2). Until M2 lands, the UI shows YouTube Music as "Coming soon".
- Commits and PR titles use gitmoji + Conventional Commits (`CLAUDE.md`).

## Manual steps for the human, and when

| When | Step | Status |
|---|---|---|
| Before M0 | Netlify site `playlister-app` (https://playlister-app.netlify.app), not linked to Git, auto-builds off | Done |
| Before M0 | GitHub secrets `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`; variables `NETLIFY_SITE_ID`, `WEB_ORIGIN`, `EXPO_PUBLIC_SPOTIFY_CLIENT_ID` | Done (verified with `gh secret list` / `gh variable list`) |
| Before M0 | Android upload keystore + secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (keep the keystore backup safe) | Done (verified with `gh secret list`) |
| Before M1 | Spotify app (Personal tier) with redirect URIs for `playlister-app.netlify.app`, `main--playlister-app.netlify.app`, `http://127.0.0.1:8081`, `playlister://oauth/spotify`; allowlist every user (max 5) in User Management | Done (app and redirects); confirm the allowlist |
| Right after #26 merges | #29: require the `verify` check on `main` | To do |
| Start of M2 | #47: OAuth consent screen (Testing, add yourself), Web OAuth client, scope `youtube`, `EXPO_PUBLIC_GOOGLE_CLIENT_ID` variable, Netlify env `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `ALLOWED_REDIRECT_ORIGINS`. GCP project `playlister-54e276` already exists with the YouTube Data API enabled | To do |
| During M2 | Provide your YouTube Music cookie locally (never committed) to verify #50 and #51 | To do |
| During M1 | Provide one public user-shared Apple Music link (`pl.u-…`) for #35 | To do |
| End of M1 / M2 | Run `docs/testing/e2e-checklist.md` (sections A–J for M1, K–S for M2) on `main--playlister-app` and the APK | To do |
| End of M3 | #64: tag `v0.1.0` | To do |

## PM decisions (gaps the docs left open)
Engineers must not re-decide these. Issues refer to them as D#.

- **D1** Routes live under `apps/app/src/app/` and use the design's route names (see C1).
- **D2** Match confidence thresholds come from core: ISRC = exact, ≥ 0.85 high, 0.70–0.85 medium (auto-accepted, flagged), < 0.70 none. `MatchStatusChip` maps exact/high → `matched`, medium → `low`, none → `notFound` (see C2).
- **D3** Review happens **before** writing, as in the architecture state machine. `planning → awaiting_review` only when `options.reviewBeforeApply && needsReviewCount(plan) > 0`. The progress screen shows "<n> tracks need a look" with "Review <n> tracks" and "Finish without reviewing". That button and "Done reviewing" do the same with the undecided tracks: likely (medium) matches are added as suggested and not-found ones are skipped. Choices already made apply (see C3).
- **D4** New `SyncOptions.removeDuplicates` (default **false**, confirmed by the user) backs the confirm-screen switch "Remove duplicates in target". When false, the plan has no removals, and no reinserts except those restoring an interrupted run (D24).
- **D5** `aggressiveDedupe` (soft duplicates) stays in settings with no UI in v1 (default false).
- **D6** `PlaylistLink` gains `id`, `targetName`, `sourceUrl`, `options`, `lastJobId`. `SyncJob` gains `linkId`. A new `HistoryEntry` type is persisted under `history` (last 50).
- **D7** Apple `Playlist.id` is `<storefront>/<pl.id>` (e.g. `us/pl.f4d1…`) so one opaque id carries the storefront needed by `/api/apple/tracks`.
- **D8** `AppSettings` (`theme`, `ytWriteBackend`, `ytAutoFallback`, `reviewUncertain`, `aggressiveDedupe`, `onboardingDismissed`) with `DEFAULT_SETTINGS`, persisted under `settings`.
- **D9** `MatchCacheStore` interface (`load`, `save`, `clearAll`). The cache is chunked: the meta key `match:<src>:<tgt>` = `{chunks:n}`, with chunks `match:<src>:<tgt>:<i>` of 500 entries.
- **D10** Providers implement the per-target search strategy of core-domain §4.3 inside `searchBatch` (Spotify: ISRC → fuzzy → plain; YouTube: song → video). The matcher does cache lookup, scoring and selection. `TrackQuery.sourceProvider`, `MatchResult.reason` (`unplayable` / `not_found`) and `dedupeSource().unplayable` were added. An empty `artists` list means free-text search.
- **D11** Up to 3 alternatives per match (core). The review screen's "Other match…" sheet adds live search for more.
- **D12** `ServiceId` (UI, camelCase) ↔ `ProviderId` (core, kebab-case) mapping lives in `apps/app/src/lib/services.ts`.
- **D13** Engine details: `EngineDeps.getProvider(id, { ytBackend })`, `canSwitchToDataApi()`, `onEvent()`. `SyncJob` gains `reviewDone`, `verifyRetried`, `notFoundRestarted`, `rebuildPlan`. `verifying` reads one page per step (not all pages in one step). `restartFromTargetRead()` is used for the create guard, backend switches and resume-after-restart. `verifying` reads the target a second time (`verifyReread`) before re-adding, and `EngineDeps.sleep` is injectable. A `not_found` restart happens only for a target the user did not choose (D17). A linked playlist is offered only while it is in the user's library (`MusicProvider.isInLibrary`), because Spotify still returns removed playlists.
- **D14** There is no NetInfo dependency. Web uses `navigator.onLine` plus online/offline events. Native detects offline through job `network` errors (`pausedOffline`). The runner retries network-paused jobs every 15 s.
- **D15** Packages missing from `docs/dependencies.md` are added with `expo install` versions: `@expo/vector-icons` (ui peer/dev + app) and `react-native-safe-area-context` as a ui peer. `expo-sharing` is **not** added (see C7).
- **D16** "Create a new playlist" rejects a name equal to an existing same-name or linked target (or to the source, for same-service copies).
- **D17** A target chosen by the user in the wizard (`resolvedBy: 'user'`) skips the engine's name lookup. The create guard still runs, but ignores playlists that already had the name when the job started (`target.sameNameIds`), so "create new" never merges into an existing playlist. An existing playlist chosen by the user (`resolvedBy: 'user'`, `create: false`) is never replaced: if it is gone, the job fails with `not_found` in every phase, and nothing is created or written elsewhere.
- **D18** Core `getJobProgress()` literals equal the UI's `SyncPhase` / `SyncRunState`, so the app passes them straight through. The UI also exports `UiSyncPhase` to avoid the name clash with core's `SyncPhase`.
- **D20** Production web deploys only on `v*` tags or manual dispatch (confirmed by the user).
- **D21** `SERVICE_AVAILABLE['youtube-music'] = false` until #56. YouTube Music renders as "Coming soon" (new `ServiceConnectCard.comingSoon` prop, disabled wizard rows).
- **D22** Same-service copies are valid (Spotify → Spotify copy, merge or dedupe). The source playlist is never its own target. The default new name is `<name> (copy)`.
- **D23** SecureStore keys may only contain `[A-Za-z0-9._-]`. The native adapter maps other characters to `.` (`auth:spotify` → `auth.spotify`). Web keeps the logical key with the `playlister.secure.` prefix.
- **D24** Reinsert safety (confirmed by the user): `SyncJob.pendingReinserts` is persisted before the first DELETE. Resume, retry and cancel restore any pending track missing from the target, even if it is not in the source (core-domain §7.2). Cancel restores whenever reinserts are pending, whatever the phase. A `not_found` is confirmed with `getPlaylist` before pending reinserts are dropped.
- **D25** Writes are never resent blindly. `requestJson` retries a POST only after a 429, because after a timeout, lost connection or 5xx the write may have succeeded. The job pauses instead, and resuming re-reads the target first. Read-only POSTs opt in with `retry: true`. This includes the first InnerTube write failure before a backend switch. Reads after a write attempt wait until 5 s have passed (core-domain §7.2).

## Doc conflicts and how they were resolved
Rule: design docs win for UI and route names, architecture docs win for everything else. User instructions override both.

- **C1 Route folder.** Design `screens.md` says `apps/app/app/…`, architecture `repo-layout.md` says `apps/app/src/app/`. Resolution: architecture folder (`src/app`) with the design's route names.
- **C2 Confidence thresholds.** Design `MatchStatusChip` uses 0.6–0.85 for "low", while core uses 0.70/0.85. Resolution: core (matching is domain logic). The design's own "Accept all ≥ 70%" already agrees.
- **C3 When review happens.** Design `screens.md` §5 has confident matches written while review is pending, with review decisions applied as a final batch. The architecture state machine blocks in `awaiting_review` before `removing`/`adding`. Resolution: architecture (D3). The review prompt copy was adapted ("Nothing has been added yet."). The designer should confirm the copy.
- **C4 Alternatives.** Design `MatchReviewRow` shows up to 5 alternatives, core keeps 3. Resolution: core (D11).
- **C5 Tokens file path.** Design says `packages/ui/src/tokens.ts`, repo-layout sketches `src/tokens/`. Resolution: design (UI file layout).
- **C6 Commit-message hook.** `repo-layout.md` `lefthook.yml` enforces plain Conventional Commits, but `CLAUDE.md` now requires gitmoji. Resolution: `CLAUDE.md` (user instruction). The hook calls `scripts/check-commit-msg.mjs` (Node, unicode-aware).
- **C7 CSV export on Android.** Design uses `expo-sharing`, which `dependencies.md` does not list. Resolution: architecture dependency list. Android shares the CSV/text through React Native's `Share` API.
- **C8 Duplicate removal.** Architecture always removes hard duplicates, while the design's confirm screen has a "Remove duplicates in target" switch. Resolution: keep the switch (UI wins) backed by `SyncOptions.removeDuplicates` (D4), default **off**, so existing duplicates are only removed when the user asks.
- **C9 App test script.** `repo-layout.md` uses `vitest run --passWithNoTests` in `apps/app` without a Vitest dependency. Resolution: `"test": "echo 'no app tests yet'"`.
- **C10 Target step hides the source service.** Design 4.3 hides it, but the user requires Spotify → Spotify copies. Resolution: user requirement (D22).

## Gaps found (filled by issues, flagged for the tech lead and designer)
- No type for settings, history entries or link ids, and no `MatchCacheStore` definition (D6, D8, D9).
- Apple tracks need a storefront but `Playlist.id` had nowhere to carry it (D7).
- `ProviderContext` has one `throttle`, but YouTube needs separate search, write and Data API throttles. These are passed through `YtProviderOptions` (#52).
- `@playlister/ui` cannot import `expo-router`, so `Header` gets an `onBack` prop. `TextField` gets `monospace` for the cookie field. `ServiceConnectCard` gets `comingSoon`. The Settings SegmentedControl has no icon prop, so it uses labels only.
- The design's "Show me with pictures" cookie walkthrough has no images. v1 uses an expanded text version.
- No offline-detection library (D14) and no Android background sync (pauses by design, ADR 0006).
- Spotify 401 handling relies on proactive refresh (60 s skew). A revoked token surfaces as `needs_auth` and the user reconnects.
- YouTube Data API `videoNotFound` on add is swallowed by the provider (the video no longer exists). Verifying then reports it once.
- Unverified upstream behavior is assigned to issues as spikes: Apple `pl.u-` links and `next` paging (#35), InnerTube raw JSON paths, `generate_session_locally` and the add batch size (#50, #51).


## M0 Foundation

**Goal.** Everything later milestones build on: the Yarn 4 + Turbo monorepo with Biome, TS and Lefthook; all of the pure `packages/core` logic (domain types, normalization, scoring, dedupe, plan, sync engine, storage repos, progress) with Vitest coverage; the complete `packages/ui` component inventory from `docs/design/components.md`; the Expo app shell with the full route map, theme, storage and dev UI harness; the Netlify functions skeleton with all shared wire types; and fast CI, web deploy and Android release workflows.

**Exit criteria**
- [ ] `yarn turbo run lint typecheck test` is green on `main`, and a warm CI run takes under 1 minute with "FULL TURBO".
- [ ] `engine.write.test.ts` passes the 800-track full run, pause/resume, crash-after-create, quota and backend-switch scenarios using `FakeProvider`.
- [ ] Every component in the design's "Component inventory checklist" is exported from `@playlister/ui` and visible in `/dev/ui` in light and dark.
- [ ] A PR deploys a preview to `pr-<n>--playlister-app.netlify.app`, a push to `main` deploys `main--playlister-app.netlify.app`, and `/api/health` answers.
- [ ] A manual "Android release" run produces a signed arm64 APK.
- [ ] `verify` is a required check on `main`.


### Issues (in dependency order)

| # | Title | Size | Blocked by | Wave |
|---|---|---|---|---|
| #3 | 🔧 chore: monorepo scaffold (root configs, Turbo, Biome, TS base, Lefthook) | M | none | 1 |
| #4 | ✨ feat(core): package setup, domain model, provider interface and error taxonomy | M | #3 | 2 |
| #5 | ✨ feat(core): retry, throttle, ids, Pacific-time and JSON HTTP helpers | M | #4 | 3 |
| #6 | ✨ feat(core): text, title and artist normalization | M | #4 | 3 |
| #7 | ✨ feat(core): match scoring and matcher | M | #6 | 4 |
| #8 | ✨ feat(core): source and target dedupe | S | #6 | 4 |
| #9 | ✨ feat(core): sync plan builder and review decisions | M | #7, #8 | 5 |
| #10 | ✨ feat(core): storage repositories (settings, links, history, jobs, match cache) | M | #4 | 3 |
| #11 | ✨ feat(core): job progress, ETA and not-found export helpers | S | #4 | 3 |
| #12 | ✨ feat(core): sync engine part 1 (FakeProvider, job creation, read/match/plan phases, runner) | L | #5, #9, #10 | 6 |
| #13 | ✨ feat(core): sync engine part 2 (write phases, error reactions, pause/resume) | L | #12 | 7 |
| #14 | ✨ feat(ui): package setup, tokens, theme, Text, Icon and format helpers | M | #3 | 2 |
| #15 | ✨ feat(ui): Button, IconButton, Card, ListRow, Switch | M | #14 | 3 |
| #16 | ✨ feat(ui): ServiceBadge, MatchStatusChip, ProgressBar, SegmentedControl | M | #14 | 3 |
| #17 | ✨ feat(ui): TextField, Banner, EmptyState, Skeleton | M | #15 | 4 |
| #18 | ✨ feat(ui): Toast, Sheet, ConfirmDialog | M | #15 | 4 |
| #19 | ✨ feat(ui): Screen, Header, BottomBar | M | #15 | 4 |
| #20 | ✨ feat(ui): ServiceConnectCard, PlaylistRow, TrackRow | M | #15, #16 | 4 |
| #21 | ✨ feat(ui): MatchReviewRow | M | #20 | 5 |
| #22 | ✨ feat(ui): SyncProgressPanel | M | #16, #17 | 5 |
| #23 | ✨ feat(app): Expo app shell, route map, tabs/sidebar and theme | L | #14 | 3 |
| #24 | ✨ feat(app): platform storage adapters, config and settings store | M | #23, #10 | 4 |
| #25 | ✨ feat(functions): Netlify functions skeleton, shared API wire types and function client | M | #5 | 4 |
| #26 | 💚 ci: CI workflow, setup composite action and Dependabot | S | #3 | 2 |
| #27 | 💚 ci: web export and Netlify deploy workflow | S | #26, #23, #25 | 5 |
| #28 | 💚 ci: Android release workflow and withAndroidRelease config plugin | M | #26, #23 | 4 |
| #29 | [Human] Require the CI check on main | S | #26 | 3 |

**Parallel waves.** The wave is the longest blocker chain + 1, counted across all milestones. Issues in the same wave can run in parallel once the earlier waves are merged.

- Wave 1: #3
- Wave 2: #4, #14, #26
- Wave 3: #5, #6, #10, #11, #15, #16, #23, #29
- Wave 4: #7, #8, #17, #18, #19, #20, #24, #25, #28
- Wave 5: #9, #21, #22, #27
- Wave 6: #12
- Wave 7: #13

```mermaid
flowchart LR
  i3["#3 scaffold"]
  i4["#4 core-types"]
  i5["#5 core-util"]
  i6["#6 core-normalize"]
  i7["#7 core-score"]
  i8["#8 core-dedupe"]
  i9["#9 core-plan"]
  i10["#10 core-repos"]
  i11["#11 core-progress"]
  i12["#12 core-engine-read"]
  i13["#13 core-engine-write"]
  i14["#14 ui-tokens"]
  i15["#15 ui-controls"]
  i16["#16 ui-status"]
  i17["#17 ui-feedback"]
  i18["#18 ui-overlays"]
  i19["#19 ui-layout"]
  i20["#20 ui-rows"]
  i21["#21 ui-review"]
  i22["#22 ui-progress"]
  i23["#23 app-shell"]
  i24["#24 app-storage"]
  i25["#25 functions-skeleton"]
  i26["#26 ci"]
  i27["#27 web-deploy"]
  i28["#28 android-release"]
  i29["#29 h-branch-protection (human)"]
  i3 --> i4
  i4 --> i5
  i4 --> i6
  i6 --> i7
  i6 --> i8
  i7 --> i9
  i8 --> i9
  i4 --> i10
  i4 --> i11
  i5 --> i12
  i9 --> i12
  i10 --> i12
  i12 --> i13
  i3 --> i14
  i14 --> i15
  i14 --> i16
  i15 --> i17
  i15 --> i18
  i15 --> i19
  i15 --> i20
  i16 --> i20
  i20 --> i21
  i16 --> i22
  i17 --> i22
  i14 --> i23
  i23 --> i24
  i10 --> i24
  i5 --> i25
  i3 --> i26
  i26 --> i27
  i23 --> i27
  i25 --> i27
  i26 --> i28
  i23 --> i28
  i26 --> i29
  classDef ext fill:#eee,stroke:#999,color:#555,stroke-dasharray: 3 3
  classDef human fill:#fdf0dc,stroke:#935600
  class i29 human
```

## M1 Spotify + Apple Music import

**Goal.** The first real, end-to-end transfers on web and Android: Spotify sign-in (PKCE) and the full Spotify provider (read, create, add, remove, find-existing, update + dedupe); Apple Music public-link import (token function, catalog proxy, provider, paste flow). Apple → Spotify is the first cross-service transfer, and Spotify → Spotify copy, merge and dedupe also works. Includes the transfer wizard, job runner with resume, progress, matching review and result screens, Home and Connections.

**Exit criteria**
- [ ] Sections A–J of `docs/testing/e2e-checklist.md` pass on `main--playlister-app` and on the APK.
- [ ] Re-syncing a linked playlist adds 0 tracks and creates no duplicates (#45 scenarios green).
- [ ] An 800-track Spotify → Spotify copy completes in about 4 minutes, survives a reload mid-run, and resumes.
- [ ] YouTube Music appears everywhere as "Coming soon", with no dead ends.


### Issues (in dependency order)

| # | Title | Size | Blocked by | Wave |
|---|---|---|---|---|
| #30 | ✨ feat(core): Spotify provider, reads and search | M | #5, #7 | 5 |
| #31 | ✨ feat(core): Spotify provider, create/add/remove | S | #30 | 6 |
| #32 | ✨ feat(app): Spotify sign-in (PKCE), token refresh and provider wiring | M | #30, #24 | 6 |
| #33 | ✨ feat(functions): Apple Music web-player token scraper | S | #25 | 5 |
| #34 | ✨ feat(core): Apple Music provider and share-URL parser | S | #25 | 5 |
| #35 | ✨ feat(functions): /api/apple/playlist and /api/apple/tracks | M | #33, #34 | 6 |
| #36 | ✨ feat(app): Connections screen | M | #32, #20, #19, #18 | 7 |
| #37 | ✨ feat(app): job runner hook, job store and resume on start | M | #13, #11, #32 | 8 |
| #38 | ✨ feat(app): transfer wizard steps 1-3 (source service, source playlist, target service) | M | #36, #37 | 9 |
| #39 | ✨ feat(app): Apple Music paste-link source flow | M | #38, #35, #34 | 10 |
| #40 | ✨ feat(app): transfer wizard steps 4-5 (destination, review and start) | M | #38 | 10 |
| #41 | ✨ feat(app): Home screen | M | #40, #22 | 11 |
| #42 | ✨ feat(app): sync progress screen | M | #37, #22, #18, #19, #21 | 9 |
| #43 | ✨ feat(app): matching review screen | L | #42 | 10 |
| #44 | ✨ feat(app): result summary screen and not-found export | M | #42 | 10 |
| #45 | ✨ feat(core): update existing playlists, idempotent re-sync and duplicate cleanup coverage | M | #13, #31 | 8 |
| #46 | 📝 docs: manual end-to-end test checklist (Spotify + Apple Music) | S | #41, #43, #44, #39, #45 | 12 |

**Parallel waves.** The wave is the longest blocker chain + 1, counted across all milestones. Issues in the same wave can run in parallel once the earlier waves are merged.

- Wave 5: #30, #33, #34
- Wave 6: #31, #32, #35
- Wave 7: #36
- Wave 8: #37, #45
- Wave 9: #38, #42
- Wave 10: #39, #40, #43, #44
- Wave 11: #41
- Wave 12: #46

```mermaid
flowchart LR
  i30["#30 sp-read"]
  i31["#31 sp-write"]
  i32["#32 sp-auth"]
  i33["#33 apple-token"]
  i34["#34 apple-provider"]
  i35["#35 apple-fn"]
  i36["#36 connections-screen"]
  i37["#37 job-runner"]
  i38["#38 wizard-select"]
  i39["#39 apple-paste"]
  i40["#40 wizard-confirm"]
  i41["#41 home-screen"]
  i42["#42 progress-screen"]
  i43["#43 review-screen"]
  i44["#44 result-screen"]
  i45["#45 update-dedupe"]
  i46["#46 e2e-m1"]
  i5(["#5 core-util (M0)"]):::ext
  i7(["#7 core-score (M0)"]):::ext
  i11(["#11 core-progress (M0)"]):::ext
  i13(["#13 core-engine-write (M0)"]):::ext
  i18(["#18 ui-overlays (M0)"]):::ext
  i19(["#19 ui-layout (M0)"]):::ext
  i20(["#20 ui-rows (M0)"]):::ext
  i21(["#21 ui-review (M0)"]):::ext
  i22(["#22 ui-progress (M0)"]):::ext
  i24(["#24 app-storage (M0)"]):::ext
  i25(["#25 functions-skeleton (M0)"]):::ext
  i5 --> i30
  i7 --> i30
  i30 --> i31
  i30 --> i32
  i24 --> i32
  i25 --> i33
  i25 --> i34
  i33 --> i35
  i34 --> i35
  i32 --> i36
  i20 --> i36
  i19 --> i36
  i18 --> i36
  i13 --> i37
  i11 --> i37
  i32 --> i37
  i36 --> i38
  i37 --> i38
  i38 --> i39
  i35 --> i39
  i34 --> i39
  i38 --> i40
  i40 --> i41
  i22 --> i41
  i37 --> i42
  i22 --> i42
  i18 --> i42
  i19 --> i42
  i21 --> i42
  i42 --> i43
  i42 --> i44
  i13 --> i45
  i31 --> i45
  i41 --> i46
  i43 --> i46
  i44 --> i46
  i39 --> i46
  i45 --> i46
  classDef ext fill:#eee,stroke:#999,color:#555,stroke-dasharray: 3 3
  classDef human fill:#fdf0dc,stroke:#935600
```

## M2 YouTube Music

**Goal.** YouTube Music as source and target. InnerTube (cookie, via Netlify functions) is the fast default, with an 800-song copy in minutes. The official YouTube Data API v3 + Google OAuth (Testing mode) is the resumable fallback at about 190 adds per day, with the `waiting_quota` pause, next-day auto-resume and automatic or manual backend switching. Tracking issue: #58.

**Exit criteria**
- [ ] Sections K–S of `docs/testing/e2e-checklist.md` pass (web and APK).
- [ ] Spotify → YouTube Music for about 800 tracks completes in minutes via InnerTube, and a rerun adds 0.
- [ ] The Data API fallback pauses at quota and resumes after midnight Pacific without losing progress.
- [ ] The InnerTube JSON-path and session spikes are documented in the merged PRs.


### Issues (in dependency order)

| # | Title | Size | Blocked by | Wave |
|---|---|---|---|---|
| #47 | [Human] Create the Google Cloud OAuth client for the YouTube Data API fallback | S | none | 1 |
| #48 | ✨ feat(functions): /api/google/token and /api/google/refresh | S | #25 | 5 |
| #49 | ✨ feat(functions): InnerTube session, /api/yt/whoami and /api/yt/search | M | #25 | 5 |
| #50 | ✨ feat(functions): /api/yt/playlists and /api/yt/playlist-items | M | #49 | 6 |
| #51 | ✨ feat(functions): /api/yt/playlist-create, /api/yt/playlist-add, /api/yt/playlist-remove | M | #49 | 6 |
| #52 | ✨ feat(core): YouTube Music provider (InnerTube backend) | M | #7, #25 | 5 |
| #53 | ✨ feat(core): YouTube Data API v3 backend and quota accounting | M | #52 | 6 |
| #54 | ✨ feat(app): YouTube Music connect sheet (cookie method) | M | #52, #49, #36 | 8 |
| #55 | ✨ feat(app): Google sign-in for the Data API fallback, with HTTPS bounce page | M | #48, #53, #54, #47 | 9 |
| #56 | ✨ feat(app): enable YouTube Music as a source and target (wizard, write method, quota and fallback banners) | M | #55, #40, #42, #43, #44, #41 | 12 |
| #57 | 📝 docs: YouTube Music manual end-to-end checklist | S | #56, #46 | 13 |
| #58 | [Tracking] M2 YouTube Music | S | none | 1 |

**Parallel waves.** The wave is the longest blocker chain + 1, counted across all milestones. Issues in the same wave can run in parallel once the earlier waves are merged.

- Wave 1: #47, #58
- Wave 5: #48, #49, #52
- Wave 6: #50, #51, #53
- Wave 8: #54
- Wave 9: #55
- Wave 12: #56
- Wave 13: #57

```mermaid
flowchart LR
  i47["#47 h-google (human)"]
  i48["#48 google-fn"]
  i49["#49 yt-fn-search"]
  i50["#50 yt-fn-read"]
  i51["#51 yt-fn-write"]
  i52["#52 yt-provider"]
  i53["#53 yt-data-api"]
  i54["#54 yt-cookie-connect"]
  i55["#55 google-auth"]
  i56["#56 yt-enable"]
  i57["#57 yt-e2e"]
  i58["#58 yt-tracking (human)"]
  i7(["#7 core-score (M0)"]):::ext
  i25(["#25 functions-skeleton (M0)"]):::ext
  i36(["#36 connections-screen (M1)"]):::ext
  i40(["#40 wizard-confirm (M1)"]):::ext
  i41(["#41 home-screen (M1)"]):::ext
  i42(["#42 progress-screen (M1)"]):::ext
  i43(["#43 review-screen (M1)"]):::ext
  i44(["#44 result-screen (M1)"]):::ext
  i46(["#46 e2e-m1 (M1)"]):::ext
  i25 --> i48
  i25 --> i49
  i49 --> i50
  i49 --> i51
  i7 --> i52
  i25 --> i52
  i52 --> i53
  i52 --> i54
  i49 --> i54
  i36 --> i54
  i48 --> i55
  i53 --> i55
  i54 --> i55
  i47 --> i55
  i55 --> i56
  i40 --> i56
  i42 --> i56
  i43 --> i56
  i44 --> i56
  i41 --> i56
  i56 --> i57
  i46 --> i57
  classDef ext fill:#eee,stroke:#999,color:#555,stroke-dasharray: 3 3
  classDef human fill:#fdf0dc,stroke:#935600
  class i47,i58 human
```

## M3 Release polish

**Goal.** Make it a releasable v0.1.0: History (linked playlists and runs) with Sync again and link detail, the full Settings screen (theme, write method, auto-fallback, clear data), first-run onboarding, global offline, expired-session and error-detail handling, the README and user guide, and the tagged release with the APK on GitHub Releases and a production web deploy.

**Exit criteria**
- [ ] Every screen in `docs/design/screens.md` is implemented, with its empty, loading and error states.
- [ ] `v0.1.0` exists on GitHub Releases with `playlister-0.1.0-arm64-v8a.apk`, and production https://playlister-app.netlify.app serves the release build.
- [ ] README and `docs/user-guide.md` are published.


### Issues (in dependency order)

| # | Title | Size | Blocked by | Wave |
|---|---|---|---|---|
| #59 | ✨ feat(app): History (linked playlists and runs), link detail and Sync again | M | #41, #44 | 12 |
| #60 | ✨ feat(app): Settings screen | M | #55, #36 | 10 |
| #61 | ✨ feat(app): onboarding and first-run redirect | S | #36 | 8 |
| #62 | ✨ feat(app): offline, expired-session, error-detail and storage-pruning handling | M | #42, #41, #60 | 12 |
| #63 | 📝 docs: README and user guide | S | #59, #60, #61 | 13 |
| #64 | [Human] Cut the first release v0.1.0 | S | #63, #62, #59, #60, #61, #58 | 14 |

**Parallel waves.** The wave is the longest blocker chain + 1, counted across all milestones. Issues in the same wave can run in parallel once the earlier waves are merged.

- Wave 8: #61
- Wave 10: #60
- Wave 12: #59, #62
- Wave 13: #63
- Wave 14: #64

```mermaid
flowchart LR
  i59["#59 history"]
  i60["#60 settings"]
  i61["#61 onboarding"]
  i62["#62 edge-cases"]
  i63["#63 user-docs"]
  i64["#64 release (human)"]
  i36(["#36 connections-screen (M1)"]):::ext
  i41(["#41 home-screen (M1)"]):::ext
  i42(["#42 progress-screen (M1)"]):::ext
  i44(["#44 result-screen (M1)"]):::ext
  i55(["#55 google-auth (M2)"]):::ext
  i58(["#58 yt-tracking (M2)"]):::ext
  i41 --> i59
  i44 --> i59
  i55 --> i60
  i36 --> i60
  i36 --> i61
  i42 --> i62
  i41 --> i62
  i60 --> i62
  i59 --> i63
  i60 --> i63
  i61 --> i63
  i63 --> i64
  i62 --> i64
  i59 --> i64
  i60 --> i64
  i61 --> i64
  i58 --> i64
  classDef ext fill:#eee,stroke:#999,color:#555,stroke-dasharray: 3 3
  classDef human fill:#fdf0dc,stroke:#935600
  class i64 human
```
