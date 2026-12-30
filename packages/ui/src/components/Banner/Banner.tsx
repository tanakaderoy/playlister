import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { radii, space } from '../../tokens';
import { Button } from '../Button';
import { type FeatherName, Icon } from '../Icon';
import { IconButton } from '../IconButton';
import { Text } from '../Text';

export interface BannerProps {
  tone: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  body?: string;
  icon?: FeatherName; // default per tone
  action?: { label: string; onPress: () => void };
  onDismiss?: () => void; // shows IconButton 'x'
  testID?: string;
}

const TONES = {
  info: { fill: 'primarySoft', strong: 'onPrimarySoft', icon: 'info' },
  success: { fill: 'successSoft', strong: 'success', icon: 'check-circle' },
  warning: { fill: 'warningSoft', strong: 'warning', icon: 'alert-circle' },
  danger: { fill: 'dangerSoft', strong: 'danger', icon: 'alert-triangle' },
} as const;

export function Banner({ tone, title, body, icon, action, onDismiss, testID }: BannerProps) {
  const { colors } = useTheme();
  const { fill, strong, icon: defaultIcon } = TONES[tone];
  const urgent = tone === 'danger';

  return (
    <View
      testID={testID}
      role={urgent ? 'alert' : 'status'}
      accessibilityLiveRegion={urgent ? 'assertive' : 'polite'}
      style={{
        alignSelf: 'stretch',
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space.md,
        padding: space.lg,
        borderRadius: radii.lg,
        backgroundColor: colors[fill],
      }}
    >
      <Icon name={icon ?? defaultIcon} size={20} color={strong} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong" color={strong}>
          {title}
        </Text>
        {body ? (
          <Text variant="footnote" style={{ marginTop: space.xxs }}>
            {body}
          </Text>
        ) : null}
        {action ? (
          <View style={{ alignItems: 'flex-start', marginTop: space.sm }}>
            {/* The wrapper keeps Button's own `alignSelf: center` from centering it. */}
            <View>
              <Button variant="ghost" size="sm" label={action.label} onPress={action.onPress} />
            </View>
          </View>
        ) : null}
      </View>
      {onDismiss ? (
        // The wrapper keeps IconButton's own `alignSelf: center` from centering it vertically.
        <View>
          <IconButton icon="x" accessibilityLabel="Dismiss" onPress={onDismiss} />
        </View>
      ) : null}
    </View>
  );
}
