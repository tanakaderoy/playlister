import { Stack } from 'expo-router';
import { useStackHeaderOptions } from '../../../components/nav/useStackHeaderOptions';

export default function JobLayout() {
  return (
    <Stack screenOptions={useStackHeaderOptions()}>
      <Stack.Screen name="index" options={{ title: 'Sync progress' }} />
      <Stack.Screen name="review" options={{ title: 'Matching review' }} />
      <Stack.Screen name="result" options={{ title: 'Result summary' }} />
    </Stack>
  );
}
