import { Icon, interactionStyle, layout, radii, space, Text, useTheme } from '@playlister/ui';
import { router, usePathname } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NAV_ITEMS } from './tabs';

const NAV_ITEM_HEIGHT = 44;

export function Sidebar() {
  const theme = useTheme();
  const { colors } = theme;
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.root,
        {
          width: layout.sidebarWidth + insets.left,
          paddingTop: insets.top + space.lg,
          paddingBottom: insets.bottom + space.lg,
          paddingLeft: insets.left + space.md,
          backgroundColor: colors.surface,
          borderRightColor: colors.border,
        },
      ]}
    >
      <View style={styles.brand}>
        <View style={styles.mark} aria-hidden>
          <View
            style={[styles.square, styles.squareBack, { backgroundColor: colors.primarySoft }]}
          />
          <View style={[styles.square, styles.squareFront, { backgroundColor: colors.primary }]} />
        </View>
        <Text variant="headline">Playlister</Text>
      </View>

      <View style={styles.items}>
        {NAV_ITEMS.map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          const color = active ? 'onPrimarySoft' : 'text';
          // React Native's types omit `aria-current`; react-native-web forwards it.
          const current = active ? { 'aria-current': 'page' as const } : {};

          return (
            <Pressable
              key={item.name}
              {...current}
              onPress={() => router.navigate(item.href)}
              accessibilityRole="link"
              accessibilityState={{ selected: active }}
              style={(press) => [
                styles.item,
                interactionStyle(press, theme, { radius: radii.md }),
                active && { backgroundColor: colors.primarySoft },
              ]}
            >
              <Icon name={item.icon} size={20} color={color} />
              <Text variant="subhead" color={color}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* TODO(#15): use `Button` from `@playlister/ui` once it is exported. */}
      <Pressable
        onPress={() => router.navigate('/transfer')}
        accessibilityRole="button"
        style={(press) => [
          styles.button,
          interactionStyle(press, theme, { radius: radii.md }),
          { backgroundColor: press.pressed ? colors.primaryPressed : colors.primary },
        ]}
      >
        <Text variant="bodyStrong" color="onPrimary">
          New transfer
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { paddingRight: space.md, borderRightWidth: layout.borderWidth, gap: space.xl },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md },
  mark: { width: space.xl, height: space.xl },
  square: { position: 'absolute', width: space.lg, height: space.lg, borderRadius: radii.sm },
  squareBack: { top: space.none, left: space.none },
  squareFront: { bottom: space.none, right: space.none },
  items: { flex: 1, gap: space.xs },
  item: {
    height: NAV_ITEM_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
  },
  button: { height: layout.minTouchTarget, alignItems: 'center', justifyContent: 'center' },
});
