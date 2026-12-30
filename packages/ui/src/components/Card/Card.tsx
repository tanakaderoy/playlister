import type { ReactNode } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { layout, radii, type SpaceToken, shadow, space } from '../../tokens';
import { androidRipple, PressOverlay, pressableLayers, rippleClip } from '../internal/pressable';

export interface CardProps {
  children: ReactNode;
  padding?: SpaceToken; // default 'lg'
  onPress?: () => void; // makes the whole card pressable
  accessibilityLabel?: string; // required when onPress set
  tone?: 'default' | 'primarySoft' | 'warningSoft' | 'dangerSoft' | 'successSoft';
  testID?: string;
}

export function Card({
  children,
  padding = 'lg',
  onPress,
  accessibilityLabel,
  tone = 'default',
  testID,
}: CardProps) {
  const theme = useTheme();

  if (__DEV__ && onPress && !accessibilityLabel) {
    throw new Error('<Card> requires an `accessibilityLabel` when `onPress` is set.');
  }

  const base: ViewStyle = {
    backgroundColor: theme.colors[tone === 'default' ? 'surface' : tone],
    borderRadius: radii.lg,
    padding: space[padding],
    ...(theme.name === 'dark'
      ? { borderWidth: layout.borderWidth, borderColor: theme.colors.border }
      : shadow(1, theme.name)),
  };

  if (!onPress) {
    return (
      <View testID={testID} style={base}>
        {children}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      android_ripple={androidRipple(theme)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={(state) => [
        base,
        pressableLayers(state, theme, { radius: radii.lg }).style,
        rippleClip,
      ]}
    >
      {(state) => (
        <>
          <PressOverlay
            color={pressableLayers(state, theme, { radius: radii.lg }).overlayColor}
            radius={radii.lg}
          />
          {children}
        </>
      )}
    </Pressable>
  );
}
