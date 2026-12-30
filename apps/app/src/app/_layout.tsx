import { colors, ThemeProvider, useTheme } from '@playlister/ui';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';

function RootStack() {
  const { name } = useTheme();

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors[name].bg);
  }, [name]);

  return (
    <>
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors[name].bg } }}
      >
        <Stack.Screen name="connect/youtube-music" options={{ presentation: 'transparentModal' }} />
        <Stack.Screen name="transfer" options={{ presentation: 'modal' }} />
      </Stack>
      <StatusBar style="auto" />
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider mode="system">
      {/* TODO(#16): wrap in `ToastProvider` once `@playlister/ui` exports it. */}
      <RootStack />
    </ThemeProvider>
  );
}
