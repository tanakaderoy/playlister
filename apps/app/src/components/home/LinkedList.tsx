import type { PlaylistLink } from '@playlister/core';
import {
  Card,
  formatRelativeDays,
  IconButton,
  PlaylistRow,
  SERVICE_META,
  SectionHeading,
  space,
  Text,
  useToast,
} from '@playlister/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { toServiceId } from '../../lib/services';
import { syncAgain } from '../../sync/syncAgain';
import { whyCannotRun } from '../../transfer/runningTransfer';

/** Outside React, so that two quick presses cannot start two transfers. */
let starting = false;

function meta({ source, target, lastSyncedAt }: PlaylistLink): string {
  const from = SERVICE_META[toServiceId(source.provider)].name;
  const to = SERVICE_META[toServiceId(target.provider)].name;
  const route = `${from} → ${to}`;
  // A link whose first transfer has not finished has never been synced.
  return lastSyncedAt === undefined
    ? route
    : `${route} · ${formatRelativeDays(lastSyncedAt, Date.now())}`;
}

export function LinkedList({ links }: { links: PlaylistLink[] }) {
  const router = useRouter();
  const toast = useToast();

  async function again(link: PlaylistLink) {
    if (starting) return;
    starting = true;
    try {
      const blocked = await whyCannotRun(link.target.provider);
      if (blocked) {
        toast.show({ message: blocked, tone: 'danger' });
        return;
      }
      const id = await syncAgain(link);
      router.push(`/job/${id}`);
    } catch (error) {
      console.warn('Could not sync again.', error);
      toast.show({ message: 'Something went wrong. Try again.', tone: 'danger' });
    } finally {
      starting = false;
    }
  }

  return (
    <View>
      <SectionHeading
        title="Linked playlists"
        action={{ label: 'All ›', onPress: () => router.push('/history') }}
      />
      {links.length === 0 ? (
        <Card>
          <Text variant="footnote">
            Playlists you copy show up here so you can sync them again later.
          </Text>
        </Card>
      ) : (
        <Card padding="none">
          {links.map((link) => (
            <View key={link.id} style={styles.row}>
              <View style={styles.playlist}>
                <PlaylistRow
                  name={link.name}
                  service={toServiceId(link.source.provider)}
                  owner={meta(link)}
                />
              </View>
              <IconButton
                icon="refresh-cw"
                accessibilityLabel="Sync again"
                onPress={() => again(link)}
              />
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: space.sm },
  playlist: { flex: 1, minWidth: 0 },
});
