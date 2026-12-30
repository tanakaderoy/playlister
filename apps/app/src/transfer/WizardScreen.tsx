import { ConfirmDialog, ProgressBar, Screen, space, Text } from '@playlister/ui';
import { type Href, useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { OfflineBanner } from '../components/OfflineBanner';
import { SERVICE_AVAILABLE } from '../lib/services';
import { type TransferDraft, useTransferDraft } from './draft';

type Step = 1 | 2 | 3 | 4 | 5;

/** The screen of the first earlier step whose choice is missing, if any. */
function firstMissing(draft: TransferDraft, step: Step) {
  const { sourceProvider, sourcePlaylist, targetProvider, destination } = draft;
  if (step > 1 && (!sourceProvider || !SERVICE_AVAILABLE[sourceProvider])) return '/transfer';
  if (step > 2 && !sourcePlaylist) return '/transfer/playlist';
  if (step > 3 && !targetProvider) return '/transfer/target';
  if (step > 4 && !destination) return '/transfer/destination';
  return undefined;
}

export interface WizardScreenProps {
  step: Step;
  title: string;
  children: ReactNode;
  bottomBar?: ReactNode;
  scroll?: boolean;
  /** Once set, the wizard closes for good and this screen takes its place. */
  openAfterClose?: Href;
}

export function WizardScreen({
  step,
  title,
  children,
  bottomBar,
  scroll,
  openAfterClose,
}: WizardScreenProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const { draft, reset } = useTransferDraft();
  const [confirming, setConfirming] = useState(false);
  const missing = firstMissing(draft, step);
  const closing = useRef(false);

  // Only the screen in front redirects, so a screen underneath never takes over navigation.
  useFocusEffect(
    useCallback(() => {
      // Cancelling empties the draft while this screen is still in front.
      if (missing && !closing.current) router.replace(missing);
    }, [missing, router]),
  );

  const onBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const close = useCallback(
    (next?: Href) => {
      closing.current = true;
      setConfirming(false);
      // `router.dismissAll()` would only return to step 1 of the wizard's own stack, so pop the
      // stack that holds the wizard.
      const parent = navigation.getParent();
      const stack = parent?.getState();
      const first = stack?.routes[0];
      if (parent && first && first.name !== 'transfer') {
        // Without a target the wizard's own stack, being focused, would handle this.
        parent.dispatch({ type: 'POP_TO_TOP', target: stack.key });
        if (next) router.push(next);
      } else {
        // The wizard is at the bottom of the stack, so it is replaced instead of popped.
        if (next && parent && stack && stack.routes.length > 1) {
          parent.dispatch({ type: 'POP_TO_TOP', target: stack.key });
        }
        router.replace(next ?? '/');
      }
      reset();
    },
    [navigation, router, reset],
  );

  useEffect(() => {
    if (openAfterClose && !closing.current) close(openAfterClose);
  }, [openAfterClose, close]);

  return (
    <Screen
      title="New transfer"
      header={{
        title: 'New transfer',
        subtitle: `Step ${step} of 5`,
        back: true,
        onBack,
        actions: [
          {
            icon: 'x',
            accessibilityLabel: 'Cancel',
            onPress: () => (draft.sourcePlaylist ? setConfirming(true) : close()),
          },
        ],
      }}
      width="content"
      banner={<OfflineBanner />}
      scroll={scroll}
      bottomBar={bottomBar}
    >
      <View style={[styles.content, scroll === false && styles.fill]}>
        <ProgressBar size="sm" value={step / 5} accessibilityLabel="Wizard progress" />
        <Text variant="title1" accessibilityRole="header">
          {title}
        </Text>
        {children}
      </View>
      <ConfirmDialog
        visible={confirming}
        title="Cancel this transfer?"
        body="Nothing has been copied yet."
        confirmLabel="Cancel transfer"
        cancelLabel="Keep going"
        destructive
        onConfirm={() => close()}
        onCancel={() => setConfirming(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.lg },
  fill: { flex: 1, minHeight: 0 },
});
