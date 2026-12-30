import { type ComponentRef, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeProvider';
import { motionDuration, useReducedMotion } from '../../theme/useReducedMotion';
import { easing, radii, shadow, space } from '../../tokens';
import { Text } from '../Text';

export interface OverlayProps {
  visible: boolean;
  /** Called by the scrim, Esc (web) and Android back, unless `dismissible` is false. */
  onClose: () => void;
  dismissible?: boolean;
  /** 'bottom' is a sheet that slides up; 'center' is a modal that scales in. */
  placement: 'bottom' | 'center';
  title: string;
  /** Rendered above the title area, e.g. the grab handle. */
  handle?: ReactNode;
  /** Rendered to the right of the title, e.g. the close button. */
  headerAction?: ReactNode;
  headerStyle?: ViewStyle;
  panelStyle: ViewStyle;
  children: ReactNode;
  testID?: string;
}

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** Keeps Tab and Shift+Tab inside `panel`. */
function cycleFocus(event: KeyboardEvent, panel: HTMLElement) {
  if (event.key !== 'Tab') return;
  event.preventDefault();
  const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (item) =>
      !item.matches(':disabled, [aria-disabled="true"]') && item.getClientRects().length > 0,
  );
  const index = items.indexOf(document.activeElement as HTMLElement);
  const next = event.shiftKey
    ? index <= 0
      ? items.length - 1
      : index - 1
    : (index + 1) % items.length;
  items[next]?.focus();
}

/** The shared shell of Sheet and ConfirmDialog: scrim, motion, dismissal and focus. */
export function Overlay({
  visible,
  onClose,
  dismissible = true,
  placement,
  title,
  handle,
  headerAction,
  headerStyle,
  panelStyle,
  children,
  testID,
}: OverlayProps) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const titleId = useId();

  // The Modal stays mounted after `visible` turns false until the exit motion ends.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  const [progress] = useState(() => new Animated.Value(0));
  const [panelHeight, setPanelHeight] = useState(0);
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const panelRef = useRef<ComponentRef<typeof View>>(null);
  const titleRef = useRef<ComponentRef<typeof View>>(null);

  // A sheet slides by its own height, so it waits to be measured before entering.
  const ready = placement === 'center' || panelHeight > 0;
  const ms = motionDuration(placement === 'bottom' && visible ? 'slow' : 'base', reduced);

  useEffect(() => {
    if (!mounted || (visible && !ready)) return;
    const toValue = visible ? 1 : 0;
    if (ms === 0) {
      progress.setValue(toValue);
      if (!visible) setMounted(false);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue,
      duration: ms,
      easing: visible ? Easing.bezier(...easing.decelerate) : Easing.bezier(...easing.accelerate),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => animation.stop();
  }, [progress, mounted, visible, ready, ms]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !mounted) return;
    // react-native-web renders Views as DOM elements. The Modal mounts its content in this
    // same commit, so the refs are set.
    const root = rootRef.current as unknown as HTMLElement | null;
    const panel = panelRef.current as unknown as HTMLElement | null;
    if (!root || !panel) return;
    const onKeyDown = (event: KeyboardEvent) => cycleFocus(event, panel);
    root.addEventListener('keydown', onKeyDown);
    return () => root.removeEventListener('keydown', onKeyDown);
  }, [mounted]);

  if (!mounted) return null;

  // Esc and Android back both arrive here; react-native-web's Modal handles the key.
  const requestClose = () => {
    if (visible && dismissible) onClose();
  };

  // Runs after react-native-web has noted which element to give focus back to on close.
  const focusTitle = () => {
    const node = titleRef.current;
    if (!node) return;
    if (Platform.OS === 'web') node.focus();
    else AccessibilityInfo.sendAccessibilityEvent(node, 'focus');
  };

  const motion =
    placement === 'bottom'
      ? {
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [panelHeight || windowHeight, 0],
              }),
            },
          ],
        }
      : {
          opacity: progress,
          transform: [
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) },
          ],
        };

  return (
    <Modal
      visible
      transparent
      animationType="none"
      // Android: draw behind the system bars, so the scrim covers them and `insets` applies.
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={requestClose}
      onShow={focusTitle}
      // react-native-web puts these on its own role="dialog" aria-modal element.
      {...(Platform.OS === 'web' && { 'aria-labelledby': titleId })}
    >
      <View
        ref={rootRef}
        style={[
          styles.root,
          placement === 'bottom' ? styles.bottom : styles.center,
          !visible && styles.inert,
        ]}
      >
        <Animated.View
          style={[styles.fill, { backgroundColor: theme.colors.scrim, opacity: progress }]}
        >
          {/* Pointer only: keyboard and screen reader users have Esc, back and the buttons. */}
          <Pressable
            testID={testID ? `${testID}-scrim` : undefined}
            onPress={requestClose}
            accessible={false}
            importantForAccessibility="no"
            aria-hidden
            tabIndex={-1}
            style={[styles.fill, styles.scrimPress]}
          />
        </Animated.View>
        <Animated.View
          ref={panelRef}
          testID={testID}
          accessibilityViewIsModal
          onLayout={(event: LayoutChangeEvent) => setPanelHeight(event.nativeEvent.layout.height)}
          style={[
            {
              backgroundColor:
                theme.name === 'dark' ? theme.colors.surfaceRaised : theme.colors.surface,
            },
            shadow(3, theme.name),
            placement === 'bottom'
              ? [styles.sheet, { paddingBottom: insets.bottom }]
              : styles.modal,
            panelStyle,
            motion,
          ]}
        >
          {handle}
          <View style={[styles.header, headerStyle]}>
            <View
              ref={titleRef}
              nativeID={titleId}
              accessible
              accessibilityRole="header"
              tabIndex={-1}
              style={[styles.title, webNoOutline]}
            >
              <Text variant="headline">{title}</Text>
            </View>
            {headerAction}
          </View>
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

// The title takes focus only so screen readers start there; it can't be operated.
const webNoOutline = Platform.select({
  web: { outlineStyle: 'solid', outlineWidth: 0 },
}) as ViewStyle | undefined;

const styles = StyleSheet.create({
  root: { flex: 1 },
  bottom: { justifyContent: 'flex-end' },
  center: { justifyContent: 'center', alignItems: 'center', padding: space.lg },
  inert: { pointerEvents: 'none' },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  // react-native-web gives pressables a pointer cursor.
  scrimPress: Platform.select({ web: { cursor: 'auto' }, default: {} }) as ViewStyle,
  sheet: { borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl },
  modal: { borderRadius: radii.xl },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { flex: 1 },
});
