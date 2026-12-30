import { isRunnable, type MatchResult, type SyncJob } from '@playlister/core';
import {
  Banner,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Screen,
  SectionHeading,
  Sheet,
  SkeletonRow,
  SyncProgressPanel,
  space,
  Text,
  TrackRow,
  useBreakpoint,
  useToast,
} from '@playlister/ui';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { openErrorDetails, showError } from '../../../components/errors/showError';
import {
  errorMessage,
  hasUnknownError,
  type JobNotice,
  noticesFor,
  runStateFor,
  serviceName,
} from '../../../components/job/phaseLabels';
import { ReviewPromptCard } from '../../../components/job/ReviewPromptCard';
import { useConfirmReview } from '../../../components/review/useConfirmReview';
import { toServiceId } from '../../../lib/services';
import { type ConnState, markExpired, useConnections } from '../../../state/connections';
import { useJobs } from '../../../state/jobs';
import { useReview } from '../../../state/review';
import { runner } from '../../../sync/runner';
import { useJob } from '../../../sync/useJob';

/** A run takes a moment to start; only after this long is an idle job called waiting. */
const WAITING_AFTER_MS = 1500;
const PREVIEW_COUNT = 5;
const PREVIEW_WIDTH = 360;

/** Jobs that were left to reconnect, with the sign-in they had then. */
const leftToReconnect = new Map<string, ConnState>();

const FOOTNOTE =
  Platform.OS === 'web'
    ? 'You can leave this tab open in the background. Progress is saved.'
    : "Keeps running while the app is open. If you close it, we'll pick up where we left off.";

export default function SyncProgressScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  // Keyed, so that nothing about one job carries over to another.
  return <JobScreen key={jobId} jobId={jobId} />;
}

function JobScreen({ jobId }: { jobId: string }) {
  const router = useRouter();
  const toast = useToast();
  // Another screen may be on top of this one, such as the review. Only the visible one navigates.
  const focused = useIsFocused();
  const bp = useBreakpoint();
  const spotify = useConnections((state) => state.spotify);
  const { job, progress, etaSeconds, running } = useJob(jobId);
  const finishReview = useConfirmReview(jobId);
  const chosen = useReview((state) => Object.keys(state.byJob[jobId] ?? {}).length > 0);
  const waiting = useLasting(!!job && isRunnable(job) && !running, WAITING_AFTER_MS);
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<'stop' | 'giveUp' | null>(null);
  const redirected = useRef(false);
  const stopRequested = useRef(false);
  const phase = job?.phase;

  /** Runner calls resolve when the run ends, so nothing waits for them. */
  const run = useCallback(
    (action: Promise<void>) => {
      action.catch((error: unknown) => {
        stopRequested.current = false;
        showError(error, toast, { returnTo: `/job/${jobId}` });
      });
    },
    [toast, jobId],
  );

  useEffect(() => {
    if (!focused || redirected.current) return;
    if (phase === 'completed') {
      redirected.current = true;
      router.replace(`/job/${jobId}/result`);
    } else if (phase === 'cancelled' && stopRequested.current) {
      redirected.current = true;
      router.replace('/');
    }
  }, [focused, phase, jobId, router]);

  // Back from a successful reconnect, the job carries on by itself (design: screens §5).
  useEffect(() => {
    const before = leftToReconnect.get(jobId);
    if (!focused || !before || phase !== 'needs_auth') return;
    if (spotify === before || spotify.status !== 'connected') return;
    leftToReconnect.delete(jobId);
    run(runner.resume(jobId));
  }, [focused, jobId, phase, spotify, run]);

  const review = () => router.push(`/job/${jobId}/review`);
  const resume = () => run(runner.resume(jobId));
  const askToStop = () => setDialog(job?.cancelRequested ? 'giveUp' : 'stop');

  function reconnect() {
    // After a restart the sign-in still looks connected, and the connections screen only offers to
    // reconnect one that is marked as expired.
    const provider = job?.error?.provider ?? job?.target.provider;
    if (provider) markExpired(provider);
    leftToReconnect.set(jobId, useConnections.getState().spotify);
    router.push(`/settings/connections?returnTo=${encodeURIComponent(`/job/${jobId}`)}`);
  }

  function stop() {
    setDialog(null);
    const latest = useJobs.getState().jobs[jobId];
    // A second cancel gives up on the removed tracks, so it needs the dialog that says so.
    if (!latest || (dialog === 'stop' && latest.cancelRequested)) return;
    stopRequested.current = true;
    run(runner.cancel(jobId));
  }

  const finished = phase === 'completed' || phase === 'cancelled';
  const wide = (bp === 'lg' || bp === 'xl') && !!job && !finished;
  const onBack = () => router.navigate('/');

  let content: React.ReactNode;
  if (job === undefined) {
    content = <SkeletonRow variant="card" />;
  } else if (job === null || !progress) {
    content = (
      <EmptyState
        icon="alert-circle"
        title="This transfer isn't on this device"
        action={{ label: 'Go home', onPress: () => router.replace('/') }}
      />
    );
  } else if (job.phase === 'cancelled') {
    content = (
      <EmptyState
        icon="x-circle"
        title="Transfer stopped"
        body="Tracks already added stay in the playlist."
        action={{ label: 'Go home', onPress: () => router.replace('/') }}
      />
    );
  } else {
    const { needsReview } = progress.counts;
    const atReview = job.phase === 'awaiting_review';
    const matching =
      job.options.reviewBeforeApply && (job.phase === 'matching' || job.phase === 'planning');
    const panel = (
      <View style={styles.stack}>
        {noticesFor(job, waiting).map((notice) => (
          <Notice key={notice.title} notice={notice} onReconnect={reconnect} onRetry={resume} />
        ))}
        <SyncProgressPanel
          // The overall bar never goes backwards while mounted, and restoring starts again from zero.
          key={job.cancelRequested ? 'restoring' : 'copying'}
          source={toServiceId(job.source.provider)}
          target={toServiceId(job.target.provider)}
          playlistName={job.source.name}
          currentPhase={progress.currentPhase}
          phases={progress.phases}
          runState={runStateFor(job, progress, waiting)}
          etaSeconds={etaSeconds}
          resumeAt={progress.resumeAt === undefined ? undefined : new Date(progress.resumeAt)}
          counts={progress.counts}
          errorMessage={errorMessage(job)}
          onPause={() => runner.pause(jobId)}
          // At the review there is nothing to resume: the job goes on from the review.
          onResume={atReview ? review : resume}
          onCancel={askToStop}
          onReview={review}
        />
        {(atReview || matching) && needsReview > 0 ? (
          <ReviewPromptCard
            count={needsReview}
            ready={atReview}
            onReview={review}
            hasChoices={chosen}
            finishing={finishReview.confirming || !finishReview.ready}
            onFinish={() => finishReview.confirm()}
          />
        ) : null}
        {job.error && hasUnknownError(job) ? (
          <Button
            variant="ghost"
            size="sm"
            label="Error details"
            onPress={() => openErrorDetails(job.error)}
          />
        ) : null}
        <Text variant="footnote" color="textMuted" align="center">
          {FOOTNOTE}
        </Text>
      </View>
    );
    content = wide ? (
      <View style={styles.columns}>
        <View style={styles.main}>{panel}</View>
        <View style={styles.aside}>
          <NeedsReviewPreview job={job} onReview={review} />
        </View>
      </View>
    ) : (
      panel
    );
  }

  const added = job?.stats.added ?? 0;
  const missing = job?.pendingReinserts?.length ?? 0;

  return (
    <>
      {/* `Screen` draws its own header. */}
      <Stack.Screen options={{ headerShown: false }} />
      <Screen
        title="Copying"
        header={{
          title: 'Copying',
          back: true,
          onBack,
          actions:
            job && !finished
              ? [
                  {
                    icon: 'more-horizontal',
                    accessibilityLabel: 'More',
                    onPress: () => setMenu(true),
                  },
                ]
              : undefined,
        }}
        width={wide ? 'wide' : 'content'}
      >
        {content}
      </Screen>
      <Sheet visible={menu && !finished} onClose={() => setMenu(false)} title="More">
        <Button
          variant="danger"
          label="Cancel transfer"
          fullWidth
          onPress={() => {
            setMenu(false);
            askToStop();
          }}
        />
      </Sheet>
      <ConfirmDialog
        visible={dialog === 'stop' && !finished}
        title="Stop this transfer?"
        body={`${added === 1 ? '1 track' : `${added} tracks`} already added ${added === 1 ? 'stays' : 'stay'} in the playlist. You can run it again later to finish.`}
        confirmLabel="Stop"
        destructive
        onConfirm={stop}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        visible={dialog === 'giveUp' && !finished}
        title="Stop restoring tracks?"
        body={`Up to ${missing === 1 ? '1 removed track' : `${missing} removed tracks`} may be left out of your ${job ? serviceName(job.target.provider) : ''} playlist.`}
        confirmLabel="Stop anyway"
        cancelLabel="Keep restoring"
        destructive
        onConfirm={stop}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}

/** True once `value` has been true for `ms`. */
function useLasting(value: boolean, ms: number): boolean {
  const [lasting, setLasting] = useState(false);

  useEffect(() => {
    if (!value) return;
    const timer = setTimeout(() => setLasting(true), ms);
    return () => {
      clearTimeout(timer);
      setLasting(false);
    };
  }, [value, ms]);

  return value && lasting;
}

function Notice({
  notice,
  onReconnect,
  onRetry,
}: {
  notice: JobNotice;
  onReconnect: () => void;
  onRetry: () => void;
}) {
  const { tone, title, body, action } = notice;
  return (
    <Banner
      tone={tone}
      title={title}
      body={body}
      action={
        action === 'reconnect'
          ? { label: 'Reconnect', onPress: onReconnect }
          : action === 'retry'
            ? { label: 'Try again', onPress: onRetry }
            : undefined
      }
    />
  );
}

/** The tracks `progress.counts.needsReview` counts, in the order found. */
function flaggedTracks(job: SyncJob): MatchResult[] {
  const matches = job.plan
    ? [...job.plan.flagged, ...job.plan.unmatched]
    : Object.values(job.matches).filter(
        (m) => m.confidence === 'medium' || m.confidence === 'none',
      );
  return matches.filter((m) => m.reason !== 'unplayable' && !m.skipped);
}

/**
 * Wide screens only. Built from TrackRow: MatchReviewRow lays itself out for the window's width and
 * does not fit this column.
 */
function NeedsReviewPreview({ job, onReview }: { job: SyncJob; onReview: () => void }) {
  const tracks = flaggedTracks(job).slice(0, PREVIEW_COUNT);

  return (
    <View>
      <SectionHeading title="Needs review" />
      {tracks.length === 0 ? (
        <Text variant="footnote" color="textMuted">
          Nothing to review so far.
        </Text>
      ) : (
        <View style={styles.preview}>
          <Card padding="none">
            {tracks.map((match) => (
              <TrackRow
                key={match.sourceTrackId}
                title={match.source.title}
                artist={match.source.artists.join(', ')}
                durationMs={match.source.durationMs}
                status={match.target ? 'low' : 'notFound'}
                onPress={onReview}
              />
            ))}
          </Card>
          <Button variant="secondary" label="Review all" onPress={onReview} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xl },
  main: { flex: 1, minWidth: 0 },
  aside: { width: PREVIEW_WIDTH },
  preview: { gap: space.md },
});
