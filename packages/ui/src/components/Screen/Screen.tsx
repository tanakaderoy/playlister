import {
  type ComponentRef,
  isValidElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeProvider';
import { useBreakpoint, useScreenPaddingX } from '../../theme/useBreakpoint';
import { layout, radii, space } from '../../tokens';
import { BottomBar } from '../BottomBar';
import { Header, type HeaderProps, LARGE_TITLE_FADE_AT, LargeTitle } from '../Header/Header';
import { PressOverlay, pressableLayers } from '../internal/pressable';
import { Text } from '../Text';

export interface ScreenProps {
  title?: string; // passed to Header; also web document title "<title> · Playlister"
  header?: HeaderProps | false; // false => no header (onboarding)
  children: ReactNode;
  scroll?: boolean; // default true (ScrollView); false for FlatList screens
  width?: 'content' | 'wide'; // max width layout.contentMaxWidth (720) or wideMaxWidth (1120)
  banner?: ReactNode; // pinned under the header, as wide as the content
  bottomBar?: ReactNode; // sticky primary action area: buttons, or a <BottomBar>
  testID?: string;
}

export function Screen({
  title,
  header,
  children,
  scroll = true,
  width = 'content',
  banner,
  bottomBar,
  testID,
}: ScreenProps) {
  const { colors } = useTheme();
  const paddingX = useScreenPaddingX();
  const bp = useBreakpoint();
  const contentRef = useRef<ComponentRef<typeof View>>(null);
  const [scrollY, setScrollY] = useState(0);

  useEffect(() => {
    if (Platform.OS === 'web' && title) document.title = `${title} · Playlister`;
  }, [title]);

  const headerProps = header === false ? undefined : (header ?? (title ? { title } : undefined));
  const inlineBar = bp === 'lg' || bp === 'xl';
  const bar =
    !bottomBar || (isValidElement(bottomBar) && bottomBar.type === BottomBar) ? (
      bottomBar
    ) : (
      <BottomBar>{bottomBar}</BottomBar>
    );

  // Clamped just past the last threshold the header cares about, so scrolling stops re-rendering.
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    setScrollY(Math.min(Math.max(y, 0), LARGE_TITLE_FADE_AT + 1));
  };

  const maxWidth = width === 'wide' ? layout.wideMaxWidth : layout.contentMaxWidth;
  const content = (
    <View
      ref={contentRef}
      nativeID="content"
      tabIndex={Platform.OS === 'web' ? -1 : undefined}
      style={{
        flex: scroll ? undefined : 1,
        width: '100%',
        maxWidth,
        alignSelf: 'center',
        paddingHorizontal: paddingX,
        paddingTop: space.lg,
        paddingBottom: space.xxxl + (bottomBar ? layout.bottomBarHeight : 0),
      }}
    >
      {headerProps?.large ? <LargeTitle {...headerProps} /> : null}
      {children}
      {inlineBar ? bar : null}
    </View>
  );

  return (
    <SafeAreaView
      testID={testID}
      edges={['top', 'left', 'right']}
      style={{ flex: 1, backgroundColor: colors.bg }}
    >
      {Platform.OS === 'web' ? (
        <SkipLink onPress={() => (contentRef.current as unknown as HTMLElement | null)?.focus()} />
      ) : null}
      {headerProps ? <Header {...headerProps} scrolled={scrollY > 0} scrollY={scrollY} /> : null}
      {banner ? (
        <View style={{ width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: paddingX }}>
          {banner}
        </View>
      ) : null}
      {scroll ? (
        <ScrollView style={{ flex: 1 }} onScroll={onScroll} scrollEventThrottle={16}>
          {content}
        </ScrollView>
      ) : (
        content
      )}
      {inlineBar ? null : bar}
    </SafeAreaView>
  );
}

/** Web only: the first focusable element, visually hidden until focused. */
function SkipLink({ onPress }: { onPress: () => void }) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="link"
      style={(state) => [
        { position: 'absolute', overflow: 'hidden' },
        focused
          ? {
              top: space.sm,
              left: space.sm,
              zIndex: 1,
              minHeight: layout.minTouchTarget,
              justifyContent: 'center',
              paddingHorizontal: space.lg,
              backgroundColor: theme.colors.surface,
            }
          : { width: 1, height: 1, opacity: 0 },
        pressableLayers(state, theme, { radius: radii.md }).style,
      ]}
    >
      {(state) => (
        <>
          <PressOverlay
            color={pressableLayers(state, theme, { radius: radii.md }).overlayColor}
            radius={radii.md}
          />
          <Text variant="bodyStrong" color="primary" numberOfLines={1}>
            Skip to content
          </Text>
        </>
      )}
    </Pressable>
  );
}
