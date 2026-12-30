import { Children, cloneElement, Fragment, isValidElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeProvider';
import { useBreakpoint } from '../../theme/useBreakpoint';
import { layout, shadow, space } from '../../tokens';

export interface BottomBarProps {
  children: ReactNode; // 1 or 2 buttons; with 2, the primary is last
}

/** Sticky action bar below `lg`; an inline, right-aligned button row from `lg` up. */
export function BottomBar({ children }: BottomBarProps) {
  const { name, colors } = useTheme();
  const bp = useBreakpoint();
  const items = Children.toArray(
    isValidElement<{ children?: ReactNode }>(children) && children.type === Fragment
      ? children.props.children
      : children,
  );

  if (bp === 'lg' || bp === 'xl') {
    return (
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'flex-end',
          gap: space.sm,
          marginTop: space.xl,
        }}
      >
        {items}
      </View>
    );
  }

  return (
    <SafeAreaView
      edges={['bottom']}
      style={[
        {
          position: 'absolute',
          right: 0,
          bottom: 0,
          left: 0,
          flexDirection: 'row',
          gap: space.sm,
          padding: space.lg,
          backgroundColor: colors.surface,
          borderTopWidth: layout.borderWidth,
          borderTopColor: colors.border,
        },
        shadow(2, name),
      ]}
    >
      {items.map((child, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of at most two buttons
        <View key={index} style={{ flex: 1 }}>
          {isValidElement<{ fullWidth?: boolean }>(child)
            ? cloneElement(child, { fullWidth: child.props.fullWidth ?? true })
            : child}
        </View>
      ))}
    </SafeAreaView>
  );
}
