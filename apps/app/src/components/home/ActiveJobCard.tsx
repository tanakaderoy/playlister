import { isRunnable, type JobProgress, type SyncJob } from '@playlister/core';
import {
  Button,
  Card,
  formatEta,
  formatResumeAt,
  Icon,
  ProgressBar,
  percent,
  ServiceBadge,
  type SyncRunState,
  space,
  Text,
} from '@playlister/ui';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { toServiceId } from '../../lib/services';
import { useJob } from '../../sync/useJob';
import { errorMessage, noticesFor, runStateFor } from '../job/phaseLabels';

/** As on the progress screen: a run takes a moment to start before an idle job is called waiting. */
const WAITING_AFTER_MS = 1500;

const PHASE_LABELS: Record<JobProgress['currentPhase'], string> = {
  reading: 'Reading playlist',
  matching: 'Matching tracks',
  writing: 'Adding tracks',
};

/** Whether the job goes no further until the user does something. */
const needsUser = (job: SyncJob) =>
  job.phase === 'needs_auth' || job.phase === 'awaiting_review' || job.phase === 'failed';

function statusLine(
  job: SyncJob,
  progress: JobProgress,
  runState: SyncRunState,
  waiting: boolean,
  etaSeconds: number | undefined,
): string {
  if (job.phase === 'awaiting_review') {
    const { needsReview } = progress.counts;
    return needsReview === 1 ? '1 track needs a look' : `${needsReview} tracks need a look`;
  }
  // The last notice is about the run itself; an earlier one says that tracks are being restored.
  const notice = noticesFor(job, waiting).at(-1);
  if (needsUser(job)) return errorMessage(job) ?? notice?.title ?? 'Paused';
  if (!waiting && job.phase === 'waiting_quota' && job.resumeAt !== undefined) {
    const text = formatResumeAt(job.resumeAt, Date.now());
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  if (notice) return notice.title;
  if (runState !== 'running') return 'Paused';
  const eta = etaSeconds === undefined ? formatEta() : `${formatEta(etaSeconds)} left`;
  return `${PHASE_LABELS[progress.currentPhase]} · ${eta}`;
}

export function ActiveJobCard({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { job, progress, etaSeconds, running } = useJob(jobId);
  const waiting = useLasting(!!job && isRunnable(job) && !running, WAITING_AFTER_MS);
  if (!job || !progress) return null;

  const runState = runStateFor(job, progress, waiting);
  const attention = needsUser(job);
  const review = job.phase === 'awaiting_review';

  return (
    <Card tone={attention ? 'warningSoft' : 'default'} testID="active-job">
      <View style={styles.content}>
        <View style={styles.route}>
          {/* The wrappers keep ServiceBadge's own `alignSelf` from top-aligning it. */}
          <View>
            <ServiceBadge service={toServiceId(job.source.provider)} size="sm" />
          </View>
          <Icon name="arrow-right" size={16} color="textMuted" />
          <View>
            <ServiceBadge service={toServiceId(job.target.provider)} size="sm" />
          </View>
        </View>
        <Text variant="headline" numberOfLines={2}>
          {job.source.name}
        </Text>
        <View style={styles.progress}>
          <View style={styles.bar}>
            <ProgressBar
              // The bar never goes backwards while mounted, and restoring starts again from zero.
              key={`${job.id}:${job.cancelRequested ? 'restoring' : 'copying'}`}
              value={progress.overall}
              tone={runState === 'running' ? 'primary' : 'warning'}
              accessibilityLabel="Overall progress"
            />
          </View>
          <Text variant="subhead" numeric>
            {percent(progress.overall)}
          </Text>
        </View>
        <Text variant="footnote" color={attention ? 'text' : 'textMuted'}>
          {statusLine(job, progress, runState, waiting, etaSeconds)}
        </Text>
        <View style={styles.open}>
          <View>
            <Button
              variant="ghost"
              size="sm"
              label={review ? 'Review ›' : 'Open ›'}
              onPress={() => router.push(review ? `/job/${job.id}/review` : `/job/${job.id}`)}
            />
          </View>
        </View>
      </View>
    </Card>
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

const styles = StyleSheet.create({
  content: { gap: space.sm },
  route: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  progress: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  bar: { flex: 1 },
  open: { alignItems: 'flex-end' },
});
