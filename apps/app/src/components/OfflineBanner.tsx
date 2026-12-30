import { Banner, space } from '@playlister/ui';
import { StyleSheet, View } from 'react-native';
import { useOnline } from '../lib/online';

/** For `Screen`'s `banner` slot. Web only: native is always called online (D14). */
export function OfflineBanner() {
  if (useOnline()) return null;
  return (
    <View style={styles.banner}>
      <Banner
        tone="warning"
        title="You're offline. Connected services will be back when you are."
        testID="offline-banner"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { paddingTop: space.sm },
});
