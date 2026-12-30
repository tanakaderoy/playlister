import { safeReturnTo } from '@playlister/core';
import { space, Text, useTheme } from '@playlister/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

// In the sign-in popup this hands the redirect URL to the window that opened it.
const session = WebBrowser.maybeCompleteAuthSession();
const onWeb = Platform.OS === 'web' && typeof window !== 'undefined';

const STRIP_DELAY_MS = 100;
/** A popup is closed by its opener well within this; if it is still here, nothing is listening. */
const POPUP_TIMEOUT_MS = 5000;

export default function SpotifyRedirectScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();

  // The redirect URL has been handed over by now: keep the code and state out of the address bar and
  // history. Deferred, because expo-router writes the URL back while it is mounting.
  useEffect(() => {
    if (!onWeb) return;
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      for (const name of ['code', 'state', 'error']) url.searchParams.delete(name);
      window.history.replaceState(window.history.state, '', url);
    }, STRIP_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const popup = onWeb && session.type === 'success' && !!window.opener;
    const timer = setTimeout(
      () => router.replace(safeReturnTo(returnTo, '/settings/connections') as '/'),
      popup ? POPUP_TIMEOUT_MS : 300,
    );
    return () => clearTimeout(timer);
  }, [router, returnTo]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ActivityIndicator color={colors.primary} />
      <Text variant="callout">Finishing sign-in…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md },
});
