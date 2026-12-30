import { EmptyState, Screen, SkeletonRow, space, useBreakpoint } from '@playlister/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { LinkActions } from '../../../components/history/LinkActions';
import { LinkDetail } from '../../../components/history/LinkDetail';
import { useHistoryData } from '../../../components/history/useHistoryData';

export default function LinkDetailScreen() {
  const { linkId } = useLocalSearchParams<{ linkId: string }>();
  // Keyed, so that nothing about one link carries over to another.
  return <LinkScreen key={linkId} linkId={linkId} />;
}

function LinkScreen({ linkId }: { linkId: string }) {
  const router = useRouter();
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';
  const data = useHistoryData();
  const link = data?.links.find((other) => other.id === linkId);
  const onBack = () => (router.canGoBack() ? router.back() : router.replace('/history'));
  const title = link?.name ?? 'Link';

  return (
    <Screen
      title={title}
      header={{ title, back: true, onBack }}
      bottomBar={
        link ? (
          wide ? (
            <LinkActions link={link} stacked={false} />
          ) : (
            <View style={styles.actions}>
              <LinkActions link={link} stacked />
            </View>
          )
        ) : undefined
      }
    >
      {!data ? (
        <SkeletonRow variant="card" />
      ) : link ? (
        <View style={!wide && styles.clearActions}>
          <LinkDetail link={link} history={data.history} onRemoved={onBack} />
        </View>
      ) : (
        <EmptyState icon="link" title="This link isn't on this device" />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: space.sm },
  // The stacked buttons are taller than the space `Screen` keeps free for a bar.
  clearActions: { paddingBottom: space.xxxl },
});
