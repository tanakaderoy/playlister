import type { HistoryEntry, PlaylistLink, SyncJob } from '@playlister/core';
import {
  formatCount,
  formatRelativeDays,
  formatResumeAt,
  Icon,
  IconButton,
  interactionStyle,
  layout,
  radii,
  SERVICE_META,
  ServiceBadge,
  space,
  Text,
  useTheme,
} from '@playlister/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { toServiceId } from '../../lib/services';

export interface LinkRowProps {
  link: PlaylistLink;
  /** The newest job of this link that is still stored. */
  job?: SyncJob;
  /** The newest finished run of this link. */
  lastRun?: HistoryEntry;
  selected: boolean;
  divider: boolean;
  syncDisabled: boolean;
  onPress: () => void;
  onSyncAgain: () => void;
}

/** The status line, and whether it is about a transfer that has stopped part of the way. */
function status({ link, job, lastRun }: Pick<LinkRowProps, 'link' | 'job' | 'lastRun'>) {
  if (job && (job.phase === 'paused' || job.phase === 'waiting_quota')) {
    const resume =
      job.resumeAt === undefined ? '' : ` · ${formatResumeAt(job.resumeAt, Date.now())}`;
    return { text: `Paused${resume}`, paused: true };
  }
  // A link whose first transfer has not finished has never been synced.
  if (link.lastSyncedAt === undefined) return { text: 'Not synced yet', paused: false };
  const added = lastRun ? ` · +${formatCount(lastRun.stats.added)}` : '';
  return {
    text: `Last synced ${formatRelativeDays(link.lastSyncedAt, Date.now())}${added}`,
    paused: false,
  };
}

export function LinkRow(props: LinkRowProps) {
  const { link, selected, divider, syncDisabled, onPress, onSyncAgain } = props;
  const theme = useTheme();
  const { colors } = theme;
  const source = toServiceId(link.source.provider);
  const target = toServiceId(link.target.provider);
  const { text, paused } = status(props);
  const label = `${link.name}, ${SERVICE_META[source].name} to ${SERVICE_META[target].name}, ${text}`;

  return (
    <View
      style={[
        styles.row,
        selected && { backgroundColor: colors.primarySoft },
        divider && { borderBottomWidth: layout.borderWidth, borderBottomColor: colors.border },
      ]}
    >
      {/* Beside the button rather than around it: buttons cannot be nested. */}
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-current={selected || undefined}
        style={(state) => [styles.main, interactionStyle(state, theme, { radius: radii.md })]}
      >
        <View style={[styles.artwork, { backgroundColor: colors.surfaceSunken }]}>
          <Icon name="music" size={24} color="textMuted" />
        </View>
        <View style={styles.body}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {link.name}
          </Text>
          <View style={styles.route}>
            {/* The wrappers keep ServiceBadge's own `alignSelf` from top-aligning it. */}
            <View>
              <ServiceBadge service={source} size="sm" />
            </View>
            {/* The arrow moves to the next line together with the target. */}
            <View style={styles.to}>
              <Icon name="arrow-right" size={16} color="textMuted" />
              <ServiceBadge service={target} size="sm" />
            </View>
          </View>
          <View style={styles.status}>
            {paused ? <Icon name="clock" size={16} color="warning" /> : null}
            <Text
              variant="footnote"
              color={paused ? 'warning' : 'textMuted'}
              numeric
              style={styles.statusText}
            >
              {text}
            </Text>
          </View>
        </View>
      </Pressable>
      <IconButton
        icon="refresh-cw"
        accessibilityLabel="Sync again"
        disabled={syncDisabled}
        onPress={onSyncAgain}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: space.sm },
  main: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
  },
  artwork: {
    width: layout.artwork.md,
    height: layout.artwork.md,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, minWidth: 0, gap: space.xs },
  route: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  to: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  statusText: { flexShrink: 1 },
});
