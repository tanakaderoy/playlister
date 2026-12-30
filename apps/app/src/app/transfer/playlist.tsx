import { normalizePlaylistName, type Playlist } from '@playlister/core';
import {
  Button,
  EmptyState,
  PlaylistRow,
  SkeletonRow,
  space,
  Text,
  TextField,
} from '@playlister/ui';
import { useRouter } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useConnections } from '../../state/connections';
import { AppleLinkStep } from '../../transfer/AppleLinkStep';
import { useTransferDraft } from '../../transfer/draft';
import { useListedCount } from '../../transfer/useListedCount';
import { usePlaylists } from '../../transfer/usePlaylists';
import { WizardScreen } from '../../transfer/WizardScreen';

export default function SourcePlaylistScreen() {
  const { draft } = useTransferDraft();
  return draft.sourceProvider === 'apple-music' ? <AppleLinkStep /> : <SpotifyPlaylistStep />;
}

function SpotifyPlaylistStep() {
  const router = useRouter();
  const { draft, update } = useTransferDraft();
  const connection = useConnections((state) => state.spotify.status);
  const { status, playlists, retry } = usePlaylists('spotify');
  const [query, setQuery] = useState('');
  // Keeps typing responsive with hundreds of playlists.
  const search = useDeferredValue(query);
  const selected = draft.sourcePlaylist?.id;
  const listedCount = useListedCount('spotify');

  const names = useMemo(
    () => playlists.map((playlist) => [normalizePlaylistName(playlist.name), playlist] as const),
    [playlists],
  );
  const matches = useMemo(() => {
    if (!search.trim()) return playlists;
    const wanted = normalizePlaylistName(search);
    return names.filter(([name]) => name.includes(wanted)).map(([, playlist]) => playlist);
  }, [names, playlists, search]);

  const connect = () => router.push('/settings/connections?returnTo=/transfer/playlist');

  function content() {
    if (connection === 'expired') {
      return (
        <EmptyState
          icon="alert-circle"
          title="Reconnect Spotify"
          body="Your Spotify sign-in expired."
          action={{ label: 'Reconnect', onPress: connect }}
        />
      );
    }
    if (connection === 'disconnected' || connection === 'error') {
      return (
        <EmptyState
          icon="link"
          title="Spotify isn't connected"
          body="Connect it to choose a playlist."
          action={{ label: 'Connect Spotify', onPress: connect }}
        />
      );
    }
    if (status === 'loading') {
      return [1, 2, 3, 4, 5, 6].map((row) => <SkeletonRow key={row} variant="playlist" />);
    }
    if (status === 'error') {
      return (
        <EmptyState
          icon="alert-triangle"
          title="Couldn't load your playlists"
          action={{ label: 'Try again', onPress: retry }}
        />
      );
    }
    if (playlists.length === 0) {
      return <EmptyState icon="list" title="No playlists on Spotify yet" />;
    }
    return (
      <>
        <TextField
          label="Search your playlists"
          leadingIcon="search"
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
        />
        <FlatList
          style={styles.list}
          data={matches}
          extraData={selected}
          keyExtractor={(playlist: Playlist) => playlist.id}
          keyboardShouldPersistTaps="handled"
          role="radiogroup"
          aria-label="Your playlists"
          ListEmptyComponent={
            <Text variant="footnote" color="textMuted">
              {`No playlists match "${search}"`}
            </Text>
          }
          renderItem={({ item }) => (
            <PlaylistRow
              role="radio"
              name={item.name}
              trackCount={listedCount({ ...item, trackCount: item.trackCount ?? 0 })}
              service="spotify"
              artworkUrl={item.imageUrl}
              selected={item.id === selected}
              onPress={() => update({ sourcePlaylist: item })}
            />
          )}
        />
      </>
    );
  }

  return (
    <WizardScreen
      step={2}
      title="Choose a playlist"
      scroll={false}
      bottomBar={
        <Button
          label="Next"
          disabled={!selected || connection !== 'connected'}
          onPress={() => router.push('/transfer/target')}
        />
      }
    >
      <View style={styles.body}>{content()}</View>
    </WizardScreen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, minHeight: 0, gap: space.lg },
  list: { flex: 1 },
});
