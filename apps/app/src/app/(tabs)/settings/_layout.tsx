import { Stack } from 'expo-router';
import { useStackHeaderOptions } from '../../../components/nav/useStackHeaderOptions';

export default function SettingsLayout() {
  return (
    <Stack screenOptions={useStackHeaderOptions()}>
      <Stack.Screen name="index" options={{ title: 'Settings' }} />
      <Stack.Screen name="connections" options={{ title: 'Connections' }} />
    </Stack>
  );
}
