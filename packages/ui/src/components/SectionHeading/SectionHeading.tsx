import { View } from 'react-native';
import { space } from '../../tokens';
import { Button } from '../Button';
import { Text } from '../Text';

export interface SectionHeadingProps {
  title: string;
  action?: { label: string; onPress: () => void };
}

export function SectionHeading({ title, action }: SectionHeadingProps) {
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}
    >
      <Text
        variant="overline"
        color="textMuted"
        accessibilityRole="header"
        style={{ flex: 1, textTransform: 'uppercase' }}
      >
        {title}
      </Text>
      {action ? <Button variant="ghost" size="sm" {...action} /> : null}
    </View>
  );
}
