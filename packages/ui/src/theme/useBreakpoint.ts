import { useWindowDimensions } from 'react-native';
import { breakpoints, layout } from '../tokens';

export type Breakpoint = keyof typeof breakpoints;

export function useBreakpoint(): Breakpoint {
  const { width } = useWindowDimensions();
  if (width >= breakpoints.xl) return 'xl';
  if (width >= breakpoints.lg) return 'lg';
  if (width >= breakpoints.md) return 'md';
  return 'sm';
}

export function useScreenPaddingX() {
  const bp = useBreakpoint();
  return layout.screenPaddingX[bp === 'xl' ? 'lg' : bp];
}
