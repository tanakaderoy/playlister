import { space, Text, useTheme } from '@playlister/ui';
import { StyleSheet, View } from 'react-native';

export function Placeholder({ title }: { title: string }) {
  const { colors } = useTheme();

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Text variant="title2" align="center" accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg },
});
