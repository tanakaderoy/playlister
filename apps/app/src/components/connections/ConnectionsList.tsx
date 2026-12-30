import { safeReturnTo } from '@playlister/core';
import { ConfirmDialog, Icon, ServiceConnectCard, space, Text, useToast } from '@playlister/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { disconnectSpotify, useSpotifySignIn } from '../../auth/spotify';
import { SERVICE_AVAILABLE } from '../../lib/services';
import { useConnections } from '../../state/connections';
import { showError } from '../errors/showError';

const noop = () => {};

export function ConnectionsList({ returnTo }: { returnTo?: string }) {
  const router = useRouter();
  const toast = useToast();
  const spotify = useConnections((state) => state.spotify);
  const youtubeMusic = useConnections((state) => state.youtubeMusic);
  const { signIn } = useSpotifySignIn();
  const [confirming, setConfirming] = useState(false);
  const youtubeAvailable = SERVICE_AVAILABLE['youtube-music'];

  async function connectSpotify() {
    // Nothing may be awaited before `signIn()`: browsers block popups opened late.
    // Cancelling is silent, and the hook puts errors on the card.
    if ((await signIn()) !== 'connected') return;
    toast.show({ message: 'Spotify connected', tone: 'success' });
    const target = safeReturnTo(returnTo, '');
    if (target) router.replace(target as '/');
  }

  async function disconnect() {
    setConfirming(false);
    try {
      await disconnectSpotify();
    } catch (error) {
      showError(error, toast, { message: "Couldn't disconnect Spotify. Try again." });
    }
  }

  return (
    <View style={styles.list}>
      <View style={styles.cards}>
        <ServiceConnectCard
          service="spotify"
          state={spotify}
          description="Read and write playlists."
          onConnect={connectSpotify}
          onDisconnect={() => setConfirming(true)}
          onFix={connectSpotify}
          testID="connection-spotify"
        />
        <ServiceConnectCard
          service="youtubeMusic"
          state={youtubeMusic}
          description={
            youtubeAvailable ? 'Read and write playlists.' : 'YouTube Music support is coming soon.'
          }
          comingSoon={!youtubeAvailable}
          onConnect={youtubeAvailable ? () => router.push('/connect/youtube-music') : noop}
          onDisconnect={noop}
          testID="connection-youtube-music"
        />
        <ServiceConnectCard
          service="appleMusic"
          state={{ status: 'disconnected' }}
          description=""
          readOnlyNote="Read-only. Paste a public playlist link when copying."
          onConnect={noop}
          onDisconnect={noop}
          testID="connection-apple-music"
        />
      </View>
      <View style={styles.privacy}>
        <Icon name="lock" size={16} color="textMuted" />
        <View style={styles.privacyText}>
          <Text variant="footnote" color="textMuted">
            Your sign-ins stay on this device. Playlister has no account or server database.
          </Text>
        </View>
      </View>
      <ConfirmDialog
        visible={confirming}
        title="Disconnect Spotify?"
        body="Linked playlists stay saved. You'll need to reconnect to sync them."
        confirmLabel="Disconnect"
        destructive
        onConfirm={disconnect}
        onCancel={() => setConfirming(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.lg },
  cards: { gap: space.md },
  privacy: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  privacyText: { flex: 1 },
});
