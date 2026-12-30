import { Icon, interactionStyle, layout, radii, space, Text, useTheme } from '@playlister/ui';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { NAV_ITEMS } from './tabs';

export function BottomTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const theme = useTheme();
  const { colors } = theme;

  return (
    <View
      role="tablist"
      style={[
        styles.bar,
        {
          height: layout.bottomBarHeight + insets.bottom,
          paddingBottom: insets.bottom,
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
      ]}
    >
      {state.routes.map((route, index) => {
        const item = NAV_ITEMS.find((candidate) => candidate.name === route.name);
        if (!item) return null;
        const focused = state.index === index;
        const color = focused ? 'primary' : 'textMuted';

        const onPress = () => {
          const event = emitter.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            aria-selected={focused}
            style={(press) => [styles.tab, interactionStyle(press, theme, { radius: radii.md })]}
          >
            <View style={styles.iconBox}>
              {focused && <View style={[styles.pill, { backgroundColor: colors.primarySoft }]} />}
              <Icon name={item.icon} size={24} color={color} />
            </View>
            <Text variant="caption" color={color}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: layout.borderWidth },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xxs },
  iconBox: { width: space.xxl, alignItems: 'center' },
  pill: {
    position: 'absolute',
    bottom: space.none,
    width: space.xxl,
    height: space.xs,
    borderRadius: radii.pill,
  },
});
