import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useReducedMotion } from '../../theme/useReducedMotion';
import { duration, easing, radii, space } from '../../tokens';

export interface ProgressBarProps {
  value: number; // 0–1; ignored when indeterminate
  indeterminate?: boolean;
  tone?: 'primary' | 'warning' | 'success'; // warning = paused, success = done
  size?: 'sm' | 'md'; // height 4 / 8
  accessibilityLabel: string;
  testID?: string;
}

const INDETERMINATE_FRACTION = 0.3;
const INDETERMINATE_MS = 1200;

/** Never goes backwards while mounted. Give it a new `key` to start a new session. */
export function ProgressBar({
  value,
  indeterminate = false,
  tone = 'primary',
  size = 'md',
  accessibilityLabel,
  testID,
}: ProgressBarProps) {
  const { colors } = useTheme();
  const max = useRef(0);
  if (!indeterminate) max.current = Math.max(max.current, Math.min(value, 1) || 0);
  const now = indeterminate ? undefined : Math.round(max.current * 100);
  const color = colors[tone];

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now }}
      // react-native-web reads these, not `accessibilityValue`.
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={now}
      testID={testID}
      style={[
        styles.track,
        size === 'sm' ? styles.sm : styles.md,
        { backgroundColor: colors.surfaceSunken },
      ]}
    >
      {indeterminate ? (
        <IndeterminateFill color={color} />
      ) : (
        <DeterminateFill color={color} value={max.current} />
      )}
    </View>
  );
}

function DeterminateFill({ color, value }: { color: string; value: number }) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(value));

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: value,
      // Reduced motion jumps straight to the new width.
      duration: reduced ? 0 : duration.progress,
      easing: Easing.bezier(...easing.standard),
      useNativeDriver: false, // width can't run on the native driver
    });
    animation.start();
    return () => animation.stop();
  }, [progress, value, reduced]);

  const width = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  return <Animated.View style={[styles.fill, { width, backgroundColor: color }]} />;
}

function IndeterminateFill({ color }: { color: string }) {
  const reduced = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const [phase] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.timing(phase, {
        toValue: 1,
        duration: INDETERMINATE_MS,
        easing: Easing.bezier(...easing.linear),
        useNativeDriver: Platform.OS !== 'web',
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      phase.setValue(0);
    };
  }, [phase, reduced]);

  const fillWidth = trackWidth * INDETERMINATE_FRACTION;
  const translateX = phase.interpolate({
    inputRange: [0, 1],
    outputRange: [-fillWidth, trackWidth],
  });

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
    >
      {reduced ? (
        <View key="static" style={[styles.fill, styles.static, { backgroundColor: color }]} />
      ) : (
        <Animated.View
          key="moving"
          style={[
            styles.fill,
            { width: fillWidth, backgroundColor: color, transform: [{ translateX }] },
          ]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { alignSelf: 'stretch', overflow: 'hidden', borderRadius: radii.pill },
  sm: { height: space.xs },
  md: { height: space.sm },
  fill: { height: '100%', borderRadius: radii.pill },
  static: { width: `${INDETERMINATE_FRACTION * 100}%`, opacity: 0.5 },
});
