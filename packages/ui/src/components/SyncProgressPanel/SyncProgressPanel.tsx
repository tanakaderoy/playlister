import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { formatCount, formatEta, formatResumeAt, percent } from '../../format';
import {
  createAnnouncer,
  overallFraction,
  type PhaseProgress,
  type PhaseStatus,
  phaseCount,
  phaseRowLabel,
  phaseStatus,
  quotaBody,
  type SyncPhase,
  type SyncRunState,
} from '../../progress';
import { SERVICE_META, type ServiceId } from '../../status';
import { useTheme } from '../../theme/ThemeProvider';
import { useBreakpoint } from '../../theme/useBreakpoint';
import { radii, space } from '../../tokens';
import { Banner } from '../Banner';
import { Button } from '../Button';
import { Card } from '../Card';
import { Icon } from '../Icon';
import { androidRipple, PressOverlay, pressableLayers, rippleClip } from '../internal/pressable';
import { ProgressBar, type ProgressBarProps } from '../ProgressBar';
import { ServiceBadge } from '../ServiceBadge';
import { Text } from '../Text';

export interface SyncProgressPanelProps {
  source: ServiceId;
  target: ServiceId;
  playlistName: string;
  currentPhase: SyncPhase;
  phases: Record<SyncPhase, PhaseProgress>;
  runState: SyncRunState;
  etaSeconds?: number; // omit when unknown; show "Estimating…"
  resumeAt?: Date; // pausedQuota: next quota reset
  quotaUsedToday?: { used: number; limit: number }; // google backend
  counts: { added: number; duplicates: number; needsReview: number; notFound: number };
  errorMessage?: string;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void; // confirm dialog
  onReview: () => void; // needsReview > 0
  onSwitchToCookie?: () => void; // pausedQuota on google backend
  testID?: string;
}

const STATUS_ICON = 20;

export function SyncProgressPanel({
  source,
  target,
  playlistName,
  currentPhase,
  phases,
  runState,
  etaSeconds,
  resumeAt,
  quotaUsedToday,
  counts,
  errorMessage,
  onPause,
  onResume,
  onCancel,
  onReview,
  onSwitchToCookie,
  testID,
}: SyncProgressPanelProps) {
  // The md badges don't fit on one line on a phone.
  const badgeSize = useBreakpoint() === 'sm' ? 'sm' : 'md';
  const overall = overallFraction(phases, currentPhase);
  const heroPercent = percent(overall);
  const quotaPaused = runState === 'pausedQuota';
  const resumeTime = resumeAt?.getTime();
  const waiting = useIsFuture(quotaPaused ? resumeTime : undefined);

  let eta = etaSeconds === undefined ? formatEta() : `${formatEta(etaSeconds)} left`;
  if (quotaPaused && resumeTime !== undefined) {
    const resume = formatResumeAt(resumeTime, Date.now());
    eta = resume.charAt(0).toUpperCase() + resume.slice(1);
  }

  const tone: ProgressBarProps['tone'] =
    runState === 'running' ? 'primary' : runState === 'done' ? 'success' : 'warning';

  useDocumentTitle(runState === 'running' ? `${heroPercent} · Playlister` : undefined);

  const rows: { phase: SyncPhase; label: string }[] = [
    { phase: 'reading', label: 'Read playlist' },
    { phase: 'matching', label: 'Match tracks' },
    { phase: 'writing', label: `Add to ${SERVICE_META[target].name}` },
  ];

  return (
    <Card padding="xl" testID={testID}>
      {quotaPaused ? (
        <View style={styles.banner}>
          <Banner
            tone="warning"
            icon="clock"
            title="Paused until tomorrow"
            body={quotaBody(phases.writing, quotaUsedToday?.used, resumeTime, Date.now())}
            action={
              onSwitchToCookie && { label: 'Switch to cookie method', onPress: onSwitchToCookie }
            }
          />
          <Text variant="footnote" color="textMuted">
            Resumes automatically when you open Playlister
          </Text>
        </View>
      ) : null}
      {runState === 'pausedOffline' ? (
        <View style={styles.banner}>
          <Banner
            tone="warning"
            title="You're offline. We'll retry when you're back. Nothing was lost."
          />
        </View>
      ) : null}
      {runState === 'error' ? (
        <View style={styles.banner}>
          <Banner tone="danger" title={errorMessage ?? 'Something went wrong on our side.'} />
        </View>
      ) : null}

      <View style={styles.route}>
        {/* The wrappers keep ServiceBadge's own `alignSelf` from top-aligning it. */}
        <View>
          <ServiceBadge service={source} size={badgeSize} />
        </View>
        <Icon name="arrow-right" size={20} color="textMuted" />
        <View>
          <ServiceBadge service={target} size={badgeSize} />
        </View>
      </View>
      <Text variant="title2" accessibilityRole="header" style={styles.name}>
        {playlistName}
      </Text>

      <View style={styles.hero}>
        <Text variant="display" numeric>
          {heroPercent}
        </Text>
        <Text variant="callout" color="textMuted" style={styles.eta}>
          {eta}
        </Text>
      </View>
      <LiveText text={`${heroPercent}, ${eta}`} phaseKey={`${currentPhase}:${runState}`} />

      <View style={styles.overall}>
        <ProgressBar
          key={`${source}:${target}:${playlistName}`}
          value={overall}
          tone={tone}
          accessibilityLabel="Overall progress"
        />
      </View>

      <View style={styles.block}>
        {rows.map(({ phase, label }) => (
          <PhaseRow
            key={phase}
            label={label}
            status={phaseStatus(phase, currentPhase, runState)}
            progress={phases[phase]}
            tone={tone}
          />
        ))}
      </View>

      <Counters counts={counts} onReview={onReview} />

      {runState === 'done' ? null : (
        <View style={styles.controls}>
          {runState === 'running' ? (
            <Button variant="secondary" label="Pause" onPress={onPause} />
          ) : (
            <Button label="Resume" onPress={onResume} disabled={waiting} />
          )}
          <Button variant="ghost" label="Cancel" onPress={onCancel} />
        </View>
      )}
    </Card>
  );
}

/** True until `time` passes, then re-renders. */
function useIsFuture(time: number | undefined): boolean {
  const [, setElapsed] = useState(0);
  const future = time !== undefined && time > Date.now();

  useEffect(() => {
    if (time === undefined || time <= Date.now()) return;
    const timer = setTimeout(() => setElapsed(time), time - Date.now());
    return () => clearTimeout(timer);
  }, [time]);

  return future;
}

function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    if (Platform.OS !== 'web' || title === undefined) return;
    const previous = document.title;
    document.title = title;
    return () => {
      // Leave a title that someone else has set since.
      if (document.title === title) document.title = previous;
    };
  }, [title]);
}

/**
 * The only live region for the changing numbers. The visible hero stays outside it, so screen
 * readers hear a throttled copy instead of every tick.
 */
function LiveText({ text, phaseKey }: { text: string; phaseKey: string }) {
  const [announce] = useState(() => createAnnouncer());
  const [announced, setAnnounced] = useState('');

  useEffect(() => {
    const next = announce(text, phaseKey, Date.now());
    if (next !== null) setAnnounced(next);
  }, [announce, text, phaseKey]);

  return (
    <View accessibilityLiveRegion="polite" aria-live="polite" style={styles.srOnly}>
      <Text>{announced}</Text>
    </View>
  );
}

interface PhaseRowProps {
  label: string;
  status: PhaseStatus;
  progress: PhaseProgress;
  tone: ProgressBarProps['tone'];
}

function PhaseRow({ label, status, progress, tone }: PhaseRowProps) {
  const a11yLabel = phaseRowLabel(label, status, progress);
  const current = status === 'active' || status === 'paused';
  const web = Platform.OS === 'web';

  const content = (
    <View aria-hidden={web || undefined}>
      <View style={styles.row}>
        <View style={styles.statusIcon}>
          <StatusIcon status={status} />
        </View>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text variant="subhead" numeric>
          {phaseCount(progress)}
        </Text>
      </View>
      {current ? (
        <View style={styles.rowBar}>
          <ProgressBar
            size="sm"
            tone={tone}
            value={progress.total ? progress.done / progress.total : 0}
            indeterminate={status === 'active' && progress.total === null}
            accessibilityLabel={label}
          />
        </View>
      ) : null}
    </View>
  );

  // Web ignores a label on a plain element, so it gets the label as hidden text instead.
  return web ? (
    <View>
      <Text style={styles.srOnly}>{a11yLabel}</Text>
      {content}
    </View>
  ) : (
    <View accessible accessibilityLabel={a11yLabel}>
      {content}
    </View>
  );
}

function StatusIcon({ status }: { status: PhaseStatus }) {
  const { colors } = useTheme();

  switch (status) {
    case 'done':
      return <Icon name="check-circle" size={20} color="success" />;
    case 'active':
      return <ActivityIndicator size={STATUS_ICON} color={colors.primary} />;
    case 'paused':
      return <Icon name="pause-circle" size={20} color="warning" />;
    case 'upcoming':
      return <Icon name="circle" size={20} color="textMuted" />;
  }
}

function Counters({
  counts,
  onReview,
}: {
  counts: SyncProgressPanelProps['counts'];
  onReview: () => void;
}) {
  const bp = useBreakpoint();
  const review = counts.needsReview > 0;
  const added = <Tile key="added" label="Added" value={counts.added} />;
  const duplicates = <Tile key="duplicates" label="Already there" value={counts.duplicates} />;
  const needsReview = (
    <Tile
      key="needsReview"
      label="Needs review"
      value={counts.needsReview}
      warning={review}
      onPress={review ? onReview : undefined}
    />
  );
  const notFound = <Tile key="notFound" label="Not found" value={counts.notFound} />;
  const tileRows =
    bp === 'sm'
      ? [
          [added, duplicates],
          [needsReview, notFound],
        ]
      : [[added, duplicates, needsReview, notFound]];

  return (
    <View style={[styles.block, styles.tiles]}>
      {tileRows.map((row) => (
        <View key={row[0]?.key} style={styles.tileRow}>
          {row}
        </View>
      ))}
    </View>
  );
}

function Tile({
  label,
  value,
  warning = false,
  onPress,
}: {
  label: string;
  value: number;
  warning?: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const base = [styles.tile, { backgroundColor: theme.colors.surfaceSunken }];
  const content = (
    <>
      <Text variant="title2" numeric color={warning ? 'warning' : 'text'}>
        {formatCount(value)}
      </Text>
      <View style={styles.tileLabel}>
        <Text variant="caption" color="textMuted">
          {label}
        </Text>
        {onPress ? <Icon name="chevron-right" size={16} color="textMuted" /> : null}
      </View>
    </>
  );

  if (!onPress) {
    return (
      <View accessible style={base}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      android_ripple={androidRipple(theme)}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${formatCount(value)}`}
      style={(state) => [
        base,
        pressableLayers(state, theme, { radius: radii.md }).style,
        rippleClip,
      ]}
    >
      {(state) => (
        <>
          <PressOverlay
            color={pressableLayers(state, theme, { radius: radii.md }).overlayColor}
            radius={radii.md}
          />
          {content}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { gap: space.sm, marginBottom: space.lg },
  route: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  name: { marginTop: space.sm },
  hero: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: space.md,
    marginTop: space.xl,
  },
  eta: { flexShrink: 1 },
  overall: { marginTop: space.md },
  block: { marginTop: space.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: space.xxxl },
  statusIcon: { width: STATUS_ICON, height: STATUS_ICON, alignItems: 'center' },
  rowLabel: { flex: 1 },
  rowBar: { marginLeft: STATUS_ICON + space.md },
  tiles: { gap: space.sm },
  tileRow: { flexDirection: 'row', gap: space.sm },
  tile: { flex: 1, padding: space.md, borderRadius: radii.md },
  tileLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  controls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: space.sm,
    marginTop: space.xl,
  },
  // Not `opacity: 0`: Android hides fully transparent views from TalkBack.
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
});
