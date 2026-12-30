import {
  type NotFoundRow,
  notFoundRows,
  type SyncJob,
  slugify,
  summarizeJob,
  toNotFoundCsv,
  toNotFoundText,
} from '@playlister/core';
import {
  Button,
  Card,
  EmptyState,
  formatCount,
  formatElapsed,
  Icon,
  ListRow,
  radii,
  Screen,
  SectionHeading,
  Sheet,
  SkeletonRow,
  space,
  Text,
  TrackRow,
  useBreakpoint,
  useTheme,
  useToast,
} from '@playlister/ui';
import { Redirect, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Share, StyleSheet, View } from 'react-native';
import { showError } from '../../../components/errors/showError';
import { serviceName } from '../../../components/job/phaseLabels';
import { copyText, downloadCsv } from '../../../lib/exportFile';
import { playlistUrl } from '../../../lib/services';
import { useJob } from '../../../sync/useJob';

const PREVIEW_COUNT = 5;
const HERO_CIRCLE = 80;
const HERO_ICON = 40;

const count = (n: number, noun: string) => `${formatCount(n)} ${noun}${n === 1 ? '' : 's'}`;

export default function ResultSummaryScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  // Keyed, so that nothing about one job carries over to another.
  return <Result key={jobId} jobId={jobId} />;
}

function Result({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { job } = useJob(jobId);

  // The progress screen knows what to show for every other state.
  if (job && job.phase !== 'completed') return <Redirect href={`/job/${jobId}`} />;

  // Not `back()`: this screen replaced the progress screen, and may have been opened directly.
  const onBack = () => router.dismissTo('/');

  return (
    <>
      {/* `Screen` draws its own header. */}
      <Stack.Screen options={{ headerShown: false }} />
      {job ? (
        <Summary job={job} onBack={onBack} />
      ) : (
        <Screen title="Done" header={{ title: 'Done', back: true, onBack }}>
          {job === undefined ? (
            <SkeletonRow variant="card" />
          ) : (
            <EmptyState
              icon="alert-circle"
              title="This transfer isn't on this device"
              action={{ label: 'Go home', onPress: () => router.dismissTo('/') }}
            />
          )}
        </Screen>
      )}
    </>
  );
}

function Summary({ job, onBack }: { job: SyncJob; onBack: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';
  const [exporting, setExporting] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const summary = summarizeJob(job);
  const rows = notFoundRows(job);
  const target = serviceName(job.target.provider);
  const { playlistId, name } = job.target;
  const copied = summary.added + summary.alreadyPresent + summary.sameSong;
  const perfect = summary.notFound === 0 && summary.notAdded === 0 && copied > 0;

  const failed = (message: string) => (error: unknown) => showError(error, toast, { message });

  /** Closes the menu first. Called from a press, which browsers require for these APIs. */
  const choose = (action: () => Promise<unknown>, message: string) => () => {
    setExporting(false);
    // `async`, so that an API that is missing rejects instead of throwing here.
    (async () => action())().catch(failed(message));
  };

  async function copy() {
    if (!(await copyText(toNotFoundText(rows)))) throw new Error('Not copied');
    toast.show({ message: `Copied ${count(rows.length, 'track')}`, tone: 'success' });
  }

  const fileName = `playlister-not-found-${slugify(name)}.csv`;

  const notes = [
    summary.duplicatesRemoved > 0
      ? `Removed ${count(summary.duplicatesRemoved, 'duplicate')} from the playlist.`
      : null,
    summary.skipped > 0 ? `Not found includes ${formatCount(summary.skipped)} you skipped.` : null,
    summary.sameSong > 0
      ? `${count(summary.sameSong, 'track')} matched a song that was already being added.`
      : null,
    summary.notAdded > 0
      ? `${count(summary.notAdded, 'track')} didn't show up in the playlist. Copy it again to retry.`
      : null,
  ].filter((note) => note !== null);

  const stats = (
    <View style={styles.stack}>
      <View style={styles.tiles}>
        <StatTile value={summary.added} label="Added" />
        <StatTile value={summary.alreadyPresent} label="Already there" />
        <StatTile value={summary.notFound} label="Not found" />
      </View>
      {notes.map((note) => (
        <Text key={note} variant="footnote" color="textMuted" align="center">
          {note}
        </Text>
      ))}
    </View>
  );

  const list =
    rows.length > 0 ? (
      <View>
        <SectionHeading
          title={`Not found (${formatCount(rows.length)})`}
          action={{ label: 'Export ⤓', onPress: () => setExporting(true) }}
        />
        <Card padding="none">
          {(expanded ? rows : rows.slice(0, PREVIEW_COUNT)).map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id and never reorder
            <NotFoundTrack key={index} row={row} source={serviceName(job.source.provider)} />
          ))}
          {!expanded && rows.length > PREVIEW_COUNT ? (
            <Button
              variant="ghost"
              label={`Show all ${formatCount(rows.length)} ›`}
              fullWidth
              onPress={() => setExpanded(true)}
            />
          ) : null}
        </Card>
      </View>
    ) : null;

  const open = playlistId ? (
    <Button
      label={`Open in ${target}`}
      iconRight="external-link"
      fullWidth={!wide}
      onPress={choose(
        () =>
          Linking.openURL(
            playlistUrl(
              // Apple Music is read-only, so it is never a target.
              job.target.provider === 'youtube-music' ? 'youtube-music' : 'spotify',
              playlistId,
            ),
          ),
        `Couldn't open ${target}.`,
      )}
    />
  ) : null;
  const again = (
    <Button
      variant="ghost"
      label="Copy another playlist"
      fullWidth={!wide}
      onPress={() => router.replace('/transfer')}
    />
  );

  return (
    <>
      <Screen
        title="Done"
        header={{ title: 'Done', back: true, onBack }}
        // Stacked on small screens: two buttons side by side would cut their labels off.
        bottomBar={
          wide ? (
            <>
              {again}
              {open}
            </>
          ) : (
            <View style={styles.actions}>
              {open}
              {again}
            </View>
          )
        }
      >
        <View style={[styles.page, !wide && styles.clearActions]}>
          <View style={styles.hero}>
            <View style={[styles.circle, { backgroundColor: colors.successSoft }]}>
              <Icon name="check" size={HERO_ICON} color="success" />
            </View>
            <Text variant="title1" align="center" accessibilityRole="header">
              {job.target.resolvedBy === 'created'
                ? `${name} is on ${target}`
                : `${name} is up to date`}
            </Text>
            <Text variant="footnote" color="textMuted" align="center">
              {perfect
                ? copied === 1
                  ? '1 track copied. Nice!'
                  : `All ${formatCount(copied)} tracks copied. Nice!`
                : `Took ${formatElapsed(Math.max(0, job.updatedAt - job.createdAt))}`}
            </Text>
          </View>
          {wide && list ? (
            <View style={styles.columns}>
              <View style={styles.column}>{stats}</View>
              <View style={styles.column}>{list}</View>
            </View>
          ) : (
            <>
              {stats}
              {list}
            </>
          )}
        </View>
      </Screen>
      <Sheet visible={exporting} onClose={() => setExporting(false)} title="Export">
        <ListRow title="Copy as text" onPress={choose(copy, "Couldn't copy the list.")} />
        <ListRow
          title="Download .csv"
          onPress={choose(
            () => downloadCsv(fileName, toNotFoundCsv(rows)),
            "Couldn't export the file.",
          )}
        />
        {Platform.OS !== 'web' ? (
          <ListRow
            title="Share"
            onPress={choose(
              () => Share.share({ title: fileName, message: toNotFoundText(rows) }),
              "Couldn't share the list.",
            )}
          />
        ) : null}
      </Sheet>
    </>
  );
}

function StatTile({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.tile}>
      <Card padding="sm">
        <View accessible role="group" aria-label={`${label}: ${value}`}>
          <Text variant="title1" numeric align="center">
            {formatCount(value)}
          </Text>
          <Text variant="caption" color="textMuted" align="center">
            {label}
          </Text>
        </View>
      </Card>
    </View>
  );
}

function NotFoundTrack({ row, source }: { row: NotFoundRow; source: string }) {
  const unplayable = row.reason === 'local_file' || row.reason === 'unavailable';
  const why = row.reason === 'local_file' ? 'Local file' : `No longer available in ${source}`;
  return (
    <TrackRow
      title={row.title}
      artist={unplayable ? why : row.artist}
      durationMs={unplayable ? undefined : row.durationMs}
      status={row.reason === 'skipped' ? 'skipped' : 'notFound'}
    />
  );
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
  // The stacked buttons are taller than the space `Screen` keeps free for a bar.
  clearActions: { paddingBottom: space.xxxl },
  hero: { alignItems: 'center', gap: space.sm },
  circle: {
    width: HERO_CIRCLE,
    height: HERO_CIRCLE,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  stack: { gap: space.md },
  tiles: { flexDirection: 'row', gap: space.sm },
  tile: { flex: 1, minWidth: 0 },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xl },
  column: { flex: 1, minWidth: 0 },
  actions: { gap: space.sm },
});
