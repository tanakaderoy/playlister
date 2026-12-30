import { EmptyState, Screen } from '@playlister/ui';
import { Stack, useRouter } from 'expo-router';

export default function NotFoundScreen() {
  const router = useRouter();

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen title="Page not found" header={false}>
        <EmptyState
          icon="compass"
          title="Page not found"
          action={{ label: 'Go home', onPress: () => router.dismissTo('/') }}
        />
      </Screen>
    </>
  );
}
