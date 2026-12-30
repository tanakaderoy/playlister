import { type PlaylistLink, type SyncJob, TERMINAL_PHASES } from '@playlister/core';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Icon,
  Screen,
  SectionHeading,
  ServiceBadge,
  type ServiceId,
  SkeletonRow,
  space,
  Text,
  useBreakpoint,
  useToast,
} from '@playlister/ui';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSpotifySignIn } from '../../auth/spotify';
import { ActiveJobCard } from '../../components/home/ActiveJobCard';
import { LinkedList } from '../../components/home/LinkedList';
import { OfflineBanner } from '../../components/OfflineBanner';
import { SERVICE_AVAILABLE } from '../../lib/services';
import { useConnections } from '../../state/connections';
import { useJobs } from '../../state/jobs';
import { linksRepo } from '../../storage';

/** Loading local storage usually takes less than this, so nothing flashes. */
const SKELETON_AFTER_MS = 150;

export default function HomeScreen() {
  const router = useRouter();
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';
  const spotify = useConnections((state) => state.spotify.status);
  // Set once the connections are read too: the app loads the jobs after them.
  const jobsLoaded = useJobs((state) => state.loaded);
  const activeJobId = useJobs((state) => activeJob(Object.values(state.jobs))?.id);
  const links = useLinks();
  const reconnect = useReconnect();

  const header = {
    title: 'Playlister',
    large: true,
    actions: wide
      ? []
      : [
          {
            icon: 'settings' as const,
            accessibilityLabel: 'Settings',
            onPress: () => router.push('/settings'),
          },
        ],
  };

  let content: React.ReactNode;
  if (!jobsLoaded || !links) {
    content = <Loading />;
  } else {
    const transfer = (
      <>
        {activeJobId ? <ActiveJobCard key={activeJobId} jobId={activeJobId} /> : null}
        <Card tone="primarySoft">
          <View style={styles.transfer}>
            <Text variant="title2" accessibilityRole="header">
              Copy a playlist
            </Text>
            <Text>From one service to another. Updates it if it already exists.</Text>
            <Button
              label="New transfer"
              iconLeft="repeat"
              fullWidth
              onPress={() => router.push('/transfer')}
            />
          </View>
        </Card>
      </>
    );
    // A sign-in that expired, or is being renewed, is still a connection.
    const library =
      spotify === 'disconnected' || spotify === 'error' ? (
        <EmptyState
          icon="link"
          title="Connect a service to start"
          action={{
            label: 'Connect a service',
            onPress: () => router.push('/settings/connections'),
          }}
        />
      ) : (
        <>
          <Connected />
          <LinkedList links={links.slice(0, wide ? 6 : 3)} />
        </>
      );

    content = (
      <View style={styles.stack}>
        {spotify === 'expired' ? (
          <Banner tone="warning" title="Your Spotify sign-in expired." action={reconnect} />
        ) : null}
        <View style={wide ? styles.columns : styles.stack}>
          <View style={wide ? styles.column : styles.stack}>{transfer}</View>
          <View style={wide ? styles.column : styles.stack}>{library}</View>
        </View>
      </View>
    );
  }

  return (
    <Screen
      title="Home"
      header={header}
      width={wide ? 'wide' : 'content'}
      banner={<OfflineBanner />}
    >
      {content}
    </Screen>
  );
}

/** The most recently updated job that is not over. */
function activeJob(jobs: SyncJob[]): SyncJob | undefined {
  return jobs
    .filter((job) => !TERMINAL_PHASES.has(job.phase))
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

const phasesOf = (jobs: Record<string, SyncJob>) =>
  Object.values(jobs)
    .map((job) => `${job.id}:${job.phase}`)
    .join();

/** The stored links, newest sync first. Undefined until they are read. */
function useLinks(): PlaylistLink[] | undefined {
  const focused = useIsFocused();
  const [links, setLinks] = useState<PlaylistLink[]>();

  useEffect(() => {
    if (!focused) return;
    const load = () => {
      linksRepo.list().then(setLinks, (error: unknown) => {
        console.warn('Could not load the linked playlists.', error);
        setLinks([]);
      });
    };
    load();
    // A transfer that ends while this screen is open changes its link.
    return useJobs.subscribe((state, before) => {
      if (phasesOf(state.jobs) !== phasesOf(before.jobs)) load();
    });
  }, [focused]);

  return links;
}

/** The expired banner's action. */
function useReconnect() {
  const toast = useToast();
  const { signIn } = useSpotifySignIn();

  return {
    label: 'Reconnect',
    onPress: async () => {
      // Nothing may be awaited before `signIn()`: browsers block popups opened late.
      const before = useConnections.getState().spotify;
      const outcome = await signIn();
      if (outcome === 'connected') {
        toast.show({ message: 'Spotify connected', tone: 'success' });
      } else if (outcome === 'error') {
        // The sign-in is still the expired one, so the banner stays.
        useConnections.getState().set('spotify', before);
        toast.show({ message: "Couldn't connect to Spotify. Try again.", tone: 'danger' });
      }
    },
  };
}

function Connected() {
  const router = useRouter();
  const spotify = useConnections((state) => state.spotify.status);
  const youtubeMusic = useConnections((state) => state.youtubeMusic.status);
  const youtubeAvailable = SERVICE_AVAILABLE['youtube-music'];

  return (
    <View>
      <SectionHeading
        title="Connected"
        action={{ label: 'Manage ›', onPress: () => router.push('/settings/connections') }}
      />
      <View style={styles.services}>
        {spotify === 'connected' ? <Service service="spotify" connected /> : null}
        {youtubeAvailable ? (
          youtubeMusic === 'connected' && <Service service="youtubeMusic" connected />
        ) : (
          <Service service="youtubeMusic" note="coming soon" />
        )}
        <Service service="appleMusic" note="link only" />
      </View>
    </View>
  );
}

function Service({
  service,
  connected = false,
  note,
}: {
  service: ServiceId;
  connected?: boolean;
  note?: string;
}) {
  return (
    <View style={styles.service}>
      {/* The wrapper keeps ServiceBadge's own `alignSelf` from top-aligning it. */}
      <View>
        <ServiceBadge service={service} />
      </View>
      {connected ? (
        <View role="img" accessible accessibilityLabel="Connected">
          <Icon name="check" size={16} color="success" />
        </View>
      ) : null}
      {note ? (
        <Text variant="caption" color="textMuted">
          {`· ${note}`}
        </Text>
      ) : null}
    </View>
  );
}

function Loading() {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!shown) return null;
  return (
    <View style={styles.stack}>
      <SkeletonRow variant="card" />
      <SkeletonRow variant="card" />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xl },
  column: { flex: 1, minWidth: 0, gap: space.lg },
  transfer: { gap: space.sm },
  services: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md },
  service: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
