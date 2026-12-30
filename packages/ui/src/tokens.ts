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
  0: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
    boxShadow: 'none',
  },
  1: {
    // cards on bg (light only; dark uses border instead)
    shadowColor: '#0F1016',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
    boxShadow: '0 1px 3px rgba(15,16,22,0.06), 0 1px 2px rgba(15,16,22,0.04)',
  },
  2: {
    // toasts, menus, sticky bottom bars
    shadowColor: '#0F1016',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 4,
    boxShadow: '0 4px 12px rgba(15,16,22,0.10), 0 1px 3px rgba(15,16,22,0.06)',
  },
  3: {
    // sheets, modals
    shadowColor: '#0F1016',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.16,
    shadowRadius: 32,
    elevation: 12,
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

export const tokens = {
  colors,
  typography,
  space,
  radii,
  elevation,
  duration,
  easing,
  breakpoints,
  layout,
  opacity,
};
export type Tokens = typeof tokens;
