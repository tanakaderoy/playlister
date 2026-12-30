import { safeReturnTo } from '@playlister/core';
import { Screen } from '@playlister/ui';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ConnectionsList } from '../../../components/connections/ConnectionsList';

export default function ConnectionsScreen() {
  const router = useRouter();
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();

  function onBack() {
    // Opened from a job or the wizard, going back within the tab would lead to Settings or Home.
    const target = safeReturnTo(returnTo, '');
    if (target) router.dismissTo(target as '/');
    // A direct page load has no history to go back to.
    else if (router.canGoBack()) router.back();
    else router.replace('/settings');
  }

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
