# `packages/ui` component specs

Every component is specified here precisely enough to build without design decisions. Token names refer to [design-system.md](design-system.md) (`space.lg` = 16, `radii.md` = 10, `colors.*` via `theme.colors.*`).

## Conventions (apply to all components)

- **Files.** `packages/ui/src/components/<Name>/<Name>.tsx` plus `index.ts`. Export everything from `packages/ui/src/index.ts`.
- **Theme.** `ThemeProvider` (props `{ mode: 'system' | 'light' | 'dark'; children }`) resolves the mode with `useColorScheme()`. `useTheme()` returns `{ name: ThemeName; colors: ColorTokens }`. Components never import `colors.light` directly.
- **Text.** Use the `<Text variant="body" color="text" numeric?>` primitive. It applies `typography[variant]`, `fontFamily` and `colors[color]`, and adds tabular numerals when `numeric` is set. Props: `{ variant?: TypographyVariant; color?: keyof ColorTokens; numeric?: boolean; numberOfLines?: number; align?: 'left'|'center'|'right'; children; accessibilityRole?: 'header' | 'text' }`. Default `body` / `text`.
- **Icon.** `<Icon name={FeatherName} size={16|20|24|40} color?: keyof ColorTokens />` wraps `Feather`. Icons are decorative by default (`accessibilityElementsHidden`, `importantForAccessibility="no"`, `aria-hidden` on web) unless the wrapping control supplies the label.
- **Pressables.** Use `Pressable` from React Native. Its state callback gives `pressed`. On web, `hovered` and `focused` come from react-native-web's Pressable (`({ pressed, hovered, focused })`).
  - **Pressed:** overlay `text` color at `opacity.pressedOverlay` (or the `primaryPressed` fill for primary). Transition `duration.instant`.
  - **Hover (web only):** overlay `opacity.hoverOverlay`. Transition `duration.fast`.
  - **Focus-visible (web, plus native keyboard):** an outline of `layout.focusRingWidth` (2) in `colors.focus` at offset `layout.focusRingOffset` (2), following the component radius + 2. On web, use `outlineStyle: 'solid'` / `outlineColor` / `outlineWidth` / `outlineOffset`. Never remove focus without this replacement.
  - **Disabled:** the whole component at `opacity.disabled` (0.4), `accessibilityState={{ disabled: true }}`, no press handlers, `cursor: 'not-allowed'` on web.
  - **Hit target:** at least `layout.minTouchTarget` (48 × 48). If the visual is smaller, add `hitSlop` to reach 48.
- **Web vs native.** react-native-web renders the same tree. Web-only additions are `cursor: 'pointer'`, hover states, `title` tooltips on IconButton, and keyboard handling (Enter/Space activate, Esc closes Sheet/Modal). Native-only additions are Android ripple (`android_ripple={{ color: <text @ 0.12>, borderless: false }}`) and haptics (none in v1).
- **Testing IDs.** Every component accepts `testID?: string`.

---

## Button

**Purpose.** The primary way to trigger an action. Each screen has at most one `primary` button.

```ts
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';
export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;          // default 'primary'
  size?: ButtonSize;                // default 'md'
  iconLeft?: FeatherName;
  iconRight?: FeatherName;
  loading?: boolean;                // shows spinner, keeps width, blocks presses
  disabled?: boolean;
  fullWidth?: boolean;              // stretch to container (default true on sm screens inside BottomBar)
  accessibilityHint?: string;
  testID?: string;
}
```

| Variant | Fill | Label/icon | Border | Pressed |
|---|---|---|---|---|
| primary | `primary` | `onPrimary` | none | fill `primaryPressed` |
| secondary | `surface` | `text` | 1 px `borderStrong` | overlay `text` @ 0.12 |
| ghost | transparent | `primary` | none | overlay `primary` @ 0.12 |
| danger | `dangerSoft` | `danger` | none | overlay `danger` @ 0.12 |

| Size | Height | Padding X | Text style | Icon | Gap |
|---|---|---|---|---|---|
| sm | 36 (hitSlop to 48) | `space.md` | `subhead` 600 | 16 | `space.xs` |
| md | 48 | `space.lg` | `bodyStrong` | 20 | `space.sm` |
| lg | 56 | `space.xl` | `headline` | 20 | `space.sm` |

- **Radius:** `radii.md`. The label is centered, single line, and truncates with an ellipsis.
- **Loading:** the label stays in the layout but is transparent (so width is kept). An `ActivityIndicator` (size `small`, label color) is centered on top. `accessibilityState={{ busy: true }}`. Presses are ignored.
- **Disabled:** see conventions.
- **A11y:** `accessibilityRole="button"`, `accessibilityLabel={label}`. On web this renders `<button>` semantics via role.

## IconButton

**Purpose.** Icon-only actions such as back, close, more, copy and remove.

```ts
export interface IconButtonProps {
  icon: FeatherName;
  accessibilityLabel: string;       // REQUIRED, e.g. "Close", "Remove track"
  onPress: () => void;
  variant?: 'ghost' | 'secondary' | 'primary';  // default 'ghost'
  size?: 'md' | 'lg';               // md: 40 visual / 20 icon, lg: 48 visual / 24 icon. default 'md'
  disabled?: boolean;
  testID?: string;
}
```

- **Shape:** a circle (`radii.pill`). `md` uses `hitSlop` 4 on each side to reach 48.
- **Colors:**
  - ghost: icon `textMuted`, pressed overlay.
  - secondary: `surface` fill with a 1 px `borderStrong` border and a `text` icon.
  - primary: `primary` fill with an `onPrimary` icon.
- **Web:** `title={accessibilityLabel}` gives a native tooltip.
- **A11y:** `accessibilityRole="button"`.

## TextField

**Purpose.** Single- or multi-line input, used for the Apple link, the cookie paste, the new playlist name and search.

```ts
export interface TextFieldProps {
  label: string;                    // always visible above the field (no placeholder-as-label)
  value: string;
  onChangeText: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  helperText?: string;              // below, textMuted
  errorText?: string;               // replaces helperText, danger, sets invalid state
  leadingIcon?: FeatherName;        // e.g. 'search', 'link'
  trailingAction?: { icon: FeatherName; accessibilityLabel: string; onPress: () => void }; // e.g. paste, clear
  multiline?: boolean;              // cookie paste: true, minHeight 120
  secureTextEntry?: boolean;        // cookie field: true when single-line; shows eye toggle as trailingAction
  autoCapitalize?: 'none' | 'sentences';
  keyboardType?: 'default' | 'url';
  disabled?: boolean;
  testID?: string;
}
```

- **Layout:** the label (`subhead`, `text`) has `space.xs` below it. The field is 48 tall (single line), padding X `space.md`, fill `surfaceSunken`, 1 px `borderStrong`, radius `radii.md`, input text `body`. The helper/error line (`footnote`) has `space.xs` above it. The icon and the text are separated by `space.sm`.
- **States:**
  - focus: border 2 px `focus` (inset so the layout does not shift; use `borderWidth: 2` and reduce padding by 1).
  - error: border 2 px `danger`, `alert-circle` 16 before the error text.
  - disabled: 0.4.
- **Multiline:** `minHeight: 120`, `textAlignVertical: 'top'`, padding Y `space.md`, monospace font (`fontFamilyMono`, `footnote` size) when used for the cookie.
- **A11y:** the input gets `accessibilityLabel={label}`. `accessibilityHint` is the helper text. An error is announced via `accessibilityLiveRegion="polite"` (Android) or `aria-live="polite"` (web) on the error text. On web, `<label htmlFor>` is achieved with `nativeID` plus `aria-labelledby`.

## Card

**Purpose.** Groups related content on `bg`.

```ts
export interface CardProps {
  children: React.ReactNode;
  padding?: SpaceToken;             // default 'lg'
  onPress?: () => void;             // makes the whole card pressable
  accessibilityLabel?: string;      // required when onPress set
  role?: 'radio' | 'button';        // default 'button'; needs onPress
  selected?: boolean;               // radio state; the caller draws it
  tone?: 'default' | 'primarySoft' | 'warningSoft' | 'dangerSoft' | 'successSoft';
  testID?: string;
}
```

- **Style:** `surface` fill (or the tone color), radius `radii.lg`, `shadow(1)` in light. In dark, a 1 px `border` replaces the shadow.
- **Pressable:** when `onPress` is set, use the pressed overlay, add the hover overlay and `cursor: pointer` on web, and set `accessibilityRole` to `role` (default `"button"`).
- **Spacing between stacked cards:** `space.md`.

## ListRow

**Purpose.** The generic row inside a Card or list group, used for settings, connections and history entries.

```ts
export interface ListRowProps {
  title: string;
  titleLines?: number;               // default 1
  subtitle?: string;                 // 1 line, textMuted
  leading?: React.ReactNode;         // icon (20) / ServiceBadge / artwork
  trailing?: React.ReactNode;        // value text, Switch, chevron, Button sm
  showChevron?: boolean;             // adds Feather 'chevron-right' 20 textMuted
  onPress?: () => void;
  divider?: boolean;                 // 1px `border` inset from left by leading width + space.md
  disabled?: boolean;
  destructive?: boolean;             // title in `danger`
  testID?: string;
}
```

- **Layout:** `minHeight: 56` (64 when a subtitle is present), padding X `space.lg`, padding Y `space.md`. Leading, body and trailing are separated by `space.md`. The title is `body` with `text` color, 1 line (`titleLines`). The subtitle is `footnote` with `textMuted`, 1 line.
- **A11y:** with `onPress`, `accessibilityRole="button"` and label `"${title}, ${subtitle}"`. Without it, the row is a `text` group.
- **Web:** hover overlay.

## ServiceBadge

**Purpose.** A compact, original identity for a service: a generic icon, an accent dot and the name.

```ts
export type ServiceId = 'spotify' | 'youtubeMusic' | 'appleMusic';
export interface ServiceBadgeProps {
  service: ServiceId;
  size?: 'sm' | 'md';               // sm: icon 16 + caption, md: icon 20 + subhead. default 'md'
  showName?: boolean;               // default true; when false, accessibilityLabel = name
  testID?: string;
}
export const SERVICE_META: Record<ServiceId, { name: string; icon: FeatherName; readOnly: boolean }> = {
  spotify: { name: 'Spotify', icon: 'disc', readOnly: false },
  youtubeMusic: { name: 'YouTube Music', icon: 'play-circle', readOnly: false },
  appleMusic: { name: 'Apple Music', icon: 'music', readOnly: true },
};
```

- **Layout:** a pill (`radii.pill`) with `surfaceSunken` fill and padding X `space.sm` / Y `space.xxs` (sm) or `space.md` / `space.xs` (md). It contains:
  - an accent dot (8 sm / 10 md, circle, `service[id]`)
  - a `space.xs` gap
  - the icon in `textMuted`
  - a `space.xs` gap
  - the name in `text`
- **Icon-only form (`showName=false`):** a 32 circle with `surfaceSunken` fill, the 16 icon in `text`, and a 2 px `service[id]` ring.
- **A11y:** `accessibilityLabel={name}`. The icon and dot are hidden from accessibility.

## ServiceConnectCard

**Purpose.** One card per service on the Connections screen and in onboarding.

```ts
export type ConnectionState =
  | { status: 'disconnected' }
  | { status: 'connecting' }
  | { status: 'connected'; accountLabel: string; method?: 'cookie' | 'google' | 'oauth' }
  | { status: 'expired'; accountLabel?: string }
  | { status: 'error'; message: string };
export interface ServiceConnectCardProps {
  service: ServiceId;
  state: ConnectionState;
  description: string;              // e.g. "Read and write playlists"
  onConnect: () => void;            // YouTube Music: opens method chooser sheet
  onDisconnect: () => void;
  onFix?: () => void;               // expired/error: "Reconnect"
  readOnlyNote?: string;            // Apple Music: "Read-only · paste a public link"
  testID?: string;
}
```

- **Layout:** a Card with padding `space.lg`.
  - Row 1: ServiceBadge `md`, then flexible space, then a status chip (`caption` in a pill: Connected uses `successSoft`/`success` with `check`; Expired uses `warningSoft`/`warning` with `alert-circle`; Error uses `dangerSoft`/`danger` with `alert-triangle`).
  - Row 2 (`space.sm` below): the description (`footnote`, `textMuted`). When connected, it reads "Connected as {accountLabel} · via cookie".
  - Row 3 (`space.md` below), the actions:
    - disconnected: primary sm "Connect".
    - connecting: primary sm loading.
    - connected: ghost sm "Disconnect" (asks for confirmation).
    - expired/error: secondary sm "Reconnect".
- **Apple Music:** no connect button. Show `readOnlyNote` with an `info` icon. The status chip reads "No sign-in needed".
- **A11y:** the card is a group with label `"${name}, ${statusText}"`.

## PlaylistRow

**Purpose.** A selectable playlist in pickers and history.

```ts
export interface PlaylistRowProps {
  name: string;
  trackCount?: number; // omitted when the service doesn't say
  service: ServiceId;
  artworkUrl?: string;
  owner?: string;                   // "by tanaka"
  selected?: boolean;               // picker selection
  badge?: { label: string; tone: 'primary' | 'success' | 'warning' }; // e.g. "Linked", "Exists on target"
  onPress?: () => void;
  testID?: string;
}
```

- **Layout:** `minHeight: 72`, padding X `space.lg`, padding Y `space.md`, gap `space.md`.
  - **Artwork:** `layout.artwork.md` (56) square, radius `radii.md`. When there is no artwork, show a placeholder with `surfaceSunken` fill, a 3 px left stripe in `service[id]`, and a centered `list` icon (20, `textMuted`).
  - **Body:** the name (`bodyStrong`, 1 line), then the meta line (`footnote`, `textMuted`, numeric): "812 tracks · by tanaka".
  - **Badge:** an optional chip after the name line.
  - **Trailing:** when selected, a `check-circle` 24 in `primary` and a 2 px `primary` border on the row (radius `radii.lg`, `primarySoft` fill). Otherwise a `chevron-right`.
- **A11y:** `accessibilityRole="radio"` in pickers (`accessibilityState={{ selected }}`), otherwise `button`. Label: "Late Night Jazz, 812 tracks, Spotify", plus the badge label when there is one.

## MatchStatusChip (used by TrackRow and MatchReviewRow)

```ts
export type MatchStatus = 'matched' | 'low' | 'notFound' | 'skipped' | 'duplicate' | 'pending' | 'added';
export interface MatchStatusChipProps {
  status: MatchStatus;
  confidence?: number /* 0–1 */;
  label?: string;                    // replaces the status's own text
}
```

| status | icon | fill / text | label |
|---|---|---|---|
| matched | `check-circle` | `successSoft` / `success` | "Matched" (+ " · 97%" when confidence shown) |
| added | `check` | `successSoft` / `success` | "Added" |
| low | `alert-circle` | `warningSoft` / `warning` | "Check · 64%" |
| notFound | `x-circle` | `dangerSoft` / `danger` | "Not found" |
| skipped | `minus-circle` | `surfaceSunken` / `textMuted` | "Skipped" |
| duplicate | `copy` | `surfaceSunken` / `textMuted` | "Already there" |
| pending | `clock` | `surfaceSunken` / `textMuted` | "Waiting" |

- **Layout:** a pill with height 24, padding X `space.sm`, icon 16, gap `space.xs`, `caption` text, numeric.
- **Confidence thresholds** (from core): ≥ 0.85 is matched. 0.6–0.85 is low. Below 0.6 there is no candidate, so the track counts as notFound.

## TrackRow

**Purpose.** One track inside the transfer review and result lists.

```ts
export interface TrackRowProps {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  artworkUrl?: string;
  status?: MatchStatus;
  confidence?: number;
  showConfidence?: boolean;         // default false (true in review)
  index?: number;                   // shows "12" in a 28-wide numeric column
  onPress?: () => void;
  testID?: string;
}
```

- **Layout:** `minHeight: 64`, padding X `space.lg`, padding Y `space.sm`, gap `space.md`.
  - **Optional index:** `footnote`, `textMuted`, numeric, right-aligned, width 28.
  - **Artwork:** `layout.artwork.sm` (40), radius `radii.sm`.
  - **Body:** the title (`body`, 1 line), then "Artist · 3:42" (`footnote`, `textMuted`, 1 line).
  - **Trailing:** a MatchStatusChip.
- **Performance:** rows are rendered in `FlatList` (or `FlashList` if the tech lead adds it) with `getItemLayout` at a fixed 64 height.
- **A11y:** label "Title by Artist, status label".

## MatchReviewRow

**Purpose.** Resolve one uncertain track by comparing the source track with the best candidate, then accept it, pick an alternative or skip.

```ts
export interface MatchCandidate { id: string; title: string; artist: string; album?: string; durationMs?: number; artworkUrl?: string; confidence: number; }
export interface MatchReviewRowProps {
  source: { title: string; artist: string; album?: string; durationMs?: number; artworkUrl?: string; service: ServiceId };
  target: ServiceId;
  candidate?: MatchCandidate;       // undefined => not found
  alternatives?: MatchCandidate[];  // up to 5, shown in Sheet
  decision?: 'accepted' | 'skipped' | { pickedId: string };
  onAccept: () => void;
  onPickAlternative: () => void;    // opens Sheet listing alternatives + search field
  onSkip: () => void;
  onUndo?: () => void;
  layout?: 'detail';                // list/detail pane: always a card, tracks side by side if they fit
  testID?: string;
}
```

- **Mobile layout (< md):** a Card with padding `space.lg`. Separate stacked cards by `space.md`.
  1. Header line: a MatchStatusChip (`low` with confidence, or `notFound`), then flexible space, then the target ServiceBadge `sm`.
  2. Two blocks stacked with `space.sm` between them. Each block contains:
     - a 40 artwork
     - an `overline` label in `textMuted`: "FROM SPOTIFY" or "BEST MATCH ON YOUTUBE MUSIC"
     - the title in `bodyStrong`
     - "Artist · Album · 3:42" in `footnote`, `textMuted`
     The candidate block has a `surfaceSunken` fill, radius `radii.md` and padding `space.md`. Any part that differs from the source (artist, or duration off by more than 5 s) is shown in `warning` color with weight 600.
  3. Action row (`space.md` above), equal-width buttons with gap `space.sm`: secondary sm "Skip", secondary sm "Other match…", primary sm "Use this". When `candidate` is undefined (nothing reached the 0.70 medium threshold), the chip is `notFound` and the actions are secondary "Skip" and primary "Other match…" if there are weaker `alternatives` to choose from, else "Search…" (opens the alternatives Sheet in search mode). A weaker match is never offered on the card itself.
- **Wide layout (≥ md):** a single row inside a list group, `minHeight: 88`, grid columns `1fr 24px 1fr auto auto`. The source sits on the left, an `arrow-right` icon in the middle, the candidate on the right, then the MatchStatusChip, and the actions are IconButtons with text tooltips (`check` Use this, `search` Other match, `skip-forward` Skip) or sm buttons when the width is ≥ 1120.
- **Decided state:** the card collapses to a 56 row: a check or skip icon, "Using *Title* by Artist" or "Skipped", and a ghost sm "Undo". Animate height over `duration.base` with `easing.standard` (instant when reduced motion is on).
- **A11y:**
  - The card is a group labelled "Track 3 of 14: Title by Artist. Best match: Title by Artist, 64 percent."
  - Each button has an explicit label ("Use this match", "Other match for this track", "Skip this track").
  - After a decision, focus moves to the next undecided card.

## ProgressBar

```ts
export interface ProgressBarProps {
  value: number;                    // 0–1; ignored when indeterminate
  indeterminate?: boolean;
  tone?: 'primary' | 'warning' | 'success';  // warning = paused, success = done
  size?: 'sm' | 'md';               // height 4 / 8. default 'md'
  accessibilityLabel: string;       // "Matching tracks"
}
```

- **Track:** `surfaceSunken`, `radii.pill`. **Fill:** the tone color, same radius.
- **Width:** animated over `duration.progress` with `easing.standard`. Never animate backwards (clamp to the previous max per session).
- **Indeterminate:** a 30% wide fill slides across in 1200 ms, `easing.linear`, looping. With reduced motion, show a static 30% fill at 0.5 opacity instead.
- **A11y:** `accessibilityRole="progressbar"`, `accessibilityValue={{ min: 0, max: 100, now: Math.round(value*100) }}`. On web, `role="progressbar"` plus `aria-valuenow`.

## SyncProgressPanel

**Purpose.** The heart of the Sync screen. It shows the three phases, counts, ETA, the paused-for-quota state and the controls.

```ts
export type SyncPhase = 'reading' | 'matching' | 'writing';
export type SyncRunState = 'running' | 'pausedQuota' | 'pausedUser' | 'pausedOffline' | 'error' | 'done';
export interface PhaseProgress { done: number; total: number | null; } // null total => indeterminate
export interface SyncProgressPanelProps {
  source: ServiceId;
  target: ServiceId;
  playlistName: string;
  currentPhase: SyncPhase;
  phases: Record<SyncPhase, PhaseProgress>;
  runState: SyncRunState;
  etaSeconds?: number;              // omit when unknown; show "Estimating…"
  resumeAt?: Date;                  // pausedQuota: next quota reset
  quotaUsedToday?: { used: number; limit: number }; // google backend
  counts: { added: number; duplicates: number; needsReview: number; notFound: number };
  errorMessage?: string;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;             // confirm dialog
  onReview: () => void;             // needsReview > 0
  onSwitchToCookie?: () => void;    // pausedQuota on google backend
  testID?: string;
}
```

**Layout (mobile, inside Card, padding `space.xl`):**

1. Route line: ServiceBadge(source) → `arrow-right` (20, `textMuted`) → ServiceBadge(target), gap `space.sm`. Then the playlist name in `title2`, `space.sm` below.
2. **Hero number** (`space.xl` below): the overall percent in `display`, numeric (e.g. "52%"). Next to it, the ETA line in `callout`, `textMuted` ("about 3 min left" or "Estimating…" while running, "Continues tomorrow at 09:00", "Paused", "Stopped"; nothing when done, which always shows 100%).
3. **Overall ProgressBar** `md` (`space.md` below). Weights: reading 10%, matching 45%, writing 45%.
4. **Phase list** (`space.xl` below): 3 rows, each 48 tall:
   - Status icon (20): done uses `check-circle` in `success`. Active uses a spinner (or `pause-circle` in `warning` when paused). Upcoming uses `circle` in `textMuted`.
   - Label (`body`): "Read playlist", "Match tracks", "Add to YouTube Music".
   - Right side: the count (`subhead`, numeric) "812 / 812".
   - Under the active row only: a ProgressBar `sm` indented to align with the label.
5. **Counters grid** (`space.xl` below): 4 tiles in a 2 × 2 grid (4 × 1 at ≥ md), gap `space.sm`. Each tile has a `surfaceSunken` fill, radius `radii.md` and padding `space.md`. The number is `title2` numeric and the label is `caption` `textMuted`. Tiles: Added, Already there, Needs review, Not found. "Needs review" > 0 makes the tile pressable (calls `onReview`) with a `warning` number.
6. **Controls** (`space.xl` below):
   - running: secondary "Pause" plus ghost "Cancel".
   - paused: primary "Resume" plus ghost "Cancel".
   - done: hidden (the screen navigates to Result).

**Paused for quota.** A `Banner` (tone `warning`, icon `clock`) sits above the panel content:
- Title: "Paused until tomorrow"
- Body: "Google allows about 190 adds per day. 190 added today. The remaining 622 continue tomorrow at 09:00."
- Action: `onSwitchToCookie` "Switch to cookie method".
The overall bar uses tone `warning`. The ETA line reads "Continues tomorrow at 09:00". "Resume" stays disabled until `resumeAt`. Show "Resumes automatically when you open Playlister" as `footnote`.

**Offline / error:** the Banner uses tone `danger` (error) or `warning` (offline) with the microcopy from principles.md. The Resume action becomes primary.

**A11y:**
- The hero percent plus ETA region has `accessibilityLiveRegion="polite"` / `aria-live="polite"`. Announcements are throttled to at most once every 10 s (the component keeps the last announced value and only updates the live text when 10 s have passed or the phase changes).
- Each phase row is labelled "Match tracks, in progress, 312 of 812".

**Web vs native:** on web, add `document.title = "52% · Playlister"` while running (restore it on unmount). Native shows no notification in v1.

## SegmentedControl

```ts
export interface SegmentedControlProps<T extends string> {
  options: { value: T; label: string; count?: number }[];  // 2–4 options
  value: T;
  onChange: (v: T) => void;
  accessibilityLabel: string;       // "Filter tracks"
  fullWidth?: boolean;              // default true on < md
  testID?: string;
}
```

- **Layout:** the track is 40 tall with `surfaceSunken` fill, `radii.pill`, padding `space.xxs` and a 1 px `border`. When stretched, each segment takes the width of its label plus an equal share of the rest, so that long labels with counts fit on a phone; otherwise the segments are as wide as the widest label. The label is `subhead`, with the optional count in numeric `caption` after it ("Low · 9").
- **Selected thumb:** `surface` fill (`surfaceRaised` in dark), `radii.pill`, `shadow(1)`, label `text` weight 600. Unselected labels are `textMuted`. The thumb slides over `duration.base` with `easing.standard`.
- **Hit target:** the 40 visual height plus `hitSlop` vertical 4 reaches 48.
- **A11y:** the container has `accessibilityRole="tablist"`. Each segment has `accessibilityRole="tab"` and `accessibilityState={{ selected }}`. On web, arrow keys move the selection.

## Toast

```ts
export interface ToastOptions {
  message: string;                  // ≤ 60 chars
  tone?: 'neutral' | 'success' | 'danger';
  action?: { label: string; onPress: () => void };   // e.g. "Undo"
  durationMs?: number;              // default 4000; 6000 when action present
}
// API: const toast = useToast(); toast.show(opts). Provider: <ToastProvider> at app root.
```

- **Layout:** `surfaceRaised` fill in dark, `text` fill in light (inverse: label in `bg` color), radius `radii.lg`, `shadow(2)`, padding X `space.lg`, padding Y `space.md`, `minHeight: 48`, max width 480.
  - Optional leading icon (`check-circle` for success, `alert-triangle` for danger).
  - Message in `callout`.
  - Action as a text button in `primarySoft` color (light) or `primary` (dark), `subhead` 600.
- **Position:** bottom center, `space.lg` from the safe-area bottom (above the BottomBar when present). At ≥ lg, bottom-left of the content area (the app passes the sidebar width as `leftInset`). Only one toast at a time: a new one replaces the old.
- **Motion:** enters with translateY 16→0 plus opacity over `duration.base` with `decelerate`. Exits over `duration.fast` with `accelerate`.
- **A11y:** `accessibilityLiveRegion="polite"` / `role="status"`. Danger toasts use `assertive` / `role="alert"`. On native, call `AccessibilityInfo.announceForAccessibility(message)`.

## Banner

```ts
export interface BannerProps {
  tone: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  body?: string;
  icon?: FeatherName;               // default per tone: info, check-circle, alert-circle, alert-triangle
  action?: { label: string; onPress: () => void };
  onDismiss?: () => void;           // shows IconButton 'x'
  testID?: string;
}
```

- **Colors:** info uses `primarySoft` / `onPrimarySoft`. The other tones use their `*Soft` fill with strong text for the title and icon. The body uses `text`.
- **Layout:** radius `radii.lg`, padding `space.lg`, row gap `space.md`. Icon 20 at the top-left. The title is `bodyStrong` and the body is `footnote` with `space.xxs` between them. The action is a ghost sm button below the body, aligned left, `space.sm` above. The dismiss button sits at the top-right.
- **A11y:** `role="alert"` for danger, `role="status"` otherwise.

## EmptyState

```ts
export interface EmptyStateProps {
  icon: FeatherName;                // 40
  title: string;                    // title2
  body?: string;                    // callout textMuted, max 2 lines, max width 320
  action?: { label: string; onPress: () => void; variant?: ButtonVariant };
  testID?: string;
}
```

- **Layout:** centered column with padding `space.xxl`. The icon sits in an 80 circle with `surfaceSunken` fill and a `textMuted` icon. Gaps: icon→title `space.lg`, title→body `space.sm`, body→action `space.xl`.
- **A11y:** the title has `accessibilityRole="header"`.

## Skeleton

```ts
export interface SkeletonProps { width: number | `${number}%`; height: number; radius?: keyof typeof radii; }
export function SkeletonRow(props: { variant: 'playlist' | 'track' | 'card' }): JSX.Element; // prebuilt rows
```

- **Fill:** `surfaceSunken`. Shimmer is an opacity pulse 1 → 0.55 → 1 over 1200 ms (`easing.standard`, loop). Reduced motion shows a static fill.
- **Prebuilt rows:**
  - `playlist`: 56 square plus two bars (60% × 14, 35% × 12).
  - `track`: 40 square plus two bars (70% × 14, 40% × 12).
  - `card`: 100% × 120, radius `lg`.
- **A11y:** the container has `accessibilityLabel="Loading"`, `accessibilityState={{ busy: true }}`. Individual blocks are hidden.

## Sheet / Modal

```ts
export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;         // sticky buttons
  size?: 'auto' | 'tall';           // tall = 90% height on mobile
  dismissible?: boolean;            // default true (scrim tap / Esc / back)
  testID?: string;
}
export interface ConfirmDialogProps {
  visible: boolean; title: string; body: string;
  confirmLabel: string; cancelLabel?: string;   // default "Cancel"
  destructive?: boolean;            // confirm uses 'danger' variant
  onConfirm: () => void; onCancel: () => void;
}
```

- **Mobile (< md): bottom sheet.** Built on RN `Modal` (`transparent`, `animationType="none"`) with a custom animation.
  - Scrim: `scrim`.
  - Sheet: `surface` (`surfaceRaised` in dark), top radius `radii.xl`, `shadow(3)`.
  - A grab handle (36 × 4, `borderStrong`, pill) sits `space.sm` from the top.
  - Header: 56 tall, title `headline` on the left, IconButton `x` on the right.
  - Content padding `space.lg`. The footer is padded `space.lg` with a top `border`, plus the safe-area bottom.
  - Enters with translateY 100%→0 over `duration.slow` (`decelerate`) and exits over `duration.base` (`accelerate`).
- **Wide (≥ md): centered modal.** Width 560 (`tall`: 720 wide, max 85vh), radius `radii.xl`, same header and footer, scale 0.98→1 plus opacity over `duration.base`.
- **ConfirmDialog:** always a centered modal, width min(400, 100% − 32). Footer buttons are right-aligned: secondary Cancel, then primary or danger Confirm.
- **A11y:**
  - On open, focus moves to the title. Focus is trapped on web.
  - Esc and Android back call `onClose` when dismissible.
  - Web: `role="dialog"`, `aria-modal="true"`, `aria-labelledby` the title.
  - Native: `accessibilityViewIsModal`.

## Screen layout and Header

```ts
export interface ScreenProps {
  title?: string;                   // passed to Header; also web document title "<title> · Playlister"
  header?: HeaderProps | false;     // false => no header (onboarding)
  children: React.ReactNode;
  scroll?: boolean;                 // default true (ScrollView); false for FlatList screens
  width?: 'content' | 'wide';       // max width layout.contentMaxWidth (720) or wideMaxWidth (1120)
  bottomBar?: React.ReactNode;      // sticky primary action area
  testID?: string;
}
export interface HeaderProps {
  title: string;
  subtitle?: string;                // e.g. "Step 2 of 4"
  back?: boolean | (() => void);    // true => router.back()
  actions?: { icon: FeatherName; accessibilityLabel: string; onPress: () => void }[]; // max 2
  large?: boolean;                  // large title (title1) under the bar on top-level screens
}
```

- **Screen:**
  - `SafeAreaView` (edges top, left, right), `bg` fill.
  - The content column is centered with `maxWidth` set by `width`, padding X `layout.screenPaddingX[bp]`, padding top `space.lg`, padding bottom `space.xxxl` (plus the bottom bar height when a bar is present).
  - Vertical rhythm between sections is `space.xl`.
  - Section headings use the `overline` style in `textMuted`, uppercase, with `space.sm` below.
- **BottomBar (mobile < lg):**
  - Absolute bottom, `surface` fill, top `border`, `shadow(2)`, padding `space.lg`, plus the safe-area bottom.
  - Contains 1 or 2 buttons. With 2, the primary goes on the right and both share the width equally.
  - At ≥ lg, the bar is not sticky: buttons render inline at the end of the content, right-aligned.
- **Header:**
  - 56 tall, `bg` fill (no border until scrolled, then 1 px `border`).
  - Back button: IconButton `chevron-left` with label "Back".
  - Title: `headline`, **left-aligned after the back button** on every platform, 1 line.
  - Actions on the right.
  - When `large`, the bar title is hidden at scroll 0 and a `title1` title renders as the first content (`space.xs` top / `space.lg` bottom). The bar title fades in after 40 px of scroll.
- **Navigation chrome:**
  - < lg: bottom tab bar, 64 tall plus safe area, `surface` fill, top `border`, with 3 tabs: Home (`home`), History (`clock`), Settings (`settings`). Each tab has a 24 icon over a `caption` label. Active is `primary`, inactive is `textMuted`. The active tab also gets a 32 × 4 pill indicator in `primarySoft` behind the icon, so state is not shown by color alone.
  - ≥ lg: a left sidebar of `layout.sidebarWidth` (248) with `surface` fill and a right `border`.
    - Top: the wordmark "Playlister" (`headline`, `text`) with an original mark: two offset rounded squares (16 px) in `primary` and `primarySoft`.
    - Nav items: 44 tall, radius `radii.md`, active `primarySoft` fill with `onPrimarySoft` text.
    - Bottom: a "New transfer" primary button.
- **A11y:**
  - The header title has `accessibilityRole="header"`.
  - Tab bar: `role="tablist"` (expo-router Tabs handles this).
  - Web: the first focusable element is a "Skip to content" link, visually hidden until focused.

## Component inventory checklist

Button · IconButton · Text · Icon · TextField · Card · ListRow · ServiceBadge · ServiceConnectCard · PlaylistRow · MatchStatusChip · TrackRow · MatchReviewRow · ProgressBar · SyncProgressPanel · SegmentedControl · Toast (+ ToastProvider/useToast) · Banner · EmptyState · Skeleton (+ SkeletonRow) · Sheet · ConfirmDialog · Screen · Header · BottomBar · ThemeProvider/useTheme · Switch (wrap RN `Switch` with `trackColor={{ true: primary, false: borderStrong }}`, `thumbColor` `surface`, a11y label required).
