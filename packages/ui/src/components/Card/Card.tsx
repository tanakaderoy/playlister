import type { ReactNode } from 'react';
import { Platform, Pressable, View, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { layout, radii, type SpaceToken, shadow, space } from '../../tokens';
import { androidRipple, PressOverlay, pressableLayers, rippleClip } from '../internal/pressable';

export interface CardProps {
  children: ReactNode;
  padding?: SpaceToken; // default 'lg'
  onPress?: () => void; // makes the whole card pressable
  accessibilityLabel?: string; // required when onPress set
  role?: 'radio' | 'button'; // default 'button'; needs onPress
  selected?: boolean; // radio state; the caller draws it
  tone?: 'default' | 'primarySoft' | 'warningSoft' | 'dangerSoft' | 'successSoft';
  testID?: string;
}

type KeyEvent = { key: string; preventDefault: () => void };

export function Card({
  children,
  padding = 'lg',
  onPress,
  accessibilityLabel,
  role = 'button',
  selected = false,
  tone = 'default',
  testID,
}: CardProps) {
  const theme = useTheme();
  const radio = role === 'radio';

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
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={radio ? { selected } : undefined}
      // react-native-web ignores `accessibilityState`, and a radio is announced as checked.
      aria-checked={radio ? selected : undefined}
      {...(Platform.OS === 'web' &&
        radio && {
          // It also only maps Space to a press for some roles, not radios.
          onKeyDown: (event: object) => {
            // react-native-web passes the DOM event, which React Native's types don't describe.
            const { key, preventDefault } = event as KeyEvent;
            if (key !== ' ') return;
            preventDefault.call(event);
            onPress();
          },
        })}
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
