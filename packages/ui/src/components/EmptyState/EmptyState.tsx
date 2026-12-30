import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { radii, space } from '../../tokens';
import { Button, type ButtonVariant } from '../Button';
import { type FeatherName, Icon } from '../Icon';
import { Text } from '../Text';

export interface EmptyStateProps {
  icon: FeatherName; // 40
  title: string; // title2
  body?: string; // callout textMuted, max 2 lines, max width 320
  action?: { label: string; onPress: () => void; variant?: ButtonVariant };
  testID?: string;
}

const ICON_CIRCLE = 80;
const BODY_MAX_WIDTH = 320;

export function EmptyState({ icon, title, body, action, testID }: EmptyStateProps) {
  const { colors } = useTheme();

  return (
    <View
      testID={testID}
      style={{ alignSelf: 'stretch', alignItems: 'center', padding: space.xxl }}
    >
      <View
        style={{
          width: ICON_CIRCLE,
          height: ICON_CIRCLE,
          borderRadius: radii.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.surfaceSunken,
        }}
      >
        <Icon name={icon} size={40} color="textMuted" />
      </View>
      <Text
        variant="title2"
        accessibilityRole="header"
        align="center"
        style={{ marginTop: space.lg }}
      >
        {title}
      </Text>
      {body ? (
        <Text
          variant="callout"
          color="textMuted"
          align="center"
          numberOfLines={2}
          style={{ marginTop: space.sm, maxWidth: BODY_MAX_WIDTH }}
        >
          {body}
        </Text>
      ) : null}
      {action ? (
        <View style={{ marginTop: space.xl }}>
          <Button
            label={action.label}
            onPress={action.onPress}
            variant={action.variant ?? 'primary'}
          />
        </View>
      ) : null}
    </View>
  );
}
