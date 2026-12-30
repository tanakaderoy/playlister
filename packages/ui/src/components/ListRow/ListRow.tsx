import { type ReactNode, useState } from 'react';
import { Platform, Pressable, View, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { layout, radii, space } from '../../tokens';
import { Icon } from '../Icon';
import { androidRipple, PressOverlay, pressableLayers } from '../internal/pressable';
import { Text } from '../Text';

export interface ListRowProps {
  title: string;
  titleLines?: number; // default 1
  subtitle?: string; // 1 line, textMuted
  leading?: ReactNode; // icon (20) / ServiceBadge / artwork
  trailing?: ReactNode; // value text, Switch, chevron, Button sm
  showChevron?: boolean; // adds Feather 'chevron-right' 20 textMuted
  onPress?: () => void;
  divider?: boolean; // 1px `border` inset from left by leading width + space.md
  disabled?: boolean;
  destructive?: boolean; // title in `danger`
  role?: 'radio' | 'button'; // default 'button'; needs onPress
  selected?: boolean; // radio state; the caller draws it, e.g. with `trailing`
  testID?: string;
}

const MIN_HEIGHT = 56;
const MIN_HEIGHT_WITH_SUBTITLE = 64;

type KeyEvent = { key: string; preventDefault: () => void };

export function ListRow({
  title,
  titleLines = 1,
  subtitle,
  leading,
  trailing,
  showChevron = false,
  onPress,
  divider = false,
  disabled = false,
  destructive = false,
  role = 'button',
  selected = false,
  testID,
}: ListRowProps) {
  const theme = useTheme();
  const [leadingWidth, setLeadingWidth] = useState(0);
  const label = subtitle ? `${title}, ${subtitle}` : title;
  const radio = role === 'radio';

  const base: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: subtitle ? MIN_HEIGHT_WITH_SUBTITLE : MIN_HEIGHT,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  };

  const content = (
    <>
      {leading ? (
        <View onLayout={(event) => setLeadingWidth(event.nativeEvent.layout.width)}>{leading}</View>
      ) : null}
      {/* Without onPress only the texts are grouped, so a trailing control stays reachable. */}
      <View
        style={{ flex: 1 }}
        accessible={!onPress}
        accessibilityRole={onPress ? undefined : 'text'}
      >
        <Text color={destructive ? 'danger' : 'text'} numberOfLines={titleLines}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" color="textMuted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {showChevron ? <Icon name="chevron-right" size={20} color="textMuted" /> : null}
      {divider ? (
        <View
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            // Starts where the title does.
            left: space.lg + (leading ? leadingWidth + space.md : 0),
            height: layout.borderWidth,
            backgroundColor: theme.colors.border,
          }}
        />
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View
        testID={testID}
        aria-disabled={disabled || undefined}
        style={[
          base,
          // Only the disabled look applies to a static row; it has no pointer or press states.
          disabled &&
            pressableLayers({ pressed: false }, theme, { radius: radii.none, disabled }).style,
        ]}
      >
        {content}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      android_ripple={disabled ? undefined : androidRipple(theme)}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={radio ? { disabled, selected } : { disabled }}
      // react-native-web ignores `accessibilityState`, and a radio is announced as checked.
      aria-checked={radio ? selected : undefined}
      {...(Platform.OS === 'web' &&
        radio && {
          // It also only maps Space to a press for some roles, not radios.
          onKeyDown: (event: object) => {
            // react-native-web passes the DOM event, which React Native's types don't describe.
            const { key, preventDefault } = event as KeyEvent;
            if (key !== ' ' || disabled) return;
            preventDefault.call(event);
            onPress();
          },
        })}
      style={(state) => [
        base,
        pressableLayers(state, theme, { radius: radii.none, disabled }).style,
      ]}
    >
      {(state) => (
        <>
          <PressOverlay
            color={pressableLayers(state, theme, { radius: radii.none, disabled }).overlayColor}
            radius={radii.none}
          />
          {content}
        </>
      )}
    </Pressable>
  );
}
