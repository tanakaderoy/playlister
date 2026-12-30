import { radii, space, Text, useTheme } from '@playlister/ui';
import { StyleSheet, View } from 'react-native';

/** Two offset rounded squares, optionally followed by the name. */
export function Mark({ wordmark = false }: { wordmark?: boolean }) {
  const { colors } = useTheme();

  return (
    <View style={styles.root}>
      <View style={styles.mark} aria-hidden>
        <View style={[styles.square, styles.squareBack, { backgroundColor: colors.primarySoft }]} />
        <View style={[styles.square, styles.squareFront, { backgroundColor: colors.primary }]} />
      </View>
      {wordmark ? <Text variant="headline">Playlister</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  mark: { width: space.xl, height: space.xl },
  square: { position: 'absolute', width: space.lg, height: space.lg, borderRadius: radii.sm },
  squareBack: { top: space.none, left: space.none },
  squareFront: { bottom: space.none, right: space.none },
});
