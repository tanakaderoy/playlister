import { useTheme } from '@playlister/ui';

/** Themed colors for the stacks that keep the navigator's header. */
export function useStackHeaderOptions() {
  const { colors } = useTheme();

  return {
    headerStyle: { backgroundColor: colors.surface },
    headerTintColor: colors.text,
    // The default header border ignores the theme.
    headerShadowVisible: false,
    contentStyle: { backgroundColor: colors.bg },
  };
}
