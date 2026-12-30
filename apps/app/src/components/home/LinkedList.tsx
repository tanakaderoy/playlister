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
} from '@playlister/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { toServiceId } from '../../lib/services';
import { useSyncAgain } from '../../sync/useSyncAgain';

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
  const { busyId, syncAgain } = useSyncAgain();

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
                disabled={busyId !== undefined}
                onPress={() => syncAgain(link)}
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
