import { Screen } from '@playlister/ui';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ConnectionsList } from '../../../components/connections/ConnectionsList';

export default function ConnectionsScreen() {
  const router = useRouter();
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();

  // A direct page load has no history to go back to.
  const onBack = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

  return (
    <>
      {/* `Screen` draws its own header. */}
      <Stack.Screen options={{ headerShown: false }} />
      <Screen
        title="Connections"
        header={{ title: 'Connections', back: true, onBack }}
        width="content"
      >
        <ConnectionsList returnTo={returnTo} />
      </Screen>
    </>
  );
}
