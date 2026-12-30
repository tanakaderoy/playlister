import { type HistoryEntry, type PlaylistLink, TERMINAL_PHASES } from '@playlister/core';
import {
  Button,
  Card,
  ConfirmDialog,
  SectionHeading,
  ServiceBadge,
  space,
  Text,
  useToast,
} from '@playlister/ui';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { playlistUrl, toServiceId } from '../../lib/services';
import { useJobs } from '../../state/jobs';
import { jobsRepo, linksRepo } from '../../storage';
import { showError } from '../errors/showError';
import { RunRow } from './RunRow';
import { runFromEntry, usesLink } from './runs';

const RUN_LIMIT = 10;

/** Its job would save the link again when it goes on, so the link cannot be removed before that. */
async function hasUnfinishedJob(link: PlaylistLink): Promise<boolean> {
  const jobs = await jobsRepo.list();
  return jobs.some((job) => !TERMINAL_PHASES.has(job.phase) && usesLink(job, link));
}

function urlOf(link: PlaylistLink, side: 'source' | 'target'): string | undefined {
  const { provider, playlistId } = link[side];
  if (provider !== 'apple-music') return playlistUrl(provider, playlistId);
  return side === 'source' ? link.sourceUrl : undefined;
}

export interface LinkDetailProps {
  link: PlaylistLink;
  history: HistoryEntry[];
  onRemoved: () => void;
}

/** Everything about one link except its two main actions (`LinkActions`). */
export function LinkDetail({ link, history, onRemoved }: LinkDetailProps) {
  const toast = useToast();
  const jobs = useJobs((state) => state.jobs);
  const [confirming, setConfirming] = useState(false);
  const runs = history
    .filter((entry) => entry.linkId === link.id)
    .slice(0, RUN_LIMIT)
    .map((entry) => runFromEntry(entry, jobs[entry.jobId]));

  /** `then` runs only when no unfinished transfer stands in the way. */
  async function unlessBusy(then: () => unknown) {
    try {
      if (await hasUnfinishedJob(link)) {
        toast.show({
          message: 'A transfer for this link is not finished. Cancel it in Runs first.',
          tone: 'danger',
        });
        return;
      }
      await then();
    } catch (error) {
      console.warn('Could not remove the link.', error);
      showError(error, toast, { message: "Couldn't remove the link. Try again." });
    }
  }

  function remove() {
    setConfirming(false);
    // Asked again: a transfer may have started while the dialog was open.
    unlessBusy(async () => {
      await linksRepo.remove(link.id);
      onRemoved();
    });
  }

  return (
    <View style={styles.stack}>
      <Side link={link} side="source" />
      <Side link={link} side="target" />
      <View>
        <SectionHeading title="Last runs" />
        <Card padding="none">
          {runs.length === 0 ? (
            <View style={styles.empty}>
              <Text variant="footnote" color="textMuted">
                No finished transfers yet.
              </Text>
            </View>
          ) : (
            runs.map((run, index) => (
              <RunRow key={run.jobId} run={run} divider={index < runs.length - 1} />
            ))
          )}
        </Card>
      </View>
      <Button
        variant="danger"
        label="Remove link"
        onPress={() => unlessBusy(() => setConfirming(true))}
      />
      <ConfirmDialog
        visible={confirming}
        title="Remove this link?"
        body="Playlists themselves aren't deleted."
        confirmLabel="Remove link"
        destructive
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </View>
  );
}

function Side({ link, side }: { link: PlaylistLink; side: 'source' | 'target' }) {
  const toast = useToast();
  const name = side === 'source' ? link.name : (link.targetName ?? link.name);
  const url = urlOf(link, side);

  return (
    <Card>
      <View style={styles.side}>
        <View style={styles.sideText}>
          <Text variant="caption" color="textMuted">
            {side === 'source' ? 'From' : 'To'}
          </Text>
          <View style={styles.badge}>
            <ServiceBadge service={toServiceId(link[side].provider)} size="sm" />
          </View>
          <Text variant="headline" numberOfLines={2}>
            {name}
          </Text>
        </View>
        {url ? (
          <View>
            <Button
              variant="ghost"
              size="sm"
              label="Open"
              accessibilityLabel={`Open ${name}`}
              iconRight="external-link"
              onPress={() => {
                Linking.openURL(url).catch((error: unknown) =>
                  showError(error, toast, { message: "Couldn't open the playlist." }),
                );
              }}
            />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  empty: { padding: space.lg },
  side: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  sideText: { flex: 1, minWidth: 0, gap: space.xs },
  badge: { flexDirection: 'row' },
});
