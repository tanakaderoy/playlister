import {
  type ComponentRef,
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useBreakpoint } from '../../theme/useBreakpoint';
import { motionDuration, useReducedMotion } from '../../theme/useReducedMotion';
import { easing, layout, radii, shadow, space } from '../../tokens';
import { Icon } from '../Icon';
import { androidRipple, PressOverlay, pressableLayers, rippleClip } from '../internal/pressable';
import { type ToastClearance, ToastClearanceContext } from '../internal/toastClearance';
import { Text } from '../Text';

export interface ToastOptions {
  message: string; // ≤ 60 chars
  tone?: 'neutral' | 'success' | 'danger';
  action?: { label: string; onPress: () => void }; // e.g. "Undo"
  durationMs?: number; // default 4000; 6000 when action present
}

export interface ToastApi {
  show: (options: ToastOptions) => void;
}

export interface ToastProviderProps {
  children: ReactNode;
  /** Safe-area bottom, plus a tab bar. A `BottomBar` that reaches higher is measured. Default 0. */
  bottomInset?: number;
  /** Width of a sidebar at ≥ lg, so toasts sit in the content area. Ignored below lg. Default 0. */
  leftInset?: number;
}

interface ActiveToast extends ToastOptions {
  id: number;
  leaving: boolean;
}

const MAX_WIDTH = 480;
const SLIDE_DISTANCE = 16;
/** A screen that is sliding in has not reached its place when it first lays out. */
const SETTLED_AFTER_MS = 400;
const TONE_ICON = { success: 'check-circle', danger: 'alert-triangle' } as const;

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) {
    throw new Error('useToast() must be used inside a <ToastProvider>.');
  }
  return api;
}

export function ToastProvider({ children, bottomInset = 0, leftInset = 0 }: ToastProviderProps) {
  const breakpoint = useBreakpoint();
  // Read here, not in the toast, so the preference is already known when a toast appears.
  const reduced = useReducedMotion();
  const wide = breakpoint === 'lg' || breakpoint === 'xl';
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const nextId = useRef(0);
  const { anchor, clearance, registry } = useBarClearance(toast?.id);

  const api = useMemo<ToastApi>(
    () => ({
      show: (options) => {
        nextId.current += 1;
        setToast({ ...options, id: nextId.current, leaving: false });
        if (Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(options.message);
      },
    }),
    [],
  );

  const id = toast?.id;
  const lifetime = toast ? (toast.durationMs ?? (toast.action ? 6000 : 4000)) : 0;

  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(() => {
      setToast((current) => (current?.id === id ? { ...current, leaving: true } : current));
    }, lifetime);
    return () => clearTimeout(timer);
  }, [id, lifetime]);

  const view = toast ? (
    <ToastView
      key={toast.id}
      toast={toast}
      reduced={reduced}
      onDismiss={() => setToast((current) => current && { ...current, leaving: true })}
      onExited={() => setToast((current) => (current?.id === toast.id ? null : current))}
    />
  ) : null;
  const danger = toast?.tone === 'danger';

  return (
    <ToastContext.Provider value={api}>
      <ToastClearanceContext.Provider value={registry}>{children}</ToastClearanceContext.Provider>
      {/* Marks the bottom edge that the bars are measured against. */}
      <View ref={anchor} collapsable={false} style={styles.anchor} />
      <View
        style={[
          styles.region,
          {
            bottom: space.lg + Math.max(bottomInset, clearance),
            left: wide ? leftInset : 0,
            alignItems: wide ? 'flex-start' : 'center',
          },
        ]}
      >
        {/* Both live regions stay mounted: screen readers miss text in a region that is new. */}
        <View role="status" aria-live="polite" style={styles.live}>
          {danger ? null : view}
        </View>
        <View role="alert" aria-live="assertive" style={styles.live}>
          {danger ? view : null}
        </View>
      </View>
    </ToastContext.Provider>
  );
}

/** How far up from the bottom the registered bars reach. Measured while a toast is shown. */
function useBarClearance(toastId: number | undefined) {
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const bars = useRef(new Set<RefObject<ComponentRef<typeof View> | null>>());
  const [clearance, setClearance] = useState(0);
  const [changes, setChanges] = useState(0);

  const registry = useMemo<ToastClearance>(() => {
    const measure = () => setChanges((count) => count + 1);
    return {
      add(bar) {
        bars.current.add(bar);
        measure();
        return () => {
          bars.current.delete(bar);
          measure();
        };
      },
      measure,
    };
  }, []);

  const measure = useCallback(() => {
    anchor.current?.measureInWindow((_x, bottom) => {
      const heights = [...bars.current].map(
        (bar) =>
          new Promise<number>((resolve) => {
            if (!bar.current) return resolve(0);
            // A hidden screen's bar has no size.
            bar.current.measureInWindow((_left, top, _width, height) =>
              resolve(height > 0 ? bottom - top : 0),
            );
          }),
      );
      Promise.all(heights).then((all) => setClearance(Math.max(0, ...all)));
    });
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new toast or bar measures again.
  useEffect(() => {
    if (toastId === undefined) return;
    measure();
    const timer = setTimeout(measure, SETTLED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [toastId, changes, measure]);

  return { anchor, clearance, registry };
}

function ToastView({
  toast,
  reduced,
  onDismiss,
  onExited,
}: {
  toast: ActiveToast;
  reduced: boolean;
  onDismiss: () => void;
  onExited: () => void;
}) {
  const theme = useTheme();
  const dark = theme.name === 'dark';
  const labelColor = dark ? 'text' : 'bg';
  const { tone = 'neutral', action, leaving, message } = toast;

  const [progress] = useState(() => new Animated.Value(0));
  const ms = motionDuration(leaving ? 'fast' : 'base', reduced);
  const exited = useRef(onExited);
  exited.current = onExited;

  useEffect(() => {
    const toValue = leaving ? 0 : 1;
    if (ms === 0) {
      progress.setValue(toValue);
      if (leaving) exited.current();
      return;
    }
    const animation = Animated.timing(progress, {
      toValue,
      duration: ms,
      easing: leaving ? Easing.bezier(...easing.accelerate) : Easing.bezier(...easing.decelerate),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start(({ finished }) => {
      if (finished && leaving) exited.current();
    });
    return () => animation.stop();
  }, [progress, leaving, ms]);

  return (
    <Animated.View
      style={[
        styles.toast,
        { backgroundColor: dark ? theme.colors.surfaceRaised : theme.colors.text },
        shadow(2, theme.name),
        {
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [SLIDE_DISTANCE, 0],
              }),
            },
          ],
        },
      ]}
    >
      {tone === 'neutral' ? null : <Icon name={TONE_ICON[tone]} size={20} color={labelColor} />}
      <View style={styles.message}>
        <Text variant="callout" color={labelColor}>
          {message}
        </Text>
      </View>
      {action ? (
        <Pressable
          onPress={
            leaving
              ? undefined
              : () => {
                  onDismiss();
                  action.onPress();
                }
          }
          android_ripple={androidRipple(theme)}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          style={(state) => [
            styles.action,
            pressableLayers(state, theme, { radius: radii.md }).style,
            rippleClip,
          ]}
        >
          {(state) => (
            <>
              <PressOverlay
                color={
                  pressableLayers(state, theme, {
                    radius: radii.md,
                    overlayColor: theme.colors[labelColor],
                  }).overlayColor
                }
                radius={radii.md}
              />
              <Text
                variant="subhead"
                color={dark ? 'primary' : 'primarySoft'}
                style={styles.strong}
              >
                {action.label}
              </Text>
            </>
          )}
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', right: 0, bottom: 0, left: 0, pointerEvents: 'none' },
  region: {
    position: 'absolute',
    right: 0,
    paddingHorizontal: space.lg,
    pointerEvents: 'box-none',
  },
  live: { maxWidth: '100%', pointerEvents: 'box-none' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    maxWidth: MAX_WIDTH,
    minHeight: 48,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radii.lg,
    pointerEvents: 'auto',
  },
  message: { flexShrink: 1 },
  // A 48 tall touch area that doesn't make the toast taller.
  action: {
    minHeight: layout.minTouchTarget,
    minWidth: layout.minTouchTarget,
    marginVertical: -space.md,
    marginRight: -space.sm,
    paddingHorizontal: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  strong: { fontWeight: '600' },
});
