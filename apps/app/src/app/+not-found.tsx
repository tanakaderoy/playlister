import { layout, space, Text, useTheme } from '@playlister/ui';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

export default function NotFoundScreen() {
  const { colors } = useTheme();

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Text variant="title2" align="center" accessibilityRole="header">
        Page not found
      </Text>
      <Link href="/" replace asChild>
        <Pressable accessibilityRole="link" style={styles.link}>
          <Text variant="bodyStrong" color="primary">
            Go home
          </Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
    padding: space.lg,
  },
  link: { minHeight: layout.minTouchTarget, justifyContent: 'center', paddingHorizontal: space.lg },
});
