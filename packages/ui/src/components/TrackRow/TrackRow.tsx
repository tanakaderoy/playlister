import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { trackLabel, trackSubtitle } from '../../rows';
import type { MatchStatus } from '../../status';
import { useTheme } from '../../theme/ThemeProvider';
import { radii, space } from '../../tokens';
import { Artwork } from '../internal/artwork';
import { androidRipple, PressOverlay, pressableLayers } from '../internal/pressable';
import { MatchStatusChip } from '../MatchStatusChip';
import { Text } from '../Text';

export interface TrackRowProps {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  artworkUrl?: string;
  status?: MatchStatus;
  confidence?: number;
  showConfidence?: boolean; // default false (true in review)
  index?: number; // shows "12" in a 28-wide numeric column
  onPress?: () => void;
  testID?: string;
}

/** For `getItemLayout`. */
export const TRACK_ROW_HEIGHT = 64;
const INDEX_WIDTH = 28;

export function TrackRow({
  title,
  artist,
  durationMs,
  artworkUrl,
  status,
  confidence,
  showConfidence = false,
  index,
  onPress,
  testID,
}: TrackRowProps) {
  const theme = useTheme();
  const shownConfidence = showConfidence ? confidence : undefined;
  const label = trackLabel(title, artist, status, shownConfidence);

  const base: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: TRACK_ROW_HEIGHT,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  };

  const content = (
    <>
      {index !== undefined ? (
        <Text
          variant="footnote"
          color="textMuted"
          numeric
          align="right"
          numberOfLines={1}
          style={styles.index}
        >
          {index}
        </Text>
      ) : null}
      <Artwork size="sm" url={artworkUrl} />
      <View style={styles.body}>
        <Text numberOfLines={1}>{title}</Text>
        <Text variant="footnote" color="textMuted" numberOfLines={1}>
          {trackSubtitle(artist, durationMs)}
        </Text>
      </View>
      {status ? (
        // The chip aligns itself to the start of its parent, so give it its own.
        <View>
          <MatchStatusChip status={status} confidence={shownConfidence} />
        </View>
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View testID={testID} accessible role="group" aria-label={label} style={base}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      android_ripple={androidRipple(theme)}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={(state) => [base, pressableLayers(state, theme, { radius: radii.none }).style]}
    >
      {(state) => (
        <>
          <PressOverlay
            color={pressableLayers(state, theme, { radius: radii.none }).overlayColor}
            radius={radii.none}
          />
          {content}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  index: { width: INDEX_WIDTH },
  body: { flex: 1, minWidth: 0 },
});
