# Design system — tokens

All values below are final. `packages/ui/src/tokens.ts` must be exactly the code block in this file (copy it as-is). Components and `apps/app` read colors only through `useTheme()` (see [components.md](components.md)). They never use hex literals or raw numbers for spacing.

Visual direction: **Ink & Indigo** (see [principles.md](principles.md)). Neutral surfaces, one indigo primary, and service colors only as small accents.

## Usage rules

- **Color roles**
  - `bg` is the app background behind everything.
  - `surface` is cards, list groups and sheets.
  - `surfaceRaised` is menus, toasts, popovers and the dark-mode sheet. In light mode it equals `surface` and is separated by a shadow.
  - `surfaceSunken` is input fills, skeleton blocks and progress tracks.
- **`border`** is for decorative dividers only (< 3:1). Control outlines (TextField, secondary Button, SegmentedControl track border) use `borderStrong` (≥ 3:1).
- **`*Soft` colors** are backgrounds for chips, banners and selected rows. Text on them uses the matching strong color (e.g. `warning` on `warningSoft`) or `onPrimarySoft`.
- **Service accents** (`service.spotify`, `service.youtubeMusic`, `service.appleMusic`) are used only for a 10 px dot, a 3 px left stripe on artwork placeholders, or a 2 px ring. Never use them for text, buttons or large fills. Always pair them with the service name in text.
- **Numbers** that change (counts, ETAs) use `fontVariant: ['tabular-nums']` on native and `font-variant-numeric: tabular-nums` on web (built into the `numeric` text style flag).
- **Dark mode** follows the system setting by default. Settings can override it with System / Light / Dark.

## `tokens.ts`

```ts
// packages/ui/src/tokens.ts
// Source of truth: docs/design/design-system.md. Do not edit values without updating the doc.
import { Platform } from 'react-native';

export type ThemeName = 'light' | 'dark';

export interface ColorTokens {
  bg: string;
  surface: string;
  surfaceRaised: string;
  surfaceSunken: string;
  text: string;
  textMuted: string;
  border: string;
  borderStrong: string;
  primary: string;
  primaryPressed: string;
  onPrimary: string;
  primarySoft: string;
  onPrimarySoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  focus: string;
  scrim: string;
  service: {
    spotify: string;
    youtubeMusic: string;
    appleMusic: string;
  };
}

export const colors: Record<ThemeName, ColorTokens> = {
  light: {
    bg: '#F6F6F9',
    surface: '#FFFFFF',
    surfaceRaised: '#FFFFFF',
    surfaceSunken: '#EEEEF3',
    text: '#15161D',
    textMuted: '#5A5D6E',
    border: '#E1E2EA',
    borderStrong: '#8B8E9E',
    primary: '#4C47D6',
    primaryPressed: '#3C37B8',
    onPrimary: '#FFFFFF',
    primarySoft: '#ECEBFC',
    onPrimarySoft: '#3A35B5',
    success: '#1D7A4C',
    successSoft: '#E3F4EA',
    warning: '#935600',
    warningSoft: '#FDF0DC',
    danger: '#C0322E',
    dangerSoft: '#FCE7E6',
    focus: '#2F6FEB',
    scrim: 'rgba(15, 16, 22, 0.48)',
    service: {
      spotify: '#1A9E4A',
      youtubeMusic: '#E0362C',
      appleMusic: '#E8336A',
    },
  },
  dark: {
    bg: '#0F1016',
    surface: '#181922',
    surfaceRaised: '#21232F',
    surfaceSunken: '#0A0B10',
    text: '#ECEDF3',
    textMuted: '#A3A6B6',
    border: '#2C2E3B',
    borderStrong: '#6A6D7E',
    primary: '#9C98FF',
    primaryPressed: '#B4B1FF',
    onPrimary: '#12112E',
    primarySoft: '#25234A',
    onPrimarySoft: '#C9C7FF',
    success: '#4FC68D',
    successSoft: '#143326',
    warning: '#F2B451',
    warningSoft: '#3A2C12',
    danger: '#FF7C73',
    dangerSoft: '#3E1A19',
    focus: '#8FB0FF',
    scrim: 'rgba(0, 0, 0, 0.64)',
    service: {
      spotify: '#3DD172',
      youtubeMusic: '#FF5A4F',
      appleMusic: '#FF5C8A',
    },
  },
};

// ---------- Typography ----------
export const fontFamily = Platform.select({
  web: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  default: undefined, // native: platform system font (Roboto on Android, SF on iOS)
});

export const fontFamilyMono = Platform.select({
  web: 'ui-monospace, "SF Mono", "Roboto Mono", Menlo, Consolas, monospace',
  android: 'monospace',
  default: 'Menlo',
});

export type FontWeight = '400' | '500' | '600' | '700';

export interface TextStyleToken {
  fontSize: number;
  lineHeight: number;
  fontWeight: FontWeight;
  letterSpacing: number;
}

export const typography = {
  display: { fontSize: 32, lineHeight: 40, fontWeight: '700', letterSpacing: -0.5 },
  title1: { fontSize: 24, lineHeight: 32, fontWeight: '700', letterSpacing: -0.3 },
  title2: { fontSize: 20, lineHeight: 28, fontWeight: '600', letterSpacing: -0.2 },
  headline: { fontSize: 17, lineHeight: 24, fontWeight: '600', letterSpacing: 0 },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400', letterSpacing: 0 },
  bodyStrong: { fontSize: 16, lineHeight: 24, fontWeight: '600', letterSpacing: 0 },
  callout: { fontSize: 15, lineHeight: 22, fontWeight: '400', letterSpacing: 0 },
  subhead: { fontSize: 14, lineHeight: 20, fontWeight: '500', letterSpacing: 0 },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400', letterSpacing: 0 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.2 },
  overline: { fontSize: 11, lineHeight: 16, fontWeight: '600', letterSpacing: 0.8 }, // UPPERCASE section labels
} as const satisfies Record<string, TextStyleToken>;

export type TypographyVariant = keyof typeof typography;

// ---------- Spacing (4 pt grid) ----------
export const space = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
  huge: 64,
} as const;

export type SpaceToken = keyof typeof space;

// ---------- Radii ----------
export const radii = {
  none: 0,
  sm: 6, // chips, checkboxes, small artwork (40 px)
  md: 10, // buttons, text fields, artwork (56 px)
  lg: 14, // cards, list groups, banners
  xl: 20, // sheets (top corners), modals
  pill: 999, // badges, segmented control, progress bar
} as const;

// ---------- Elevation ----------
export interface ElevationToken {
  // iOS / web via react-native-web
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  // Android
  elevation: number;
  // Web (use via Platform.select; react-native-web supports boxShadow string)
  boxShadow: string;
}

export const elevation: Record<0 | 1 | 2 | 3, ElevationToken> = {
  0: { shadowColor: '#000', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0, shadowRadius: 0, elevation: 0, boxShadow: 'none' },
  1: {
    // cards on bg (light only; dark uses border instead)
    shadowColor: '#0F1016', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 3, elevation: 1,
    boxShadow: '0 1px 3px rgba(15,16,22,0.06), 0 1px 2px rgba(15,16,22,0.04)',
  },
  2: {
    // toasts, menus, sticky bottom bars
    shadowColor: '#0F1016', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 12, elevation: 4,
    boxShadow: '0 4px 12px rgba(15,16,22,0.10), 0 1px 3px rgba(15,16,22,0.06)',
  },
  3: {
    // sheets, modals
    shadowColor: '#0F1016', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.16, shadowRadius: 32, elevation: 12,
    boxShadow: '0 12px 32px rgba(15,16,22,0.16), 0 2px 6px rgba(15,16,22,0.08)',
  },
};

/** Returns platform-correct shadow style. In dark theme, level 1 returns no shadow (use a 1px `border`). */
export function shadow(level: 0 | 1 | 2 | 3, theme: ThemeName) {
  const e = elevation[theme === 'dark' && level === 1 ? 0 : level];
  return Platform.select({
    web: { boxShadow: e.boxShadow },
    android: { elevation: e.elevation },
    default: {
      shadowColor: e.shadowColor,
      shadowOffset: e.shadowOffset,
      shadowOpacity: theme === 'dark' ? e.shadowOpacity * 2 : e.shadowOpacity,
      shadowRadius: e.shadowRadius,
    },
  });
}

// ---------- Motion ----------
export const duration = {
  instant: 80, // press feedback, color changes
  fast: 150, // hover, chip toggles, focus ring
  base: 220, // toasts, banners, segmented thumb
  slow: 320, // sheets, page transitions
  progress: 600, // progress-bar width tween between batch updates
} as const;

export const easing = {
  // cubic-bezier control points; use Easing.bezier(...) on native, `cubic-bezier(...)` on web
  standard: [0.2, 0, 0, 1] as const, // most transitions
  decelerate: [0, 0, 0, 1] as const, // entering (sheet in, toast in)
  accelerate: [0.3, 0, 1, 1] as const, // exiting (sheet out, toast out)
  linear: [0, 0, 1, 1] as const, // indeterminate shimmer only
};
// Reduced motion: when AccessibilityInfo.isReduceMotionEnabled() / prefers-reduced-motion,
// set every duration to 0 except `progress` (keep 0, jump), and disable skeleton shimmer (static fill).

// ---------- Layout ----------
export const breakpoints = {
  sm: 0, // phones (design at 360–430)
  md: 600, // large phones landscape / small tablets: two-column grids
  lg: 960, // tablets / desktop web: sidebar nav + list/detail panes
  xl: 1280, // wide desktop: content max width stops growing
} as const;

export const layout = {
  contentMaxWidth: 720, // single-column screens (wizard, settings, result)
  wideMaxWidth: 1120, // two-pane screens at >= lg
  sidebarWidth: 248, // >= lg navigation rail
  headerHeight: 56,
  bottomBarHeight: 64, // sticky action bar on mobile
  screenPaddingX: { sm: 16, md: 24, lg: 32 } as const,
  minTouchTarget: 48, // every pressable: min 48x48 (hitSlop allowed to reach it)
  focusRingWidth: 2,
  focusRingOffset: 2,
  borderWidth: 1,
  artwork: { sm: 40, md: 56, lg: 96 } as const,
} as const;

export const opacity = {
  disabled: 0.4,
  pressedOverlay: 0.12, // overlay of `text` color on ghost/secondary press
  hoverOverlay: 0.06,
} as const;

export const tokens = { colors, typography, space, radii, elevation, duration, easing, breakpoints, layout, opacity };
export type Tokens = typeof tokens;
```

## Contrast (WCAG 2.2 AA)

Ratios were computed with the WCAG relative-luminance formula. Body text needs ≥ 4.5:1. UI components and graphics need ≥ 3:1.

| Pair | Light | Dark | Requirement |
|---|---|---|---|
| `text` on `bg` | 16.72 | 16.25 | 4.5 ✔ |
| `text` on `surface` | 18.04 | 14.97 | 4.5 ✔ |
| `text` on `surfaceRaised` | 18.04 | 13.35 | 4.5 ✔ |
| `text` on `surfaceSunken` | 15.60 | 16.83 | 4.5 ✔ |
| `textMuted` on `bg` | 6.04 | 7.85 | 4.5 ✔ |
| `textMuted` on `surface` | 6.51 | 7.23 | 4.5 ✔ |
| `textMuted` on `surfaceRaised` | 6.51 | 6.45 | 4.5 ✔ |
| `textMuted` on `surfaceSunken` | 5.63 | 8.13 | 4.5 ✔ |
| `onPrimary` on `primary` | 6.60 | 7.29 | 4.5 ✔ |
| `onPrimary` on `primaryPressed` | 8.64 | 9.32 | 4.5 ✔ |
| `primary` (text links) on `surface` | 6.60 | 6.95 | 4.5 ✔ |
| `primary` on `bg` | 6.12 | 7.55 | 4.5 ✔ |
| `onPrimarySoft` on `primarySoft` | 7.58 | 9.24 | 4.5 ✔ |
| `success` on `surface` | 5.33 | 8.16 | 4.5 ✔ |
| `success` on `successSoft` | 4.67 | 6.40 | 4.5 ✔ |
| `warning` on `surface` | 5.88 | 9.51 | 4.5 ✔ |
| `warning` on `warningSoft` | 5.23 | 7.37 | 4.5 ✔ |
| `danger` on `surface` | 5.62 | 6.98 | 4.5 ✔ |
| `danger` on `dangerSoft` | 4.74 | 6.13 | 4.5 ✔ |
| `focus` ring on `bg` | 4.24 | 8.88 | 3 ✔ (non-text) |
| `focus` ring on `surface` | 4.57 | 8.18 | 3 ✔ (non-text) |
| `borderStrong` (control outline) on `surface` | 3.25 | 3.42 | 3 ✔ (non-text) |
| `service.spotify` dot on `surface` | 3.48 | 8.79 | 3 ✔ (non-text) |
| `service.youtubeMusic` dot on `surface` | 4.44 | 5.68 | 3 ✔ (non-text) |
| `service.appleMusic` dot on `surface` | 4.11 | 5.95 | 3 ✔ (non-text) |

`border` (light 1.29:1, dark 1.30:1) is decorative only and never the sole boundary of an interactive control.

Status is never shown by color alone. Every status chip has an icon and a text label (see `MatchStatusChip` in components.md).

## Icons

Use **Feather** from `@expo/vector-icons` (`import { Feather } from '@expo/vector-icons'`). It ships with Expo, has a calm 2 px stroke style, and works on web. Sizes: 16 (inline with caption/footnote), 20 (default, in rows and buttons), 24 (header and IconButton), 40 (EmptyState).

| Meaning | Feather name |
|---|---|
| Spotify (generic) | `disc` |
| YouTube Music (generic) | `play-circle` |
| Apple Music (generic) | `music` |
| Playlist | `list` |
| Transfer / new | `repeat` (transfer), `plus` |
| Arrow between services | `arrow-right` |
| Matched | `check-circle` |
| Low confidence | `alert-circle` |
| Not found | `x-circle` |
| Skipped | `minus-circle` |
| Duplicate | `copy` |
| Paused (quota) | `pause-circle` / `clock` |
| Resume | `play` |
| Sync again | `refresh-cw` |
| Connected / link | `link`, disconnect `log-out` |
| Paste | `clipboard` |
| Search | `search` |
| Filter | `sliders` |
| Export | `download`, share `share-2` |
| History | `clock` |
| Settings | `settings` |
| Theme | `sun` / `moon` / `monitor` |
| Close / back / chevron | `x`, `chevron-left`, `chevron-right`, `chevron-down` |
| Info / help | `info`, `help-circle` |
| Error banner | `alert-triangle` |
| External link | `external-link` |
| Delete | `trash-2` |

Never use a service's trademarked logo, wordmark or brand glyph. The generic icon plus the service name in text, plus the accent dot, is the whole service identity.
