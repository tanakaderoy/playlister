import { Stack } from 'expo-router';
import { useStackHeaderOptions } from '../../../components/nav/useStackHeaderOptions';

// A direct load of a settings page gets Settings underneath, so Back leads there.
export const unstable_settings = { anchor: 'index' };

export default function SettingsLayout() {
  return (
    <Stack screenOptions={useStackHeaderOptions()}>
      <Stack.Screen name="index" options={{ title: 'Settings' }} />
      <Stack.Screen name="connections" options={{ title: 'Connections' }} />
    </Stack>
  );
}
