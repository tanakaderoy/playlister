import {
  Icon,
  interactionStyle,
  layout,
  radii,
  space,
  Text,
  ThemeProvider,
  type TypographyVariant,
  typography,
  useTheme,
} from '@playlister/ui';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

const VARIANTS = Object.keys(typography) as TypographyVariant[];

function Gallery({ onToggle }: { onToggle: () => void }) {
  const theme = useTheme();
  const { colors, name } = theme;

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.content}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        style={(press) => [
          styles.toggle,
          { borderColor: colors.borderStrong },
          interactionStyle(press, theme, { radius: radii.md }),
        ]}
      >
        <Text variant="subhead">{`Theme: ${name} (switch)`}</Text>
      </Pressable>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          TEXT
        </Text>
        {VARIANTS.map((variant) => (
          <Text key={variant} variant={variant}>
            {variant}
          </Text>
        ))}
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          ICON
        </Text>
        <Icon name="home" size={24} />
      </View>
    </ScrollView>
  );
}

/** Development-only component harness. Later UI changes add their components here. */
export default function UiHarnessScreen() {
  const system = useTheme().name;
  const [mode, setMode] = useState(system);

  if (!__DEV__) return <Redirect href="/" />;

  return (
    <ThemeProvider mode={mode}>
      <Gallery onToggle={() => setMode(mode === 'light' ? 'dark' : 'light')} />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.xl },
  section: { gap: space.sm },
  toggle: {
    alignSelf: 'flex-start',
    minHeight: layout.minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderWidth: layout.borderWidth,
  },
});
