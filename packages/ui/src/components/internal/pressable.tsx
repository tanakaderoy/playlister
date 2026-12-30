import { Platform, type PressableProps, View, type ViewStyle } from 'react-native';
import { interactionStyle, type PressState, withAlpha } from '../../theme/pressable';
import type { Theme } from '../../theme/ThemeProvider';
import { opacity } from '../../tokens';

/**
 * Splits `interactionStyle()` so the overlay tint is drawn on its own layer (<PressOverlay>)
 * instead of replacing the control's fill.
 */
export function pressableLayers(
  state: PressState,
  theme: Theme,
  opts: { radius: number; overlayColor?: string; disabled?: boolean },
): { style: ViewStyle; overlayColor: ViewStyle['backgroundColor'] } {
  const { backgroundColor, ...style } = interactionStyle(state, theme, opts);
  return { style, overlayColor: backgroundColor };
}

export function PressOverlay({
  color,
  radius,
}: {
  color: ViewStyle['backgroundColor'];
  radius: number;
}) {
  if (!color) return null;
  return (
    <View
      aria-hidden
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        pointerEvents: 'none',
        borderRadius: radius,
        backgroundColor: color,
      }}
    />
  );
}

export function androidRipple(theme: Theme): PressableProps['android_ripple'] {
  return { color: withAlpha(theme.colors.text, opacity.pressedOverlay), borderless: false };
}

/** Android only clips the ripple to rounded corners when overflow is hidden. */
export const rippleClip: ViewStyle | undefined =
  Platform.OS === 'android' ? { overflow: 'hidden' } : undefined;
