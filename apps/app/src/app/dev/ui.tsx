import { getJobProgress, type Playlist, ProviderError, type SyncJob } from '@playlister/core';
import {
  Button,
  Card,
  Icon,
  IconButton,
  interactionStyle,
  ListRow,
  layout,
  MatchReviewRow,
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
import { disconnectSpotify, useSpotifySignIn } from '../../auth/spotify';
import { useConnections } from '../../state/connections';
import { useJobs } from '../../state/jobs';
import { useSettings } from '../../state/settings';
import { dataStore, secureStore } from '../../storage';
import { createAndStartJob } from '../../sync/createAndStartJob';
import { getSpotify } from '../../sync/providers';
import { runner } from '../../sync/runner';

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

const REVIEW_PROPS = {
  source: {
    title: 'Blue in Green',
    artist: 'Miles Davis',
    album: 'Kind of Blue',
    durationMs: 337_000,
    service: 'spotify',
  },
  target: 'youtubeMusic',
  onAccept: noop,
  onPickAlternative: noop,
  onSkip: noop,
  onUndo: noop,
} as const;

const REVIEW_CANDIDATE = {
  id: 'live',
  title: 'Blue in Green (Live)',
  artist: 'Miles Davis Sextet',
  durationMs: 432_000,
  confidence: 0.64,
};

const TEST_KEY = 'dev:test';
const STORES = { secureStore, dataStore };

/** Manual check of the storage adapters and the persisted theme setting. */
function StorageSection({ onThemeSaved }: { onThemeSaved: () => void }) {
  const theme = useSettings((state) => state.settings.theme);
  const update = useSettings((state) => state.update);
  const [result, setResult] = useState('');

  const run = (label: string, action: () => Promise<string>) => () => {
    action().then(
      (outcome) => setResult(`${label}: ${outcome}`),
      (error: unknown) => setResult(`${label} failed: ${String(error)}`),
    );
  };

  return (
    <View style={styles.section}>
      <Text variant="overline" color="textMuted">
        STORAGE
      </Text>
      {Object.entries(STORES).map(([name, store]) => (
        <View key={name} style={styles.section}>
          <Button
            label={`Write ${name}`}
            onPress={run(`Write ${name}`, async () => {
              const value = new Date().toISOString();
              await store.set(TEST_KEY, value);
              return value;
            })}
          />
          <Button
            label={`Read ${name}`}
            onPress={run(`Read ${name}`, async () => (await store.get(TEST_KEY)) ?? '(empty)')}
          />
          <Button
            label={`Clear ${name}`}
            onPress={run(`Clear ${name}`, async () => {
              await store.remove(TEST_KEY);
              return 'done';
            })}
          />
        </View>
      ))}
      <Text>{result}</Text>
      <SegmentedControl
        options={[
          { value: 'system', label: 'System' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
        value={theme}
        onChange={(value) => {
          onThemeSaved();
          update({ theme: value });
        }}
        accessibilityLabel="Saved theme"
      />
    </View>
  );
}

/** Manual check of the Spotify sign-in and the provider wiring. */
function SpotifySection() {
  const connection = useConnections((state) => state.spotify);
  const { signIn, ready } = useSpotifySignIn();
  const [result, setResult] = useState('');

  const detail =
    connection.status === 'connected'
      ? ` as ${connection.accountLabel}`
      : connection.status === 'error'
        ? `: ${connection.message}`
        : '';

  const listPlaylists = async () => {
    setResult('Loading…');
    try {
      const { items } = await getSpotify().listPlaylists(null);
      const names = items.slice(0, 5).map((playlist) => playlist.name);
      setResult(names.join('\n') || '(no playlists)');
    } catch (error) {
      const { spotify, set } = useConnections.getState();
      const rejected = error instanceof ProviderError && error.code === 'auth_invalid';
      if (rejected && spotify.status === 'connected') {
        set('spotify', { status: 'expired', accountLabel: spotify.accountLabel });
      }
      setResult(error instanceof ProviderError ? `${error.code}: ${error.message}` : 'Failed');
    }
  };

  return (
    <View style={styles.section}>
      <Text variant="overline" color="textMuted">
        SPOTIFY
      </Text>
      <Text>{`Status: ${connection.status}${detail}`}</Text>
      <Button
        label="Connect"
        disabled={!ready || connection.status === 'connecting'}
        onPress={() => {
          setResult('');
          signIn();
        }}
      />
      <Button
        label="Disconnect"
        onPress={() => {
          setResult('');
          disconnectSpotify().catch(() => setResult('Could not disconnect'));
        }}
      />
      <Button label="List 5 playlists" onPress={listPlaylists} />
      <Text>{result}</Text>
    </View>
  );
}

function JobRow({ job }: { job: SyncJob }) {
  const running = useJobs((state) => state.running[job.id] ?? false);
  const [result, setResult] = useState('');
  const { currentPhase, phases } = getJobProgress(job);
  const { done, total } = phases[currentPhase];

  const run = (action: Promise<void>) => {
    setResult('');
    action.catch((error: unknown) => setResult(String(error)));
  };

  return (
    <Card>
      <Text>{`${job.source.name} → ${job.target.name}`}</Text>
      <Text>{`${job.phase}${running ? ' (running)' : ''} · ${currentPhase} ${done}/${total ?? '?'}`}</Text>
      <Text>{`added ${job.stats.added}, removed ${job.stats.removed}`}</Text>
      {job.error ? <Text>{`${job.error.code}: ${job.error.message}`}</Text> : null}
      <Button label="Pause" onPress={() => runner.pause(job.id)} />
      <Button label="Resume" onPress={() => run(runner.resume(job.id))} />
      <Button label="Cancel job" onPress={() => run(runner.cancel(job.id))} />
      <Text>{result}</Text>
    </Card>
  );
}

/** Manual check of the job runner: copies a Spotify playlist into a new one. */
function JobsSection() {
  const jobs = useJobs((state) => state.jobs);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [result, setResult] = useState('');
  const report = (error: unknown) => setResult(String(error));

  const load = () => {
    setResult('');
    getSpotify()
      .listPlaylists(null)
      .then((page) => setPlaylists(page.items), report);
  };

  const copy = ({ id, name }: Playlist) => {
    setResult('');
    createAndStartJob({
      source: { provider: 'spotify', playlistId: id, name },
      target: { provider: 'spotify', name: `${name} (copy)`, create: true, resolvedBy: 'user' },
      options: { reviewBeforeApply: false, aggressiveDedupe: false, removeDuplicates: false },
    }).catch(report);
  };

  return (
    <View style={styles.section}>
      <Text variant="overline" color="textMuted">
        JOBS
      </Text>
      <Button label="Choose a playlist to copy" onPress={load} />
      {playlists.map((playlist) => (
        <Button key={playlist.id} label={`Copy ${playlist.name}`} onPress={() => copy(playlist)} />
      ))}
      <Text>{result}</Text>
      {Object.values(jobs)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((job) => (
          <JobRow key={job.id} job={job} />
        ))}
    </View>
  );
}

function Gallery({ onToggle, onThemeSaved }: { onToggle: () => void; onThemeSaved: () => void }) {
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
          MATCH REVIEW ROW
        </Text>
        <MatchReviewRow {...REVIEW_PROPS} candidate={REVIEW_CANDIDATE} index={1} total={4} />
        <MatchReviewRow {...REVIEW_PROPS} index={2} total={4} />
        <MatchReviewRow
          {...REVIEW_PROPS}
          candidate={REVIEW_CANDIDATE}
          decision="accepted"
          index={3}
          total={4}
        />
        <MatchReviewRow {...REVIEW_PROPS} decision="skipped" index={4} total={4} />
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

      <StorageSection onThemeSaved={onThemeSaved} />

      <SpotifySection />

      <JobsSection />
    </ScrollView>
  );
}

/** Development-only component harness. Later UI changes add their components here. */
export default function UiHarnessScreen() {
  const system = useTheme().name;
  // Null follows the app theme; the toggle overrides it for this screen only.
  const [override, setOverride] = useState<'light' | 'dark' | null>(null);
  const mode = override ?? system;

  if (!__DEV__) return <Redirect href="/" />;

  return (
    <ThemeProvider mode={mode}>
      <Gallery
        onToggle={() => setOverride(mode === 'light' ? 'dark' : 'light')}
        onThemeSaved={() => setOverride(null)}
      />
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
