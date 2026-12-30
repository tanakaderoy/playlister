import type { ReactNode } from 'react';
import { Platform, Text as RNText, type StyleProp, StyleSheet, type TextStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { type ColorTokens, fontFamily, type TypographyVariant, typography } from '../../tokens';

export interface TextProps {
  variant?: TypographyVariant;
  color?: Exclude<keyof ColorTokens, 'service'>;
  numeric?: boolean;
  numberOfLines?: number;
  selectable?: boolean;
  align?: 'left' | 'center' | 'right';
  children: ReactNode;
  accessibilityRole?: 'header' | 'text';
  testID?: string;
  style?: StyleProp<TextStyle>;
}

export function Text({
  variant = 'body',
  color = 'text',
  numeric = false,
  align,
  style,
  ...rest
}: TextProps) {
  const { colors } = useTheme();

  return (
    <RNText
      {...rest}
      style={[
        typography[variant],
        { fontFamily, color: colors[color], textAlign: align },
        numeric && styles.numeric,
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  numeric: {
    fontVariant: ['tabular-nums'],
    // `fontVariantNumeric` is a web-only CSS property, so React Native's types omit it.
    ...(Platform.select({ web: { fontVariantNumeric: 'tabular-nums' } }) as TextStyle | undefined),
  },
});
