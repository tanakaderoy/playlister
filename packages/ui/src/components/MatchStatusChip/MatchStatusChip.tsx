import { StyleSheet, View } from 'react-native';
import { chipLabel, type MatchStatus } from '../../status';
import { useTheme } from '../../theme/ThemeProvider';
import { radii, space } from '../../tokens';
import { type FeatherName, Icon } from '../Icon';
import { Text } from '../Text';

export type { MatchStatus };

export interface MatchStatusChipProps {
  status: MatchStatus;
  confidence?: number /* 0–1 */;
  label?: string; // replaces the status's own text
  testID?: string;
}

interface Appearance {
  icon: FeatherName;
  fill: 'successSoft' | 'warningSoft' | 'dangerSoft' | 'surfaceSunken';
  color: 'success' | 'warning' | 'danger' | 'textMuted';
}

const APPEARANCE: Record<MatchStatus, Appearance> = {
  matched: { icon: 'check-circle', fill: 'successSoft', color: 'success' },
  added: { icon: 'check', fill: 'successSoft', color: 'success' },
  low: { icon: 'alert-circle', fill: 'warningSoft', color: 'warning' },
  notFound: { icon: 'x-circle', fill: 'dangerSoft', color: 'danger' },
  skipped: { icon: 'minus-circle', fill: 'surfaceSunken', color: 'textMuted' },
  duplicate: { icon: 'copy', fill: 'surfaceSunken', color: 'textMuted' },
  pending: { icon: 'clock', fill: 'surfaceSunken', color: 'textMuted' },
};

export function MatchStatusChip({ status, confidence, label: text, testID }: MatchStatusChipProps) {
  const { colors } = useTheme();
  const { icon, fill, color } = APPEARANCE[status];
  const label = text ?? chipLabel(status, confidence);

  return (
    <View
      accessible
      accessibilityLabel={label}
      testID={testID}
      style={[styles.chip, { backgroundColor: colors[fill] }]}
    >
      <Icon name={icon} size={16} color={color} />
      <Text variant="caption" color={color} numeric numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    height: space.xl,
    paddingHorizontal: space.sm,
    gap: space.xs,
    borderRadius: radii.pill,
  },
});
