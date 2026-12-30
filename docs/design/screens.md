# Screens, flows and navigation

Wireframes are drawn for a 390 pt wide phone. Component names refer to [components.md](components.md), and spacing and color names refer to [design-system.md](design-system.md). Copy follows [principles.md](principles.md). Each screen has a **Wide** note describing the ≥ `lg` (960) layout. Between `md` and `lg`, use the mobile layout with `layout.screenPaddingX.md` and 2-column grids where noted.

## Information architecture

```
Playlister
├── Home ─────────────── start a transfer, see active job, recent links
│   └── New transfer (wizard, modal stack)
│       1 Source service → 2 Source playlist / Apple link → 3 Target service
│       → 4 Destination (new or existing match) → 5 Review & start
│           └── Sync progress ──→ Matching review ──→ Result summary
├── History ──────────── past runs + linked playlist pairs ("Sync again")
│   └── Link detail
├── Settings ─────────── theme, YouTube Music write method, connections, clear data
│   └── Connections ──── connect/disconnect services, cookie paste, Google fallback
└── Onboarding (first run only) → Connections
```

A **link** is a saved source→target pair (e.g. Spotify "Late Night Jazz" → YouTube Music "Late Night Jazz"). Running it again only adds the new tracks. A **job** is one run of a link.

## Navigation map (expo-router)

| Route file (`apps/app/app/…`) | Screen | Presentation |
|---|---|---|
| `_layout.tsx` | Root: `ThemeProvider`, `ToastProvider`, `Stack`. Redirects to `/onboarding` if no service is connected and onboarding is not dismissed | — |
| `(tabs)/_layout.tsx` | Bottom tabs < lg, sidebar ≥ lg: Home, History, Settings | tabs |
| `(tabs)/index.tsx` | Home | tab |
| `(tabs)/history/index.tsx` | History | tab |
| `(tabs)/history/[linkId].tsx` | Link detail | push |
| `(tabs)/settings/index.tsx` | Settings | tab |
| `(tabs)/settings/connections.tsx` | Connections | push |
| `onboarding.tsx` | Onboarding | full screen, no header |
| `connect/youtube-music.tsx` | YouTube Music method chooser + cookie paste | modal (Sheet tall on mobile, Modal on wide) |
| `oauth/spotify.tsx` | Spotify PKCE redirect landing (web). Shows a spinner and "Finishing sign-in…", then `router.replace` to the `returnTo` param | full screen |
| `oauth/google.tsx` | Google redirect landing; on native, also the HTTPS bounce back to `playlister://` (see `docs/providers/youtube-music.md`). Same spinner UI | full screen |
| `transfer/_layout.tsx` | Wizard stack + `TransferDraftContext` | modal stack |
| `transfer/index.tsx` | Step 1: Source service | push |
| `transfer/playlist.tsx` | Step 2: Source playlist or Apple link | push |
| `transfer/target.tsx` | Step 3: Target service | push |
| `transfer/destination.tsx` | Step 4: New playlist vs existing match | push |
| `transfer/confirm.tsx` | Step 5: Review & start | push |
| `job/[jobId]/index.tsx` | Sync progress | replace (wizard dismissed) |
| `job/[jobId]/review.tsx` | Matching review | push |
| `job/[jobId]/result.tsx` | Result summary | replace |

Deep links: `playlister://job/<id>` and `/job/<id>` on web, so a reload resumes the job.

---

## 1. Onboarding (first run)

```
┌──────────────────────────────────────┐
│                                      │
│   [■■] Playlister                    │  mark + wordmark, headline
│                                      │
│   Move your playlists                │  display
│   between services.                  │
│                                      │
│   Copy from Spotify, YouTube Music   │  callout textMuted
│   or Apple Music. Already copied?    │
│   We'll just add what's new.         │
│                                      │
│   ┌──────────────────────────────┐   │
│   │ ① Connect where your music   │   │  3 numbered ListRows in a Card
│   │   lives                      │   │  (icon circles primarySoft)
│   │ ② Pick a playlist            │   │
│   │ ③ Review the few tracks we   │   │
│   │   weren't sure about         │   │
│   └──────────────────────────────┘   │
│                                      │
├──────────────────────────────────────┤
│ [        Connect a service       ]   │  BottomBar primary → /settings/connections
│          Look around first           │  ghost → / (sets onboardingDismissed)
└──────────────────────────────────────┘
```
- There are no loading or error states (the screen is static).
- **Wide:** a centered card with max width 560, vertically centered. The buttons sit inline.

## 2. Home

```
┌──────────────────────────────────────┐
│ Playlister                     (⚙)   │  Header large; action settings (< lg only)
│                                      │
│ ┌──────────────────────────────────┐ │  ACTIVE JOB card (only if a job is running/paused)
│ │ ◉ Spotify → ◉ YouTube Music      │ │  ServiceBadge sm ×2
│ │ Late Night Jazz                  │ │  headline
│ │ ████████████░░░░░░░░  52%        │ │  ProgressBar md + numeric
│ │ Adding tracks · about 3 min left │ │  footnote textMuted
│ │                       Open  ›    │ │  ghost sm → /job/[id]
│ └──────────────────────────────────┘ │
│                                      │
│ ┌──────────────────────────────────┐ │  NEW TRANSFER card (tone primarySoft)
│ │ Copy a playlist                  │ │  title2
│ │ From one service to another.     │ │
│ │ Updates it if it already exists. │ │
│ │ [ ⟳  New transfer             ]  │ │  primary md fullWidth → /transfer
│ └──────────────────────────────────┘ │
│                                      │
│ CONNECTED                  Manage ›  │  overline + ghost sm → connections
│ ( ◉ Spotify ✓ ) ( ◉ YT Music ✓ )     │  ServiceBadge pills, wrap
│ ( ◉ Apple Music · link only )        │
│                                      │
│ LINKED PLAYLISTS             All ›   │  → /history
│ ┌──────────────────────────────────┐ │
│ │ ▣ Late Night Jazz          ⟳    │ │  PlaylistRow + IconButton refresh-cw
│ │   Spotify → YT Music · 2 d ago   │ │  "Sync again"
│ │ ▣ Gym 2026                 ⟳    │ │
│ │   Apple → Spotify · 5 d ago      │ │
│ └──────────────────────────────────┘ │  max 3 rows
├──────────────────────────────────────┤
│  ⌂ Home     ◷ History    ⚙ Settings  │  tab bar
└──────────────────────────────────────┘
```
- **Empty (no connections):** replace the Connected and Linked sections with EmptyState (`link`, "Connect a service to start", action "Connect a service"). The New transfer button is still enabled; the wizard asks the user to connect when needed.
- **Empty (no links yet):** the Linked section becomes a Card with `footnote`: "Playlists you copy show up here so you can sync them again later."
- **Loading:** hydrating local storage takes < 100 ms, so render nothing for 150 ms, then show Skeleton `card` × 2.
- **Error:** a connection expired → Banner warning at the top: "Your Spotify sign-in expired." action "Reconnect".
- **Wide:** sidebar nav. The content is `wide`, a 2-column grid (`1fr 1fr`, gap `space.xl`). The left column holds the Active job and New transfer cards. The right column holds Connected and Linked playlists (up to 6).

## 3. Connections (`/settings/connections`)

```
┌──────────────────────────────────────┐
│ ‹  Connections                       │
│                                      │
│ ┌──────────────────────────────────┐ │  ServiceConnectCard ×3
│ │ ◉ ⊙ Spotify          [Connected] │ │
│ │ Connected as tanaka              │ │
│ │                     Disconnect   │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ ◉ ▷ YouTube Music   [Not connected]│
│ │ Read and write playlists.        │ │
│ │ [ Connect ]                      │ │  → /connect/youtube-music
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ ◉ ♪ Apple Music  [No sign-in needed]│
│ │ ⓘ Read-only. Paste a public      │ │
│ │   playlist link when copying.    │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Your sign-ins stay on this device.   │  footnote textMuted, icon lock
│ Playlister has no account or server  │
│ database.                            │
└──────────────────────────────────────┘
```
- **Spotify Connect:** starts PKCE via `expo-auth-session`. The card shows `connecting`. On return, it shows a Toast "Spotify connected". If the user cancels, the card goes back to `disconnected` silently. On error, the card shows `error` with "Couldn't connect to Spotify. Try again."
- **Disconnect:** ConfirmDialog "Disconnect Spotify?" / "Linked playlists stay saved. You'll need to reconnect to sync them." with a destructive "Disconnect".
- **Wide:** content width, the three cards in a 1-column list (max 720).

### 3a. YouTube Music connect (`/connect/youtube-music`, Sheet tall)

**Step A: choose method**
```
┌──────────────────────────────────────┐
│ ▬                                    │
│ Connect YouTube Music           ✕    │
│                                      │
│ ┌──────────────────────────────────┐ │  Card pressable, 2px primary border = recommended
│ │ ⚡ Paste sign-in cookie  RECOMMENDED│
│ │ Fastest. Copies 800 songs in a   │ │
│ │ few minutes. Takes about 1 min   │ │
│ │ to set up on a computer.       › │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ G  Sign in with Google           │ │  icon 'user', not Google logo
│ │ Slower: about 190 songs per day, │ │
│ │ continues automatically.       › │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ⓘ You can switch later in Settings.  │
└──────────────────────────────────────┘
```

**Step B: paste cookie** (same sheet, pushes content; the header back arrow returns to A)
```
┌──────────────────────────────────────┐
│ ‹  Paste sign-in cookie         ✕    │
│                                      │
│ On a computer:                       │  headline
│ ① Open music.youtube.com and sign in │  numbered list, callout
│ ② Open developer tools (F12) →       │
│    Network tab, then reload          │
│ ③ Click any request to               │
│    music.youtube.com, find           │
│    "cookie" under Request Headers    │
│ ④ Copy the whole value and paste     │
│    it below                          │
│   Show me with pictures ›            │  ghost sm → expands illustrated steps
│                                      │
│ Cookie                               │  TextField multiline, mono, secure
│ ┌──────────────────────────────────┐ │
│ │ ••••••••••••••••••••••••••••    │ │
│ │                          [📋]   │ │  trailingAction clipboard "Paste"
│ └──────────────────────────────────┘ │
│ Stored only on this device. Sent     │  helperText
│ only to YouTube Music via our relay. │
│                                      │
│ ⚠ Treat this like a password. Anyone │  Banner warning (no dismiss)
│   with it can use your account.      │
├──────────────────────────────────────┤
│ [          Connect                 ] │  primary; disabled until non-empty
└──────────────────────────────────────┘
```
- **Validating:** the button shows `loading` with "Checking your cookie…" in the helper text.
- **Valid:** the sheet closes and a Toast "YouTube Music connected as {name}" appears.
- **Invalid:** errorText "That cookie didn't work. Copy it again from a signed-in music.youtube.com tab." The field keeps its value.
- **Missing required parts:** errorText "This looks incomplete. Make sure you copied the whole cookie value."
- **Google path (Step A → Google):** starts the OAuth flow. On return, Toast "Connected with Google. Large copies continue daily." Settings › YouTube write method is set to "Google (official)".
- **Wide:** a centered Modal, 720 wide. In Step B, the instructions sit on the left (with illustrations when expanded) and the field and button on the right (2 columns, gap `space.xl`).

## 4. New transfer wizard (`/transfer/*`)

Shared chrome:
- Header with `back`, title "New transfer", subtitle "Step n of 5", and an `x` action "Cancel" (confirm only if a playlist is already chosen).
- A thin ProgressBar `sm` under the header with value n/5.
- Wide: content width (720), centered.

### 4.1 Source service
```
┌──────────────────────────────────────┐
│ ‹  New transfer · Step 1 of 5    ✕   │
│ ▬▬▬▬░░░░░░░░░░░░░░░░                 │
│ Copy from                            │  title1
│ ┌──────────────────────────────────┐ │  3 selectable ListRows (radio)
│ │ ◉ ⊙ Spotify            12 lists ›│ │
│ │ ◉ ▷ YouTube Music       8 lists ›│ │
│ │ ◉ ♪ Apple Music   paste a link  ›│ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```
- A disconnected service shows a subtitle "Not connected". Tapping it opens the connect flow with `returnTo=/transfer/playlist`. Selecting a row advances immediately (no Next button).

### 4.2 Source playlist (Spotify / YouTube Music)
```
┌──────────────────────────────────────┐
│ ‹  New transfer · Step 2 of 5    ✕   │
│ Choose a playlist                    │
│ [🔍 Search your playlists         ]  │  TextField leadingIcon search
│ ┌──────────────────────────────────┐ │
│ │ ▣ Late Night Jazz        812  ○  │ │  PlaylistRow (radio)
│ │ ▣ Gym 2026               143  ○  │ │
│ │ ▣ Liked songs          2,310  ○  │ │
│ │ …                                │ │
│ └──────────────────────────────────┘ │
├──────────────────────────────────────┤
│ [             Next               ]   │  disabled until selected
└──────────────────────────────────────┘
```
- **Loading:** SkeletonRow `playlist` × 6.
- **Empty:** EmptyState `list` "No playlists on Spotify yet".
- **Error:** EmptyState `alert-triangle` "Couldn't load your playlists" with action "Try again".
- Search filters client-side, with no-results text: "No playlists match "jaz"".

### 4.2b Source = Apple Music (paste link)
```
┌──────────────────────────────────────┐
│ Paste an Apple Music link            │  title1
│ Playlist link                        │
│ [🔗 https://music.apple.com/…   📋]  │  TextField url, trailing paste
│ In Apple Music, open the playlist →  │  helperText
│ Share → Copy link. It must be public.│
│                                      │
│ ┌──────────────────────────────────┐ │  preview Card after valid fetch
│ │ ▣ Sunday Morning     54 tracks   │ │  PlaylistRow (no chevron)
│ │   by Apple Music · public        │ │
│ └──────────────────────────────────┘ │
├──────────────────────────────────────┤
│ [             Next               ]   │
└──────────────────────────────────────┘
```
- The link is validated on paste/blur. While fetching, a Skeleton `playlist` row shows.
- **Errors:**
  - "That doesn't look like an Apple Music playlist link."
  - "This playlist is private or no longer exists."

### 4.3 Target service
Same as 4.1, titled "Copy to". The source service is hidden. Apple Music shows disabled with the subtitle "Can't add to Apple Music yet".

### 4.4 Destination: new or existing
```
┌──────────────────────────────────────┐
│ Where should it go?                  │  title1
│                                      │
│ ┌──────────────────────────────────┐ │  shown when a same-name playlist or saved link exists
│ │ ✓ Found on YouTube Music         │ │  Banner success
│ │ "Late Night Jazz" already exists │ │
│ │ (775 tracks). We'll add only     │ │
│ │ what's missing.                  │ │
│ └──────────────────────────────────┘ │
│ ◉ Update "Late Night Jazz"  RECOMMENDED│  radio Card
│   Adds missing tracks. Keeps your    │
│   order.                             │
│ ○ Create a new playlist              │  radio Card
│   Name [ Late Night Jazz          ]  │  TextField (only when selected)
│ ○ Pick another existing playlist ›   │  opens Sheet with PlaylistRow list
├──────────────────────────────────────┤
│ [             Next               ]   │
└──────────────────────────────────────┘
```
- **No match found:** no banner. "Create a new playlist" is preselected with the name prefilled.
- **Loading:** "Checking YouTube Music for an existing copy…" with a Skeleton card.

### 4.5 Review & start
```
┌──────────────────────────────────────┐
│ Ready to copy                        │  title1
│ ┌──────────────────────────────────┐ │
│ │ ◉ Spotify  →  ◉ YouTube Music    │ │
│ │ Late Night Jazz · 812 tracks     │ │
│ │ Into: Late Night Jazz (update)   │ │
│ └──────────────────────────────────┘ │
│ OPTIONS                              │
│ Remove duplicates in target   [off]  │  ListRow + Switch, off by default
│ Ask me about uncertain matches[on ]  │  off = auto-skip low confidence
│ Write method   Cookie (fast)      ›  │  YT target only → Settings
│                                      │
│ ⓘ Takes about 4 min. You can leave   │  footnote: estimate from counts
│   this screen. Progress is saved.    │
├──────────────────────────────────────┤
│ [        Start transfer          ]   │  primary lg → creates job, replace /job/[id]
└──────────────────────────────────────┘
```
- When the write method is Google: the estimate changes to "About 5 days at 190 songs per day. Continues automatically." with a warning-tone info line and a ghost "Use cookie method instead".

## 5. Sync progress (`/job/[jobId]`)

```
┌──────────────────────────────────────┐
│ ‹  Copying                     ⋯     │  back → Home (job keeps running); ⋯ = Cancel
│ ┌──────────────────────────────────┐ │  SyncProgressPanel
│ │ ◉ Spotify → ◉ YouTube Music      │ │
│ │ Late Night Jazz                  │ │  title2
│ │                                  │ │
│ │ 52%   about 3 min left           │ │  display + callout
│ │ ███████████░░░░░░░░░░            │ │
│ │                                  │ │
│ │ ✓ Read playlist        812 / 812 │ │
│ │ ✓ Match tracks         812 / 812 │ │
│ │ ◌ Add to YouTube Music 420 / 798 │ │
│ │   ███████████░░░░░░              │ │
│ │                                  │ │
│ │ ┌───────────┐ ┌───────────┐      │ │  counters 2×2
│ │ │ 420 Added │ │ 6 Already │      │ │
│ │ └───────────┘ └───────────┘      │ │
│ │ ┌───────────┐ ┌───────────┐      │ │
│ │ │ 9 Review ›│ │ 5 Not found│     │ │
│ │ └───────────┘ └───────────┘      │ │
│ │ [  Pause  ]          Cancel      │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │  Card tone warningSoft when needsReview>0
│ │ 14 tracks need a look            │ │
│ │ Confident matches are being added│ │
│ │ now. Review the rest any time.   │ │
│ │ [ Review 14 tracks ]             │ │  primary → /job/[id]/review
│ └──────────────────────────────────┘ │
│ You can leave this screen. Progress  │  footnote, platform-specific copy
│ is saved.                            │
└──────────────────────────────────────┘
```
- **Behavior:** writing does not wait for review. Confident matches are written as they arrive. Review decisions are queued as an extra final write batch. When the job reaches `done` with no unreviewed items, it auto-navigates (`replace`) to Result. If there are unreviewed items, the panel shows "Done, except 14 to review" with primary "Review 14 tracks" and ghost "Finish without reviewing" (undecided likely matches are added as suggested, undecided not-found tracks are skipped).
- **Paused for quota (Google backend):**
  ```
  │ ┌──────────────────────────────────┐ │
  │ │ ◷ Paused until tomorrow          │ │  Banner warning
  │ │ Google allows about 190 adds per │ │
  │ │ day. 190 added today. The other  │ │
  │ │ 622 continue tomorrow at 09:00.  │ │
  │ │ Switch to cookie method ›        │ │
  │ └──────────────────────────────────┘ │
  │ 23%   continues tomorrow at 09:00    │  bar tone warning
  ```
- **Resumed after app close:** Toast "Picked up where you left off · 420 of 812 done".
- **Offline:** Banner warning "You're offline. We'll retry when you're back." The panel shows `pausedOffline` and resumes automatically.
- **Error (auth expired):** Banner danger with "Reconnect". After reconnecting, the job resumes.
- **Cancel:** ConfirmDialog "Stop this transfer?" / "420 tracks already added stay in the playlist. You can run it again later to finish." with a destructive "Stop".
- **Loading (job hydrating):** Skeleton `card`.
- **Job not found:** EmptyState "This transfer isn't on this device".
- **Wide:** `wide` width, 2 columns `minmax(0, 1fr) 360px`. The left column holds the SyncProgressPanel. The right column holds a live "Needs review" preview (the first 5 MatchReviewRows, compact) plus a "Review all" button.

## 6. Matching review (`/job/[jobId]/review`)

```
┌──────────────────────────────────────┐
│ ‹  Review matches              ⋯     │  ⋯: "Skip all remaining", "Accept all ≥ 70%"
│ 5 of 14 decided                      │  subhead numeric textMuted
│ ( All 812 | Needs review 14 | Not found 5 )│ SegmentedControl, default "Needs review"
│ [🔍 Search tracks                  ] │  only on "All"
│                                      │
│ ┌──────────────────────────────────┐ │  MatchReviewRow (low)
│ │ [! Check · 64%]     ◉ YT Music   │ │
│ │ FROM SPOTIFY                     │ │
│ │ ▣ Blue in Green                  │ │
│ │   Miles Davis · Kind of Blue·5:37│ │
│ │ ┌──────────────────────────────┐ │ │
│ │ │BEST MATCH ON YOUTUBE MUSIC   │ │ │
│ │ │▣ Blue in Green (Live)        │ │ │
│ │ │  Miles Davis · 7:12          │ │ │  duration in warning (differs)
│ │ └──────────────────────────────┘ │ │
│ │ [Skip] [Other match…] [Use this] │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │  decided (collapsed)
│ │ ✓ Using "So What" · Miles Davis Undo│
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │  MatchReviewRow (notFound)
│ │ [× Not found]       ◉ YT Music   │ │
│ │ FROM SPOTIFY                     │ │
│ │ ▣ Untitled Demo 3 · Local Band   │ │
│ │ No match on YouTube Music.       │ │
│ │ [Skip]            [Search…]      │ │
│ └──────────────────────────────────┘ │
├──────────────────────────────────────┤
│ [  Done reviewing (5 skipped)    ]   │  primary; label "Done" when none would be skipped
└──────────────────────────────────────┘
```
- **Filters:**
  - "All" shows every track as TrackRow (status chip and confidence), filterable by search. Tapping a row opens the same alternatives Sheet.
  - "Needs review" shows low-confidence and not-found MatchReviewRows.
  - "Not found" shows only notFound rows.
  - Counts in the segments update live.
- **Other match… Sheet (tall):**
  - Title "Choose a match".
  - Up to 5 alternative candidate PlaylistRow-style rows (TrackRow + confidence, radio).
  - Below them, a TextField "Search YouTube Music" (searches via core with 400 ms debounce, showing Skeleton `track` × 3 while loading).
  - Footer primary "Use selected".
- **Empty (filter has nothing):** EmptyState `check-circle` "Nothing to review" / "Every track matched with high confidence." with action "Back to progress".
- **Loading:** SkeletonRow `card` × 3.
- **Done reviewing:** undecided likely matches are added as suggested; undecided not-found tracks are skipped (counted as "Not added"). The number on the button and in the toast counts only the skipped ones: "5 tracks skipped. You can review them from the result."
- **Wide:** `wide` width, list/detail layout. The left column (380) holds a compact list of rows (status chip, title, artist), with the selected row highlighted. The right column holds the full MatchReviewRow comparison as a larger side-by-side view, plus the alternatives inline (no Sheet). Keyboard: `j`/`k` or ↓/↑ move, `a` accepts, `s` skips, `o` opens other matches. The shortcuts are listed in a `footnote` under the header.

## 7. Result summary (`/job/[jobId]/result`)

```
┌──────────────────────────────────────┐
│ ‹  Done                              │  back → Home
│           ( ✓ )                      │  80 circle successSoft, check 40 success
│   Late Night Jazz is on              │  title1 centered
│   YouTube Music                      │
│   Took 3 min 41 s                    │  footnote textMuted
│ ┌──────────┬──────────┬──────────┐   │  3 stat tiles
│ │   798    │    6     │    8     │   │  title1 numeric
│ │  Added   │ Already  │Not found │   │  caption
│ │          │  there   │          │   │
│ └──────────┴──────────┴──────────┘   │
│ NOT FOUND (8)        Export ⤓        │  overline + ghost sm (menu: Copy as text / Download .csv / Share)
│ ┌──────────────────────────────────┐ │
│ │ ▣ Untitled Demo 3   [× Not found]│ │  TrackRow list (max 5, then "Show all 8")
│ │ ▣ Interlude         [- Skipped ] │ │
│ │ Show all 8 ›                     │ │
│ └──────────────────────────────────┘ │
├──────────────────────────────────────┤
│ [ Open in YouTube Music ↗ ]          │  primary (external-link) — opens target URL
│        Copy another playlist         │  ghost → /transfer
└──────────────────────────────────────┘
```
- **Perfect run:** no "Not found" section. The subtitle reads "All 812 tracks copied. Nice!"
- **Update run:** the title is "Late Night Jazz is up to date" and the tiles are Added 37 / Already there 775 / Not found 0.
- **Export formats:**
  - Text: `Artist – Title` per line.
  - CSV columns: `title,artist,album,durationMs,isrc,sourceUrl,reason`.
  - Web downloads `playlister-not-found-<slug>.csv`. Android uses the share sheet (`expo-sharing`).
- **Wide:** content width. The stat tiles and the list sit side by side (`1fr 1fr`).

## 8. History (`/history`)

```
┌──────────────────────────────────────┐
│ History                              │  Header large
│ ( Linked 6 | Runs 23 )               │  SegmentedControl
│ ┌──────────────────────────────────┐ │  Linked: PlaylistRow-like rows
│ │ ▣ Late Night Jazz          [⟳]   │ │  IconButton "Sync again"
│ │   ◉Spotify → ◉YT Music           │ │
│ │   Last synced 2 days ago · +37   │ │
│ ├──────────────────────────────────┤ │
│ │ ▣ Sunday Morning           [⟳]   │ │
│ │   ◉Apple Music → ◉Spotify        │ │
│ │   Paused · continues tomorrow    │ │  warning text + clock
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```
- **Runs tab:** a ListRow per job: "Late Night Jazz · 29 Dec, 14:02", subtitle "+37 added · 0 not found" or "Stopped at 420 / 812". The trailing MatchStatusChip-like tag is Done, Paused or Stopped. Tapping a row opens Result (or Progress if active).
- **Sync again:** immediately creates a job with the saved link settings and navigates to `/job/[id]`. If the source is Apple Music, the saved link URL is reused.
- **Link detail (`/history/[linkId]`):**
  - Source and target cards, then the last 10 runs.
  - Primary "Sync again".
  - Secondary "Copy to another playlist".
  - Ghost danger "Remove link" (Confirm: "Playlists themselves aren't deleted").
- **Empty:** EmptyState `clock` "No transfers yet" / "Copy a playlist and it'll show up here, ready to sync again." with action "New transfer".
- **Loading:** SkeletonRow `playlist` × 4.
- **Wide:** list/detail (list 420 on the left, Link detail on the right).

## 9. Settings (`/settings`)

```
┌──────────────────────────────────────┐
│ Settings                             │
│ APPEARANCE                           │
│ ( System | Light | Dark )            │  SegmentedControl, icons monitor/sun/moon
│ SERVICES                             │
│ Connections               3 of 3  ›  │  → /settings/connections
│ YOUTUBE MUSIC WRITE METHOD           │
│ ( Cookie (fast) | Google (official) )│  SegmentedControl
│ Cookie: adds hundreds of tracks per  │  footnote, changes with selection
│ minute. Google: about 190 per day.   │
│ Switch automatically if cookie   [on]│  ListRow + Switch
│ stops working                        │
│ MATCHING                             │
│ Ask about uncertain matches     [on] │
│ DATA                                 │
│ Clear match cache                 ›  │  Confirm (non-destructive wording)
│ Clear all data                    ›  │  text danger → Confirm destructive
│ ABOUT                                │
│ Version 0.1.0 · Source on GitHub ↗   │
└──────────────────────────────────────┘
```
- **Clear all data** confirm: "Clear everything on this device?" / "Disconnects all services and deletes history, links and saved progress. Your playlists on Spotify and YouTube Music aren't touched." with destructive "Clear everything". Afterward, `router.replace('/onboarding')` and a Toast "All data cleared".
- If the user selects Google but Google is not connected, the Google connect flow starts inline. On cancel, the control reverts.
- **Wide:** content width (720). Sections become Cards with ListRows.

## Global states

| State | Treatment |
|---|---|
| First paint | Background `bg` only. No splash animation on web. On native, the expo-splash-screen uses a `bg` color plus the mark. |
| Offline (global) | A Banner warning pinned under the header on Home and the Wizard: "You're offline. Connected services will be back when you are." |
| Service token expired | A Banner warning on Home plus a ServiceConnectCard `expired`. Jobs pause with `pausedUser` and reason "auth". |
| Unknown error | A Toast danger "Something went wrong. Try again." with "Details" opening a Sheet that shows the error code and message (selectable text, "Copy details"). |
| Reduced motion | Every transition is instant. Progress bars jump. Skeletons are static. |
