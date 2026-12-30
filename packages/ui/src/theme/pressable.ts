import { Platform, type ViewStyle } from 'react-native';
import { layout, opacity } from '../tokens';
import type { Theme } from './ThemeProvider';

export interface PressState {
  pressed: boolean;
  hovered?: boolean;
  focused?: boolean;
}

// React Native marks style properties read-only; this one is built up step by step.
type MutableViewStyle = { -readonly [K in keyof ViewStyle]: ViewStyle[K] };

/** '#RRGGBB' → 'rgba(r,g,b,a)' */
export function withAlpha(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Overlay color + focus ring per components.md "Pressables". */
export function interactionStyle(
  state: PressState,
  theme: Theme,
  opts: { radius: number; overlayColor?: string; disabled?: boolean },
): ViewStyle {
  const web = Platform.OS === 'web';
  const style: MutableViewStyle = { borderRadius: opts.radius };

  if (opts.disabled) {
    style.opacity = opacity.disabled;
    // React Native types `cursor` as 'auto' | 'pointer'; react-native-web accepts any CSS cursor.
    if (web) style.cursor = 'not-allowed' as ViewStyle['cursor'];
    return style;
  }

  if (web) style.cursor = 'pointer';

  const overlay = opts.overlayColor ?? theme.colors.text;
  if (state.pressed) {
    style.backgroundColor = withAlpha(overlay, opacity.pressedOverlay);
  } else if (web && state.hovered) {
    style.backgroundColor = withAlpha(overlay, opacity.hoverOverlay);
  }

  if (web && state.focused) {
    style.outlineStyle = 'solid';
    style.outlineColor = theme.colors.focus;
    style.outlineWidth = layout.focusRingWidth;
    style.outlineOffset = layout.focusRingOffset;
  }

  return style;
}
