import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useBreakpoint } from '../../theme/useBreakpoint';
import { layout, radii, space } from '../../tokens';
import { IconButton } from '../IconButton';
import { Overlay } from '../internal/overlay';

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode; // sticky buttons
  size?: 'auto' | 'tall'; // tall = 90% height on mobile
  dismissible?: boolean; // default true (scrim tap / Esc / back)
  testID?: string;
}

const WIDE_WIDTH = { auto: 560, tall: 720 } as const;
const MAX_HEIGHT = { sheet: 0.9, modal: 0.85 } as const;

export function Sheet({
  visible,
  onClose,
  title,
  children,
  footer,
  size = 'auto',
  dismissible = true,
  testID,
}: SheetProps) {
  const theme = useTheme();
  const bottom = useBreakpoint() === 'sm';
  const { width, height } = useWindowDimensions();
  const tall = size === 'tall';

  return (
    <Overlay
      visible={visible}
      onClose={onClose}
      dismissible={dismissible}
      placement={bottom ? 'bottom' : 'center'}
      title={title}
      testID={testID}
      handle={
        bottom ? (
          <View
            aria-hidden
            style={[styles.handle, { backgroundColor: theme.colors.borderStrong }]}
          />
        ) : null
      }
      headerAction={<IconButton icon="x" accessibilityLabel="Close" onPress={onClose} />}
      headerStyle={styles.header}
      panelStyle={
        bottom
          ? { maxHeight: height * MAX_HEIGHT.sheet, ...(tall && { height: height * 0.9 }) }
          : {
              width: Math.min(WIDE_WIDTH[size], width - space.lg * 2),
              maxHeight: height * MAX_HEIGHT.modal,
            }
      }
    >
      <ScrollView
        style={tall && bottom ? styles.fillContent : styles.content}
        contentContainerStyle={styles.contentInner}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {footer ? (
        <View style={[styles.footer, { borderTopColor: theme.colors.border }]}>{footer}</View>
      ) : null}
    </Overlay>
  );
}

const styles = StyleSheet.create({
  handle: {
    width: 36,
    height: 4,
    borderRadius: radii.pill,
    marginTop: space.sm,
    alignSelf: 'center',
  },
  header: { height: layout.headerHeight, paddingLeft: space.lg, paddingRight: space.sm },
  content: { flexGrow: 0, flexShrink: 1 },
  fillContent: { flex: 1 },
  contentInner: { padding: space.lg },
  footer: { padding: space.lg, borderTopWidth: layout.borderWidth },
});
