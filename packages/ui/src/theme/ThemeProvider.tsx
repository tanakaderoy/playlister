import { createContext, type JSX, type ReactNode, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { type ColorTokens, colors, type ThemeName } from '../tokens';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface Theme {
  name: ThemeName;
  colors: ColorTokens;
}

const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({
  mode,
  children,
}: {
  mode: ThemeMode;
  children: ReactNode;
}): JSX.Element {
  const scheme = useColorScheme();
  const name: ThemeName = mode === 'system' ? (scheme === 'dark' ? 'dark' : 'light') : mode;
  const theme = useMemo<Theme>(() => ({ name, colors: colors[name] }), [name]);

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) {
    throw new Error('useTheme() must be used inside a <ThemeProvider>.');
  }
  return theme;
}
