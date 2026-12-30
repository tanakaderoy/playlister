import { Button, Card, space, Text } from '@playlister/ui';
import { StyleSheet, View } from 'react-native';

interface ReviewPromptCardProps {
  count: number;
  /** False while matching is still running: there is nothing to do yet. */
  ready: boolean;
  onReview: () => void;
  onFinish: () => void;
}

/** D3/C3: the engine waits for the review before it writes anything. */
export function ReviewPromptCard({ count, ready, onReview, onFinish }: ReviewPromptCardProps) {
  const tracks = count === 1 ? '1 track' : `${count} tracks`;

  return (
    <Card tone="warningSoft">
      <View style={styles.content}>
        <Text variant="title2" accessibilityRole="header">
          {count === 1 ? '1 track needs a look' : `${tracks} need a look`}
        </Text>
        <Text variant="callout">
          {ready
            ? 'Review them, or finish without them. Nothing has been added yet.'
            : 'Matching is still running. You can review when it finishes.'}
        </Text>
        {ready ? (
          <View style={styles.actions}>
            <Button label={`Review ${tracks}`} onPress={onReview} />
            <Button variant="ghost" label="Finish without them" onPress={onFinish} />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
});
