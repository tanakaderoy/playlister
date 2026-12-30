import {
  colors,
  layout,
  ThemeProvider,
  ToastProvider,
  useBreakpoint,
  useTheme,
} from '@playlister/ui';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { type ReactNode, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useConnections } from '../state/connections';
import { useSettings } from '../state/settings';
import { jobsRepo } from '../storage';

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
      {/* Follows the app theme, which can differ from the system one. */}
      <StatusBar style={name === 'dark' ? 'light' : 'dark'} />
    </>
  );
}

/** Holds back the screens until settings are loaded, so they never render with the wrong theme. */
function HydrationGate() {
  const hydrated = useSettings((state) => state.hydrated);
  const { colors } = useTheme();

  if (!hydrated) return <View style={[styles.fill, { backgroundColor: colors.bg }]} />;
  return <RootStack />;
}

/** Keeps toasts clear of the bottom bars on small screens and of the sidebar on wide ones. */
function Toasts({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';

  return (
    <ToastProvider
      bottomInset={insets.bottom + (wide ? 0 : layout.bottomBarHeight)}
      leftInset={insets.left + layout.sidebarWidth}
    >
      {children}
    </ToastProvider>
  );
}

export default function RootLayout() {
  const theme = useSettings((state) => state.settings.theme);

  useEffect(() => {
    useConnections.getState().hydrate();
    useSettings
      .getState()
      .hydrate()
      .then(() => jobsRepo.prune(Date.now()))
      .catch((error: unknown) => console.warn('Could not prune old jobs.', error));
  }, []);

  return (
    <ThemeProvider mode={theme}>
      <Toasts>
        <HydrationGate />
      </Toasts>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
