import { ActivityIndicator, Pressable, View, type ViewStyle } from 'react-native';
import { type Theme, useTheme } from '../../theme/ThemeProvider';
import { type ColorTokens, layout, radii, space, typography } from '../../tokens';
import { type FeatherName, Icon } from '../Icon';
import { androidRipple, PressOverlay, pressableLayers, rippleClip } from '../internal/pressable';
import { Text } from '../Text';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';
export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant; // default 'primary'
  size?: ButtonSize; // default 'md'
  iconLeft?: FeatherName;
  iconRight?: FeatherName;
  loading?: boolean; // shows spinner, keeps width, blocks presses
  disabled?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string; // default `label`
  accessibilityHint?: string;
  testID?: string;
}

const SIZES = {
  sm: { height: 36, paddingX: space.md, text: 'subhead', icon: 16, gap: space.xs },
  md: {
    height: layout.minTouchTarget,
    paddingX: space.lg,
    text: 'bodyStrong',
    icon: 20,
    gap: space.sm,
  },
  lg: { height: 56, paddingX: space.xl, text: 'headline', icon: 20, gap: space.sm },
} as const;

type LabelColor = Extract<keyof ColorTokens, 'onPrimary' | 'text' | 'primary' | 'danger'>;

const LABEL_COLOR: Record<ButtonVariant, LabelColor> = {
  primary: 'onPrimary',
  secondary: 'text',
  ghost: 'primary',
  danger: 'danger',
};

function fillStyle(variant: ButtonVariant, pressed: boolean, { colors }: Theme): ViewStyle {
  switch (variant) {
    case 'primary':
      return { backgroundColor: pressed ? colors.primaryPressed : colors.primary };
    case 'secondary':
      return {
        backgroundColor: colors.surface,
        borderWidth: layout.borderWidth,
        borderColor: colors.borderStrong,
      };
    case 'danger':
      return { backgroundColor: colors.dangerSoft };
    case 'ghost':
      return {};
  }
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  iconLeft,
  iconRight,
  loading = false,
  disabled = false,
  fullWidth = false,
  accessibilityLabel = label,
  accessibilityHint,
  testID,
}: ButtonProps) {
  const theme = useTheme();
  const metrics = SIZES[size];
  const labelColor = LABEL_COLOR[variant];
  const inactive = disabled || loading;
  const hitSlop = Math.max(0, (layout.minTouchTarget - metrics.height) / 2);

  return (
    <Pressable
      testID={testID}
      onPress={inactive ? undefined : onPress}
      disabled={disabled}
      hitSlop={{ top: hitSlop, bottom: hitSlop }}
      android_ripple={inactive ? undefined : androidRipple(theme)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, busy: loading }}
      aria-busy={loading}
      style={(state) => {
        const pressed = state.pressed && !loading;
        const { style } = pressableLayers({ ...state, pressed }, theme, {
          radius: radii.md,
          disabled,
        });
        return [
          {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            alignSelf: fullWidth ? 'stretch' : 'center',
            minHeight: metrics.height,
            minWidth: layout.minTouchTarget,
            paddingHorizontal: metrics.paddingX,
          },
          fillStyle(variant, pressed && !disabled, theme),
          style,
          rippleClip,
        ];
      }}
    >
      {(state) => {
        // Primary swaps its fill when pressed, so it takes no pressed overlay.
        const pressed = state.pressed && !loading && variant !== 'primary';
        const { overlayColor } = pressableLayers({ ...state, pressed }, theme, {
          radius: radii.md,
          disabled,
          overlayColor:
            variant === 'ghost' || variant === 'danger' ? theme.colors[labelColor] : undefined,
        });
        return (
          <>
            <PressOverlay color={overlayColor} radius={radii.md} />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                flexShrink: 1,
                gap: metrics.gap,
                opacity: loading ? 0 : 1,
              }}
            >
              {iconLeft ? <Icon name={iconLeft} size={metrics.icon} color={labelColor} /> : null}
              <Text
                variant={metrics.text}
                color={labelColor}
                numberOfLines={1}
                style={[
                  { flexShrink: 1 },
                  size === 'sm' && { fontWeight: typography.bodyStrong.fontWeight },
                ]}
              >
                {label}
              </Text>
              {iconRight ? <Icon name={iconRight} size={metrics.icon} color={labelColor} /> : null}
            </View>
            {loading ? (
              <ActivityIndicator
                size="small"
                color={theme.colors[labelColor]}
                style={{ position: 'absolute' }}
              />
            ) : null}
          </>
        );
      }}
    </Pressable>
  );
}
