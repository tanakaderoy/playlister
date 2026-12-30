import { type PlaylistLink, ProviderError } from '@playlister/core';
import { Button, space, useToast } from '@playlister/ui';
import { useNavigation, usePathname, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { getProvider } from '../../sync/providers';
import { useSyncAgain } from '../../sync/useSyncAgain';
import { prefillDraft } from '../../transfer/draft';
import { signedInCall } from '../../transfer/usePlaylists';
import { showError } from '../errors/showError';
import { serviceName } from '../job/phaseLabels';

/** Opens the wizard at the destination step, with this link's source. */
function useCopyElsewhere(link: PlaylistLink) {
  const router = useRouter();
  const pathname = usePathname();
  const navigation = useNavigation();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function copyElsewhere() {
    setLoading(true);
    const { provider, playlistId } = link.source;
    try {
      const source = getProvider(provider);
      const sourcePlaylist = await signedInCall(source, () =>
        source.getPlaylist({ provider, id: playlistId }),
      );
      // The user may have gone elsewhere while this waited.
      if (!mounted.current || !navigation.isFocused()) return;
      prefillDraft({
        sourceProvider: provider,
        sourcePlaylist,
        sourceUrl: link.sourceUrl,
        targetProvider: link.target.provider,
      });
      router.push('/transfer/destination');
    } catch (error) {
      console.warn('Could not load the source playlist.', error);
      const service = serviceName(provider);
      if (error instanceof ProviderError && error.code === 'not_found') {
        const message = `Couldn't find "${link.name}" on ${service} any more.`;
        toast.show({ message, tone: 'danger' });
      } else {
        showError(error, toast, {
          message: `Couldn't load "${link.name}" from ${service}. Try again.`,
          signIn: () => `Connect ${service} again to copy this playlist.`,
          returnTo: pathname,
        });
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }

  return { loading, copyElsewhere };
}

/** "Sync again" and "Copy to another playlist". Stacked, the primary one comes first. */
export function LinkActions({ link, stacked }: { link: PlaylistLink; stacked: boolean }) {
  const { busyId, syncAgain } = useSyncAgain();
  const { loading, copyElsewhere } = useCopyElsewhere(link);

  const primary = (
    <Button
      label="Sync again"
      iconLeft="refresh-cw"
      fullWidth={stacked}
      loading={busyId !== undefined}
      onPress={() => syncAgain(link)}
    />
  );
  const secondary = (
    <Button
      variant="secondary"
      label="Copy to another playlist"
      fullWidth={stacked}
      loading={loading}
      onPress={copyElsewhere}
    />
  );

  return (
    <View style={stacked ? styles.stacked : styles.inline}>
      {stacked ? primary : secondary}
      {stacked ? secondary : primary}
    </View>
  );
}

const styles = StyleSheet.create({
  stacked: { gap: space.sm },
  inline: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.sm },
});
