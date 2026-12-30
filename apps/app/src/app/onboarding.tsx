import {
  BottomBar,
  Button,
  Card,
  ListRow,
  layout,
  radii,
  Screen,
  SERVICE_META,
  space,
  Text,
  useBreakpoint,
  useTheme,
} from '@playlister/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Mark } from '../components/brand/Mark';
import { ALL_PROVIDERS, SERVICE_AVAILABLE, toServiceId } from '../lib/services';
import { useSettings } from '../state/settings';

const WIDE_CARD_MAX_WIDTH = 560;

const STEPS = [
  'Connect where your music lives',
  'Pick a playlist',
  "Review the few tracks we weren't sure about",
];

const SERVICES = ALL_PROVIDERS.filter((id) => SERVICE_AVAILABLE[id]).map(
  (id) => SERVICE_META[toServiceId(id)].name,
);
const SERVICE_LIST =
  SERVICES.length > 1
    ? `${SERVICES.slice(0, -1).join(', ')} or ${SERVICES.at(-1)}`
    : SERVICES.join('');

export default function OnboardingScreen() {
  const router = useRouter();
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';
  const insets = useSafeAreaInsets();
  const [buttonsHeight, setButtonsHeight] = useState(0);

  function leave(to: '/' | '/settings/connections') {
    useSettings
      .getState()
      .update({ onboardingDismissed: true })
      .catch((error: unknown) => console.warn('Could not save the settings.', error));
    router.replace(to);
  }

  const connect = (
    <Button
      label="Connect a service"
      fullWidth={!wide}
      onPress={() => leave('/settings/connections')}
    />
  );
  const look = (
    <Button
      label="Look around first"
      variant="ghost"
      fullWidth={!wide}
      onPress={() => leave('/')}
    />
  );

  if (wide) {
    return (
      <Screen title="Welcome" header={false} scroll={false}>
        <ScrollView contentContainerStyle={styles.centered}>
          <View style={styles.card}>
            <Card padding="xl">
              <Intro />
              <BottomBar>
                {look}
                {connect}
              </BottomBar>
            </Card>
          </View>
        </ScrollView>
      </Screen>
    );
  }

  // The stacked buttons make the bar taller than the one button row `Screen` leaves room for.
  const barHeight = buttonsHeight + 2 * space.lg + insets.bottom;

  return (
    <Screen
      title="Welcome"
      header={false}
      bottomBar={
        <BottomBar>
          {/* One column: side by side, the labels would not fit on a small phone. */}
          <View
            style={styles.buttons}
            onLayout={(e) => setButtonsHeight(e.nativeEvent.layout.height)}
          >
            {connect}
            {look}
          </View>
        </BottomBar>
      }
    >
      <Intro />
      <View style={{ height: Math.max(0, barHeight - layout.bottomBarHeight) }} />
    </Screen>
  );
}

function Intro() {
  const { colors } = useTheme();

  return (
    <View style={styles.intro}>
      <Mark wordmark />
      <Text variant="display" accessibilityRole="header">
        Move your playlists between services.
      </Text>
      <Text variant="callout" color="textMuted">
        {`Copy from ${SERVICE_LIST}. Already copied? We'll just add what's new.`}
      </Text>
      <Card padding="none">
        {STEPS.map((step, index) => (
          <ListRow
            key={step}
            title={step}
            titleLines={4}
            leading={
              <View style={[styles.number, { backgroundColor: colors.primarySoft }]}>
                <Text variant="bodyStrong" color="onPrimarySoft">
                  {String(index + 1)}
                </Text>
              </View>
            }
          />
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: { flexGrow: 1, justifyContent: 'center' },
  card: { width: '100%', maxWidth: WIDE_CARD_MAX_WIDTH, alignSelf: 'center' },
  intro: { gap: space.lg },
  buttons: { gap: space.sm },
  number: {
    minWidth: space.xxl,
    minHeight: space.xxl,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
