import { Stack } from 'expo-router';

// A direct load of a link gets History underneath, so Back leads there.
export const unstable_settings = { anchor: 'index' };

export default function HistoryLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
