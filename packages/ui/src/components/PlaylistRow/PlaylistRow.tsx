import { Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { playlistLabel, playlistMeta } from '../../rows';
import type { ServiceId } from '../../status';
import { useTheme } from '../../theme/ThemeProvider';
import { radii, space } from '../../tokens';
import { Icon } from '../Icon';
import { Artwork } from '../internal/artwork';
import { androidRipple, PressOverlay, pressableLayers, rippleClip } from '../internal/pressable';
import { Text } from '../Text';

export interface PlaylistRowProps {
  name: string;
  trackCount?: number; // omitted when the service doesn't say
  service: ServiceId;
  artworkUrl?: string;
  owner?: string; // "by tanaka"
  selected?: boolean; // picker selection
  badge?: { label: string; tone: 'primary' | 'success' | 'warning' };
  onPress?: () => void;
  role?: 'radio' | 'button'; // default 'button'; pickers pass 'radio'
  testID?: string;
}

const MIN_HEIGHT = 72;
const SELECTED_BORDER = 2;

const BADGE_TONES = {
  primary: { fill: 'primarySoft', color: 'onPrimarySoft' },
  success: { fill: 'successSoft', color: 'success' },
  warning: { fill: 'warningSoft', color: 'warning' },
} as const;

type KeyEvent = { key: string; preventDefault: () => void };

export function PlaylistRow({
  name,
  trackCount,
  service,
  artworkUrl,
  owner,
  selected = false,
  badge,
  onPress,
  role = 'button',
  testID,
}: PlaylistRowProps) {
  const theme = useTheme();
  const { colors } = theme;
  const meta = playlistMeta(trackCount, owner);
  const label = playlistLabel(name, trackCount, service, badge?.label, owner);
  const radio = role === 'radio';
  const radius = selected ? radii.lg : radii.none;

  const base: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_HEIGHT,
    // The border is always there, so selecting a row does not move its content.
    paddingHorizontal: space.lg - SELECTED_BORDER,
    paddingVertical: space.md - SELECTED_BORDER,
    borderWidth: SELECTED_BORDER,
    borderColor: selected ? colors.primary : 'transparent',
    backgroundColor: selected ? colors.primarySoft : 'transparent',
    borderRadius: radius,
  };

  const content = (
    <>
      <Artwork size="md" url={artworkUrl} service={service} />
      <View style={styles.body}>
        <View style={styles.nameLine}>
          <Text variant="bodyStrong" numberOfLines={1} style={styles.name}>
            {name}
          </Text>
          {badge ? (
            <View style={[styles.badge, { backgroundColor: colors[BADGE_TONES[badge.tone].fill] }]}>
              <Text variant="caption" color={BADGE_TONES[badge.tone].color} numberOfLines={1}>
                {badge.label}
              </Text>
            </View>
          ) : null}
        </View>
        {meta ? (
          <Text variant="footnote" color="textMuted" numeric numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {selected ? (
        <Icon name="check-circle" size={24} color="primary" />
      ) : onPress ? (
        <Icon name="chevron-right" size={20} color="textMuted" />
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
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={radio ? { selected } : undefined}
      // react-native-web ignores `accessibilityState`, and a radio is announced as checked.
      aria-checked={radio ? selected : undefined}
      {...(Platform.OS === 'web' &&
        radio && {
          // It also only maps Space to a press for some roles, not radios.
          onKeyDown: (event: object) => {
            // react-native-web passes the DOM event, which React Native's types don't describe.
            const { key, preventDefault } = event as KeyEvent;
            if (key !== ' ') return;
            preventDefault.call(event);
            onPress();
          },
        })}
      style={(state) => [base, pressableLayers(state, theme, { radius }).style, rippleClip]}
    >
      {(state) => (
        <>
          <PressOverlay
            color={pressableLayers(state, theme, { radius }).overlayColor}
            radius={radius}
          />
          {content}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flexShrink: 1 },
  badge: {
    paddingHorizontal: space.sm,
    paddingVertical: space.xxs,
    borderRadius: radii.pill,
  },
});
