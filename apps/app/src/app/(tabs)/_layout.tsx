import { useBreakpoint } from '@playlister/ui';
import { Tabs } from 'expo-router/js-tabs';
import { StyleSheet, View } from 'react-native';
import { BottomTabBar } from '../../components/nav/BottomTabBar';
import { Sidebar } from '../../components/nav/Sidebar';

export default function TabsLayout() {
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';

  // The tree keeps its shape across breakpoints so resizing does not reset tab state.
  return (
    <View style={styles.row}>
      {wide && <Sidebar />}
      <View style={styles.content}>
        <Tabs
          screenOptions={{ headerShown: false }}
          tabBar={wide ? () => null : (props) => <BottomTabBar {...props} />}
        >
          <Tabs.Screen name="index" options={{ title: 'Home' }} />
          <Tabs.Screen name="history" options={{ title: 'History' }} />
          <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
        </Tabs>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  content: { flex: 1 },
});
