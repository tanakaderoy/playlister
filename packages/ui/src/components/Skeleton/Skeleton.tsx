import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useReducedMotion } from '../../theme/useReducedMotion';
import { easing, layout, radii, space } from '../../tokens';

export interface SkeletonProps {
  width: number | `${number}%`;
  height: number;
  radius?: keyof typeof radii;
}

const PULSE_MS = 1200;
const PULSE_MIN_OPACITY = 0.55;

export function Skeleton({ width, height, radius = 'sm' }: SkeletonProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reduced) return;
    const step = (toValue: number) =>
      Animated.timing(pulse, {
        toValue,
        duration: PULSE_MS / 2,
        easing: Easing.bezier(...easing.standard),
        useNativeDriver: Platform.OS !== 'web',
      });
    const loop = Animated.loop(Animated.sequence([step(PULSE_MIN_OPACITY), step(1)]));
    loop.start();
    return () => {
      loop.stop();
      pulse.setValue(1);
    };
  }, [pulse, reduced]);

  const block = {
    width,
    height,
    borderRadius: radii[radius],
    backgroundColor: colors.surfaceSunken,
  };

  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* A plain View when static, so no animated opacity can linger on it. */}
      {reduced ? (
        <View key="static" style={block} />
      ) : (
        <Animated.View key="pulse" style={[block, { opacity: pulse }]} />
      )}
    </View>
  );
}

const ROWS = {
  playlist: { square: layout.artwork.md, squareRadius: 'md', bars: ['60%', '35%'] },
  track: { square: layout.artwork.sm, squareRadius: 'sm', bars: ['70%', '40%'] },
} as const;

const BAR_HEIGHTS = [14, 12] as const;
const CARD_HEIGHT = 120;

export function SkeletonRow({ variant }: { variant: 'playlist' | 'track' | 'card' }) {
  return (
    <View
      accessible
      accessibilityLabel="Loading"
      accessibilityState={{ busy: true }}
      aria-busy
      style={{ alignSelf: 'stretch' }}
    >
      {variant === 'card' ? (
        <Skeleton width="100%" height={CARD_HEIGHT} radius="lg" />
      ) : (
        <MediaRow {...ROWS[variant]} />
      )}
    </View>
  );
}

function MediaRow({ square, squareRadius, bars }: (typeof ROWS)[keyof typeof ROWS]) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
      }}
    >
      <Skeleton width={square} height={square} radius={squareRadius} />
      {/* Percentage widths are relative to this column. The blocks' wrappers stretch to it. */}
      <View style={{ flex: 1, gap: space.sm }}>
        <Skeleton width={bars[0]} height={BAR_HEIGHTS[0]} />
        <Skeleton width={bars[1]} height={BAR_HEIGHTS[1]} />
      </View>
    </View>
  );
}
