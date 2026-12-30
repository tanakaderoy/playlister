import {
  Platform,
  Switch as RNSwitch,
  type SwitchProps as RNSwitchProps,
  View,
} from 'react-native';
import { interactionStyle } from '../../theme/pressable';
import { useTheme } from '../../theme/ThemeProvider';
import { layout, radii, space } from '../../tokens';

export interface SwitchProps {
  value: boolean;
  onValueChange: (v: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
}

export function Switch({
  value,
  onValueChange,
  accessibilityLabel,
  disabled = false,
  testID,
}: SwitchProps) {
  const theme = useTheme();
  const { colors } = theme;
  // react-native-web colors the "on" thumb from its own prop, which React Native's types omit.
  const webProps = Platform.select({ web: { activeThumbColor: colors.surface } }) as
    | Partial<RNSwitchProps>
    | undefined;

  return (
    <View
      style={[
        {
          minWidth: layout.minTouchTarget,
          minHeight: layout.minTouchTarget,
          alignItems: 'center',
          justifyContent: 'center',
        },
        disabled && interactionStyle({ pressed: false }, theme, { radius: radii.pill, disabled }),
      ]}
    >
      <RNSwitch
        {...webProps}
        testID={testID}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        hitSlop={space.md}
        trackColor={{ true: colors.primary, false: colors.borderStrong }}
        thumbColor={colors.surface}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
}
