import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useScreenPaddingX } from '../../theme/useBreakpoint';
import { motionDuration, useReducedMotion } from '../../theme/useReducedMotion';
import { easing, layout, space } from '../../tokens';
import type { FeatherName } from '../Icon';
import { IconButton } from '../IconButton';
import { Text } from '../Text';

export interface HeaderProps {
  title: string;
  subtitle?: string; // e.g. "Step 2 of 4"
  back?: boolean | (() => void); // true => onBack()
  /** Used when `back === true`; the app passes `router.back` (ui does not depend on the router). */
  onBack?: () => void;
  actions?: { icon: FeatherName; accessibilityLabel: string; onPress: () => void }[]; // max 2
  large?: boolean; // large title (title1) under the bar on top-level screens
}

/** Scroll distance after which a `large` header's bar title fades in. */
export const LARGE_TITLE_FADE_AT = 40;

export function Header({
  title,
  subtitle,
  back,
  onBack,
  actions,
  large = false,
  scrolled = false,
  scrollY = 0,
}: HeaderProps & { scrolled?: boolean; scrollY?: number }) {
  const { colors } = useTheme();
  const paddingX = useScreenPaddingX();
  const reducedMotion = useReducedMotion();
  const handleBack = typeof back === 'function' ? back : back ? onBack : undefined;
  const titleVisible = !large || scrollY > LARGE_TITLE_FADE_AT;
  const [opacity] = useState(() => new Animated.Value(titleVisible ? 1 : 0));

  useEffect(() => {
    const animation = Animated.timing(opacity, {
      toValue: titleVisible ? 1 : 0,
      duration: motionDuration('fast', reducedMotion),
      easing: Easing.bezier(...easing.standard),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [opacity, titleVisible, reducedMotion]);

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        minHeight: layout.headerHeight,
        paddingHorizontal: paddingX,
        backgroundColor: colors.bg,
        borderBottomWidth: layout.borderWidth,
        borderBottomColor: scrolled ? colors.border : 'transparent',
      }}
    >
      {handleBack ? (
        <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={handleBack} />
      ) : null}
      <Animated.View
        aria-hidden={!titleVisible}
        accessibilityElementsHidden={!titleVisible}
        importantForAccessibility={titleVisible ? 'auto' : 'no-hide-descendants'}
        style={{ flex: 1, opacity }}
      >
        <Text variant="headline" numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" color="textMuted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </Animated.View>
      {actions?.slice(0, 2).map((action) => (
        <IconButton key={action.accessibilityLabel} {...action} />
      ))}
    </View>
  );
}

/** The title block a `large` header renders as the first item of the screen content. */
export function LargeTitle({ title, subtitle }: Pick<HeaderProps, 'title' | 'subtitle'>) {
  return (
    <View style={{ paddingTop: space.xs, paddingBottom: space.lg }}>
      <Text variant="title1" accessibilityRole="header">
        {title}
      </Text>
      {subtitle ? (
        <Text variant="footnote" color="textMuted">
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}
