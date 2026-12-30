import { getJobProgress, type SyncJob } from '@playlister/core';
import {
  colors,
  layout,
  ScreenFocusContext,
  ThemeProvider,
  ToastProvider,
  useBreakpoint,
  useTheme,
  useToast,
} from '@playlister/ui';
import { Stack, useIsFocused, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { type ReactNode, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ErrorDetailsSheet } from '../components/errors/ErrorDetailsSheet';
import { useFirstRunRedirect } from '../components/nav/useFirstRunRedirect';
import { reloadWhenCleared } from '../lib/clearAllData';
import { useConnections } from '../state/connections';
import { useSettings } from '../state/settings';
import { jobsRepo } from '../storage';
import { startRunner } from '../sync/runner';

/** "Picked up where you left off · 420 of 812 done" (design: screens §5). */
function resumedMessage(job: SyncJob): string {
  const { writing, matching } = getJobProgress(job).phases;
  const { done, total } = writing.total ? writing : matching;
  const message = 'Picked up where you left off';
  return total ? `${message} · ${done} of ${total} done` : message;
}

/** Resumes interrupted transfers once the app is ready for them. */
function ResumeJobs() {
  const hydrated = useSettings((state) => state.hydrated);
  // The sign-in popup loads the whole app and closes within moments, so it must not take on a job.
  const signingIn = usePathname().startsWith('/oauth/');
  const toast = useToast();

  useEffect(() => {
    if (!hydrated || signingIn) return;
    useConnections
      .getState()
      .hydrate()
      .then(startRunner)
      .then(({ resumed }) => {
        for (const job of resumed) toast.show({ message: resumedMessage(job) });
      })
      .catch((error: unknown) => console.warn('Could not resume transfers.', error));
  }, [hydrated, signingIn, toast]);

  return null;
}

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
        {/* It replaces the start screen, so there is nothing to animate from. */}
        <Stack.Screen name="onboarding" options={{ animation: 'none' }} />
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
  const redirecting = useFirstRunRedirect(hydrated);

  if (!hydrated) return <View style={[styles.fill, { backgroundColor: colors.bg }]} />;
  return (
    <View style={styles.fill}>
      <RootStack />
      {/* Covers the start screen until it is known that it stays, so it never flashes. */}
      {redirecting ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]} />
      ) : null}
    </View>
  );
}

/** Keeps toasts clear of the bottom bars on small screens and of the sidebar on wide ones. */
function Toasts({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';
  return (
    <ToastProvider
      // Room for the tab bar. A taller sticky bar measures itself.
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

  useEffect(() => reloadWhenCleared(), []);

  return (
    <ThemeProvider mode={theme}>
      {/* Lets a bar on a screen that is underneath leave the toasts alone. */}
      <ScreenFocusContext.Provider value={useIsFocused}>
        <Toasts>
          <ResumeJobs />
          <HydrationGate />
          <ErrorDetailsSheet />
        </Toasts>
      </ScreenFocusContext.Provider>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
