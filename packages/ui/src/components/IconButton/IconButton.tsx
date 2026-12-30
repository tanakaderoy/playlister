import { type ComponentRef, useEffect, useRef } from 'react';
import { Platform, Pressable, type View, type ViewStyle } from 'react-native';
import { type Theme, useTheme } from '../../theme/ThemeProvider';
import { layout, radii } from '../../tokens';
import { type FeatherName, Icon } from '../Icon';
import { androidRipple, PressOverlay, pressableLayers, rippleClip } from '../internal/pressable';

export interface IconButtonProps {
  icon: FeatherName;
  accessibilityLabel: string; // REQUIRED, e.g. "Close", "Remove track"
  onPress: () => void;
  variant?: 'ghost' | 'secondary' | 'primary'; // default 'ghost'
  size?: 'md' | 'lg'; // md: 40 visual / 20 icon, lg: 48 visual / 24 icon. default 'md'
  disabled?: boolean;
  testID?: string;
}

const SIZES = {
  md: { visual: 40, icon: 20 },
  lg: { visual: layout.minTouchTarget, icon: 24 },
} as const;

const ICON_COLOR = { ghost: 'textMuted', secondary: 'text', primary: 'onPrimary' } as const;

function fillStyle(
  variant: NonNullable<IconButtonProps['variant']>,
  pressed: boolean,
  { colors }: Theme,
): ViewStyle {
  switch (variant) {
    case 'primary':
      return { backgroundColor: pressed ? colors.primaryPressed : colors.primary };
    case 'secondary':
      return {
        backgroundColor: colors.surface,
        borderWidth: layout.borderWidth,
        borderColor: colors.borderStrong,
      };
    case 'ghost':
      return {};
  }
}

export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  variant = 'ghost',
  size = 'md',
  disabled = false,
  testID,
}: IconButtonProps) {
  const theme = useTheme();
  const metrics = SIZES[size];
  const hitSlop = (layout.minTouchTarget - metrics.visual) / 2;
  const ref = useRef<ComponentRef<typeof View>>(null);

  // react-native-web drops a `title` prop, so the tooltip is set on the DOM node itself.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    (ref.current as unknown as HTMLElement | null)?.setAttribute('title', accessibilityLabel);
  }, [accessibilityLabel]);

  return (
    <Pressable
      ref={ref}
      testID={testID}
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      hitSlop={hitSlop}
      android_ripple={disabled ? undefined : androidRipple(theme)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={(state) => [
        {
          width: metrics.visual,
          height: metrics.visual,
          alignItems: 'center',
          justifyContent: 'center',
          alignSelf: 'center',
        },
        fillStyle(variant, state.pressed && !disabled, theme),
        pressableLayers(state, theme, { radius: radii.pill, disabled }).style,
        rippleClip,
      ]}
    >
      {(state) => {
        // Primary swaps its fill when pressed, so it takes no pressed overlay.
        const pressed = state.pressed && variant !== 'primary';
        const { overlayColor } = pressableLayers({ ...state, pressed }, theme, {
          radius: radii.pill,
          disabled,
        });
        return (
          <>
            <PressOverlay color={overlayColor} radius={radii.pill} />
            <Icon name={icon} size={metrics.icon} color={ICON_COLOR[variant]} />
          </>
        );
      }}
    </Pressable>
  );
}
