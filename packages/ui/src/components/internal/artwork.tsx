import { Image, View } from 'react-native';
import type { ServiceId } from '../../status';
import { useTheme } from '../../theme/ThemeProvider';
import { layout, radii } from '../../tokens';
import { Icon } from '../Icon';

const STRIPE_WIDTH = 3;

/** Decorative cover art. With a `service`, the placeholder carries its accent stripe. */
export function Artwork({
  size,
  url,
  service,
}: {
  size: 'sm' | 'md';
  url?: string;
  service?: ServiceId;
}) {
  const { colors } = useTheme();
  const side = layout.artwork[size];
  const frame = {
    width: side,
    height: side,
    borderRadius: size === 'sm' ? radii.sm : radii.md,
    backgroundColor: colors.surfaceSunken,
  };

  if (url) {
    return (
      <Image
        source={{ uri: url }}
        style={frame}
        accessibilityElementsHidden
        importantForAccessibility="no"
        aria-hidden
      />
    );
  }

  return (
    <View
      aria-hidden
      style={[frame, { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }]}
    >
      {service ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: STRIPE_WIDTH,
            backgroundColor: colors.service[service],
          }}
        />
      ) : null}
      <Icon name={service ? 'list' : 'music'} size={size === 'sm' ? 16 : 20} color="textMuted" />
    </View>
  );
}
