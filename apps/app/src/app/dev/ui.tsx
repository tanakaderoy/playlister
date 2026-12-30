import {
  Button,
  Card,
  Icon,
  IconButton,
  interactionStyle,
  ListRow,
  layout,
  MatchStatusChip,
  ProgressBar,
  radii,
  SegmentedControl,
  ServiceBadge,
  Switch,
  SyncProgressPanel,
  type SyncRunState,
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
const noop = () => {};
const RUN_STATES: SyncRunState[] = [
  'running',
  'pausedQuota',
  'pausedUser',
  'pausedOffline',
  'error',
  'done',
];
// Fixed at load so the quota example keeps one resume time.
const RESUME_AT = new Date(Date.now() + 18 * 60 * 60 * 1000);

function Gallery({ onToggle }: { onToggle: () => void }) {
  const theme = useTheme();
  const { colors, name } = theme;
  const [enabled, setEnabled] = useState(true);
  const [segment, setSegment] = useState<'all' | 'review'>('all');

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

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          BUTTON
        </Text>
        <Button label="Button" onPress={noop} />
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          ICON BUTTON
        </Text>
        <IconButton icon="x" accessibilityLabel="Close" onPress={noop} />
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          CARD
        </Text>
        <Card>
          <Text>Card</Text>
        </Card>
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          LIST ROW
        </Text>
        <ListRow title="List row" subtitle="Subtitle" showChevron onPress={noop} />
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          SWITCH
        </Text>
        <Switch value={enabled} onValueChange={setEnabled} accessibilityLabel="Example switch" />
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          SERVICE BADGE
        </Text>
        <ServiceBadge service="spotify" />
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          MATCH STATUS CHIP
        </Text>
        <MatchStatusChip status="matched" />
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          PROGRESS BAR
        </Text>
        <ProgressBar value={0.5} accessibilityLabel="Example progress" />
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          SEGMENTED CONTROL
        </Text>
        <SegmentedControl
          options={[
            { value: 'all', label: 'All' },
            { value: 'review', label: 'Review' },
          ]}
          value={segment}
          onChange={setSegment}
          accessibilityLabel="Example filter"
        />
      </View>

      <View style={styles.section}>
        <Text variant="overline" color="textMuted">
          SYNC PROGRESS PANEL
        </Text>
        {RUN_STATES.map((runState) => (
          <SyncProgressPanel
            key={runState}
            source="spotify"
            target="youtubeMusic"
            playlistName="Late Night Jazz"
            currentPhase="writing"
            phases={{
              reading: { done: 812, total: 812 },
              matching: { done: 812, total: 812 },
              writing: { done: runState === 'done' ? 798 : 190, total: 798 },
            }}
            runState={runState}
            etaSeconds={runState === 'running' ? 180 : undefined}
            resumeAt={runState === 'pausedQuota' ? RESUME_AT : undefined}
            quotaUsedToday={{ used: 190, limit: 190 }}
            counts={{ added: 190, duplicates: 6, needsReview: 9, notFound: 5 }}
            errorMessage="Your Spotify sign-in expired. Reconnect to continue. Progress is saved."
            onPause={noop}
            onResume={noop}
            onCancel={noop}
            onReview={noop}
            onSwitchToCookie={noop}
          />
        ))}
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
