import { StyleSheet, View } from 'react-native';
import { SERVICE_META, type ServiceId } from '../../status';
import { useTheme } from '../../theme/ThemeProvider';
import { radii, space } from '../../tokens';
import { Icon } from '../Icon';
import { Text } from '../Text';

export { SERVICE_META, type ServiceId };

export interface ServiceBadgeProps {
  service: ServiceId;
  size?: 'sm' | 'md';
  showName?: boolean;
  testID?: string;
}

const ICON_ONLY_SIZE = 32;
const RING_WIDTH = 2;

export function ServiceBadge({ service, size = 'md', showName = true, testID }: ServiceBadgeProps) {
  const { colors } = useTheme();
  const { name, icon } = SERVICE_META[service];
  const small = size === 'sm';

  if (!showName) {
    return (
      <View
        accessible
        accessibilityLabel={name}
        // Without a role, web screen readers ignore the label of a plain element.
        role="img"
        testID={testID}
        style={[
          styles.iconOnly,
          { backgroundColor: colors.surfaceSunken, borderColor: colors.service[service] },
        ]}
      >
        <Icon name={icon} size={16} color="text" />
      </View>
    );
  }

  return (
    <View
      accessible
      accessibilityLabel={name}
      testID={testID}
      style={[
        styles.pill,
        small ? styles.sm : styles.md,
        { backgroundColor: colors.surfaceSunken },
      ]}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        aria-hidden
        style={[
          styles.dot,
          small ? styles.dotSm : styles.dotMd,
          { backgroundColor: colors.service[service] },
        ]}
      />
      <Icon name={icon} size={small ? 16 : 20} color="textMuted" />
      <Text variant={small ? 'caption' : 'subhead'}>{name}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.xs,
    borderRadius: radii.pill,
  },
  sm: { paddingHorizontal: space.sm, paddingVertical: space.xxs },
  md: { paddingHorizontal: space.md, paddingVertical: space.xs },
  dot: { borderRadius: radii.pill },
  dotSm: { width: 8, height: 8 },
  dotMd: { width: 10, height: 10 },
  iconOnly: {
    width: ICON_ONLY_SIZE,
    height: ICON_ONLY_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    borderWidth: RING_WIDTH,
  },
});
