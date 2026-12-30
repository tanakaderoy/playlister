import { Feather } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { useTheme } from '../../theme/ThemeProvider';
import type { ColorTokens } from '../../tokens';

export type FeatherName = ComponentProps<typeof Feather>['name'];

export interface IconProps {
  name: FeatherName;
  size?: 16 | 20 | 24 | 40;
  color?: Exclude<keyof ColorTokens, 'service'>;
}

/** Decorative: the wrapping control supplies the accessible label. */
export function Icon({ name, size = 20, color = 'text' }: IconProps) {
  const { colors } = useTheme();

  return (
    <Feather
      name={name}
      size={size}
      color={colors[color]}
      accessibilityElementsHidden
      importantForAccessibility="no"
      aria-hidden
    />
  );
}
