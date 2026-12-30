import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import { interactionStyle } from '../../theme/pressable';
import { useTheme } from '../../theme/ThemeProvider';
import { useBreakpoint } from '../../theme/useBreakpoint';
import { motionDuration, useReducedMotion } from '../../theme/useReducedMotion';
import { easing, layout, radii, shadow, space } from '../../tokens';
import { Text } from '../Text';

export interface SegmentedControlProps<T extends string> {
  options: { value: T; label: string; count?: number }[]; // 2–4 options
  value: T;
  onChange: (v: T) => void;
  accessibilityLabel: string;
  fullWidth?: boolean; // default true on < md
  testID?: string;
}

type KeyEvent = { key: string; preventDefault: () => void };

const TRACK_HEIGHT = 40;
/** Transparent area above and below the track that brings each segment to the 48 touch target. */
const TOUCH_OVERHANG = (layout.minTouchTarget - TRACK_HEIGHT) / 2;
const TRACK_INSET = layout.borderWidth + space.xxs;

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  fullWidth,
  testID,
}: SegmentedControlProps<T>) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const breakpoint = useBreakpoint();
  const stretch = fullWidth ?? breakpoint === 'sm';
  const selectedIndex = options.findIndex((option) => option.value === value);

  // Stretched segments differ in width: each gets what its label needs and a share of the rest.
  const [widths, setWidths] = useState<Partial<Record<T, number>>>({});
  const segmentWidth = widths[value] ?? 0;
  // Summed, because react-native-web reports no layout when a segment only moves.
  const offset = options
    .slice(0, Math.max(selectedIndex, 0))
    .reduce((sum, option) => sum + (widths[option.value] ?? 0), 0);
  const [labelWidths, setLabelWidths] = useState<Partial<Record<T, number>>>({});
  // Content-sized controls still give every segment the width of the widest label.
  const widestLabel = Math.ceil(Math.max(0, ...options.map((o) => labelWidths[o.value] ?? 0)));
  const contentWidth = widestLabel > 0 ? widestLabel + space.lg * 2 : undefined;

  const [translateX] = useState(() => new Animated.Value(0));
  const shownIndex = useRef(selectedIndex);
  const segments = useRef<(ComponentRef<typeof View> | null)[]>([]);
  const slideMs = motionDuration('base', reduced);

  useEffect(() => {
    const toValue = offset;
    // Slide when the selection changes; jump when only the layout does.
    if (shownIndex.current === selectedIndex) {
      translateX.setValue(toValue);
      return;
    }
    shownIndex.current = selectedIndex;
    const animation = Animated.timing(translateX, {
      toValue,
      duration: slideMs,
      easing: Easing.bezier(...easing.standard),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [translateX, selectedIndex, offset, slideMs]);

  const handleKey = (key: string): boolean => {
    const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
    if (step === 0 || selectedIndex < 0) return false;
    const next = (selectedIndex + step + options.length) % options.length;
    const option = options[next];
    if (!option) return false;
    onChange(option.value);
    segments.current[next]?.focus();
    return true;
  };

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={[styles.root, stretch ? styles.stretch : styles.hug]}
    >
      {/* The thumb is nested so that its Android elevation can't lift it above the labels. */}
      <View
        collapsable={false}
        style={[
          styles.track,
          { backgroundColor: theme.colors.surfaceSunken, borderColor: theme.colors.border },
        ]}
      >
        {selectedIndex >= 0 && segmentWidth > 0 ? (
          <Animated.View
            style={[
              styles.thumb,
              shadow(1, theme.name),
              {
                width: segmentWidth,
                backgroundColor:
                  theme.name === 'dark' ? theme.colors.surfaceRaised : theme.colors.surface,
                transform: [{ translateX }],
              },
            ]}
          />
        ) : null}
      </View>

      {options.map((option, index) => {
        const selected = index === selectedIndex;
        const color = selected ? 'text' : 'textMuted';

        return (
          <Pressable
            key={option.value}
            ref={(node) => {
              segments.current[index] = node;
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            aria-selected={selected}
            onPress={() => onChange(option.value)}
            onLayout={(event) => {
              const { width } = event.nativeEvent.layout;
              setWidths((known) => ({ ...known, [option.value]: width }));
            }}
            {...(Platform.OS === 'web' && {
              onKeyDown: (event: object) => {
                // react-native-web passes the DOM event, which React Native's types don't describe.
                const { key, preventDefault } = event as KeyEvent;
                // It also only maps Space to a press for some roles, not tabs.
                if (key === ' ') onChange(option.value);
                else if (!handleKey(key)) return;
                preventDefault.call(event);
              },
            })}
            style={[styles.segment, stretch ? styles.share : { width: contentWidth }, webNoOutline]}
          >
            {(state) => (
              <View
                style={[styles.segmentFace, interactionStyle(state, theme, { radius: radii.pill })]}
              >
                <View
                  onLayout={(event) => {
                    const { width } = event.nativeEvent.layout;
                    setLabelWidths((widths) => ({ ...widths, [option.value]: width }));
                  }}
                >
                  <Text
                    variant="subhead"
                    color={color}
                    numberOfLines={1}
                    style={selected && styles.selectedLabel}
                  >
                    {option.label}
                    {option.count !== undefined ? (
                      <Text variant="caption" color={color} numeric>
                        {` · ${option.count}`}
                      </Text>
                    ) : null}
                  </Text>
                </View>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

// The focus ring is drawn on the segment face, so drop the browser's outline around the touch area.
const webNoOutline = Platform.select({
  web: { outlineStyle: 'solid', outlineWidth: 0 },
}) as ViewStyle | undefined;

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    height: layout.minTouchTarget,
    // Lay out as 40 tall while keeping a 48 tall touch area.
    marginVertical: -TOUCH_OVERHANG,
    paddingHorizontal: TRACK_INSET,
  },
  stretch: { alignSelf: 'stretch' },
  hug: { alignSelf: 'flex-start' },
  track: {
    position: 'absolute',
    top: TOUCH_OVERHANG,
    bottom: TOUCH_OVERHANG,
    left: 0,
    right: 0,
    borderWidth: layout.borderWidth,
    borderRadius: radii.pill,
  },
  thumb: {
    position: 'absolute',
    top: space.xxs,
    bottom: space.xxs,
    left: space.xxs,
    borderRadius: radii.pill,
  },
  segment: { paddingVertical: TOUCH_OVERHANG + TRACK_INSET },
  share: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 0 },
  segmentFace: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  selectedLabel: { fontWeight: '600' },
});
