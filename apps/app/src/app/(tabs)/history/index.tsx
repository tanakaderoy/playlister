import type { PlaylistLink } from '@playlister/core';
import {
  Card,
  EmptyState,
  Screen,
  SegmentedControl,
  SkeletonRow,
  space,
  Text,
  useBreakpoint,
} from '@playlister/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinkActions } from '../../../components/history/LinkActions';
import { LinkDetail } from '../../../components/history/LinkDetail';
import { LinkRow } from '../../../components/history/LinkRow';
import { RunRow } from '../../../components/history/RunRow';
import { allRuns, usesLink } from '../../../components/history/runs';
import { useHistoryData } from '../../../components/history/useHistoryData';
import { useJobs } from '../../../state/jobs';
import { useSyncAgain } from '../../../sync/useSyncAgain';

/** The list column beside the selected link's detail. */
const LIST_WIDTH = 420;

type Segment = 'linked' | 'runs';

export default function HistoryScreen() {
  const router = useRouter();
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';
  const data = useHistoryData();
  const jobs = useJobs((state) => state.jobs);
  const running = useJobs((state) => state.running);
  const { busyId, syncAgain } = useSyncAgain();
  const [segment, setSegment] = useState<Segment>('linked');
  const [selectedId, setSelectedId] = useState<string>();

  let content: React.ReactNode;
  if (!data) {
    content = [1, 2, 3, 4].map((row) => <SkeletonRow key={row} variant="playlist" />);
  } else {
    const { links, history } = data;
    const runs = allRuns(history, jobs, running);
    // Also after the selected link was removed.
    const selected = links.find((link) => link.id === selectedId) ?? links[0];
    const newestJobs = Object.values(jobs).sort((a, b) => b.createdAt - a.createdAt);
    const count = segment === 'linked' ? links.length : runs.length;
    const open = (link: PlaylistLink) =>
      wide ? setSelectedId(link.id) : router.push(`/history/${link.id}`);

    const list = (
      <View style={styles.stack}>
        <SegmentedControl<Segment>
          accessibilityLabel="History view"
          fullWidth
          value={segment}
          onChange={setSegment}
          options={[
            { value: 'linked', label: 'Linked', count: links.length },
            { value: 'runs', label: 'Runs', count: runs.length },
          ]}
        />
        {count === 0 ? (
          <EmptyState
            icon="clock"
            title="No transfers yet"
            body="Copy a playlist and it'll show up here, ready to sync again."
            action={{ label: 'New transfer', onPress: () => router.push('/transfer') }}
          />
        ) : (
          <Card padding="none">
            {segment === 'linked'
              ? links.map((link, index) => (
                  <LinkRow
                    key={link.id}
                    link={link}
                    job={newestJobs.find((job) => usesLink(job, link))}
                    lastRun={history.find((entry) => entry.linkId === link.id)}
                    selected={wide && link.id === selected?.id}
                    divider={index < links.length - 1}
                    syncDisabled={busyId !== undefined}
                    onPress={() => open(link)}
                    onSyncAgain={() => syncAgain(link)}
                  />
                ))
              : runs.map((run, index) => (
                  <RunRow key={run.jobId} run={run} divider={index < runs.length - 1} />
                ))}
          </Card>
        )}
      </View>
    );

    content = wide ? (
      <View style={styles.columns}>
        <View style={styles.list}>{list}</View>
        <View style={styles.detail}>
          {selected ? (
            // Keyed, so that nothing about one link carries over to another.
            <View key={selected.id} style={styles.stack}>
              <Text variant="title2" accessibilityRole="header">
                {selected.name}
              </Text>
              <LinkActions link={selected} stacked={false} />
              <LinkDetail
                link={selected}
                history={history}
                // The list is read again, since nothing else says that a link is gone.
                onRemoved={data.reload}
              />
            </View>
          ) : null}
        </View>
      </View>
    ) : (
      list
    );
  }

  return (
    <Screen
      title="History"
      header={{ title: 'History', large: true }}
      width={wide ? 'wide' : 'content'}
    >
      {content}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xl },
  list: { width: LIST_WIDTH },
  detail: { flex: 1, minWidth: 0 },
});
