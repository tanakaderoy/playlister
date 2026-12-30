import { useId, useState } from 'react';
import { Platform, TextInput, type TextStyle, View } from 'react-native';
import { interactionStyle } from '../../theme/pressable';
import { useTheme } from '../../theme/ThemeProvider';
import { fontFamily, fontFamilyMono, layout, radii, space, typography } from '../../tokens';
import { type FeatherName, Icon } from '../Icon';
import { IconButton } from '../IconButton';
import { Text } from '../Text';

export interface TextFieldProps {
  label: string; // always visible above the field (no placeholder-as-label)
  value: string;
  onChangeText: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  helperText?: string; // below, textMuted
  errorText?: string; // replaces helperText, danger, sets invalid state
  leadingIcon?: FeatherName; // e.g. 'search', 'link'
  trailingAction?: { icon: FeatherName; accessibilityLabel: string; onPress: () => void };
  multiline?: boolean; // cookie paste: true, minHeight 120
  secureTextEntry?: boolean; // single-line only; shows an eye toggle when there is no trailingAction
  monospace?: boolean; // cookie paste: fontFamilyMono at footnote size
  autoCapitalize?: 'none' | 'sentences';
  keyboardType?: 'default' | 'url';
  disabled?: boolean;
  testID?: string;
}

const HEIGHT = layout.minTouchTarget;
const MULTILINE_MIN_HEIGHT = 120;
/** Focus and error borders; padding shrinks by the difference so the content doesn't move. */
const STRONG_BORDER = 2;

export function TextField({
  label,
  value,
  onChangeText,
  onBlur,
  placeholder,
  helperText,
  errorText,
  leadingIcon,
  trailingAction,
  multiline = false,
  secureTextEntry = false,
  monospace = false,
  autoCapitalize,
  keyboardType,
  disabled = false,
  testID,
}: TextFieldProps) {
  const theme = useTheme();
  const { colors } = theme;
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const id = useId();
  const labelId = `${id}label`;
  const messageId = `${id}message`;

  const invalid = Boolean(errorText);
  const message = errorText || helperText;
  // React Native can't mask multiline input.
  const secure = secureTextEntry && !multiline;
  const trailing =
    trailingAction ??
    (secure
      ? {
          icon: revealed ? ('eye-off' as const) : ('eye' as const),
          accessibilityLabel: revealed ? `Hide ${label}` : `Show ${label}`,
          onPress: () => setRevealed((shown) => !shown),
        }
      : undefined);

  const borderWidth = focused || invalid ? STRONG_BORDER : layout.borderWidth;
  const inset = borderWidth - layout.borderWidth;
  // The strong border already marks focus, except when the error border is using it.
  const ring =
    invalid && focused
      ? interactionStyle({ pressed: false, focused }, theme, {
          radius: radii.md,
        })
      : undefined;

  return (
    <View
      style={[
        { alignSelf: 'stretch' },
        disabled && interactionStyle({ pressed: false }, theme, { radius: radii.none, disabled }),
      ]}
    >
      <View nativeID={labelId} style={{ marginBottom: space.xs }}>
        <Text variant="subhead">{label}</Text>
      </View>
      <View
        style={[
          {
            flexDirection: 'row',
            alignItems: multiline ? 'flex-start' : 'center',
            gap: space.sm,
            paddingHorizontal: space.md - inset,
            paddingVertical: multiline ? space.md - inset : 0,
            backgroundColor: colors.surfaceSunken,
            borderRadius: radii.md,
            borderWidth,
            borderColor: invalid ? colors.danger : focused ? colors.focus : colors.borderStrong,
          },
          multiline ? { minHeight: MULTILINE_MIN_HEIGHT } : { height: HEIGHT },
          ring && {
            outlineStyle: ring.outlineStyle,
            outlineColor: ring.outlineColor,
            outlineWidth: ring.outlineWidth,
            outlineOffset: ring.outlineOffset,
          },
        ]}
      >
        {leadingIcon ? <Icon name={leadingIcon} size={20} color="textMuted" /> : null}
        <TextInput
          testID={testID}
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          selectionColor={Platform.OS === 'web' ? undefined : colors.focus}
          multiline={multiline}
          secureTextEntry={secure && !revealed}
          autoCapitalize={autoCapitalize}
          // Autocorrect would silently rewrite secrets and pasted cookies.
          autoCorrect={secure || monospace ? false : undefined}
          spellCheck={secure || monospace ? false : undefined}
          keyboardType={keyboardType}
          editable={!disabled}
          aria-disabled={disabled}
          accessibilityLabel={label}
          accessibilityHint={helperText}
          accessibilityState={{ disabled }}
          aria-labelledby={labelId}
          // react-native-web ignores `accessibilityHint`; these are its web equivalents.
          {...(Platform.OS === 'web' && {
            'aria-describedby': message ? messageId : undefined,
            'aria-invalid': invalid,
          })}
          style={[
            monospace ? typography.footnote : typography.body,
            {
              flex: 1,
              alignSelf: 'stretch',
              // Lets the input shrink beside the icons on web.
              minWidth: 0,
              padding: 0,
              fontFamily: monospace ? fontFamilyMono : fontFamily,
              color: colors.text,
            },
            multiline && { textAlignVertical: 'top' },
            webInput,
            // An input has its own text cursor, so take the not-allowed one from the wrapper.
            disabled && webInheritCursor,
          ]}
        />
        {trailing ? (
          // The wrapper keeps the button at the top of a multiline field.
          <View>
            <IconButton
              icon={trailing.icon}
              accessibilityLabel={trailing.accessibilityLabel}
              onPress={trailing.onPress}
              disabled={disabled}
            />
          </View>
        ) : null}
      </View>
      {/* Always mounted, so the live region exists before an error appears in it. */}
      <View
        nativeID={messageId}
        accessibilityLiveRegion="polite"
        aria-live="polite"
        style={[
          { flexDirection: 'row', gap: space.xs },
          message ? { marginTop: space.xs } : undefined,
        ]}
      >
        {errorText ? (
          // Centers the 16 icon on the first 18 tall footnote line.
          <View style={{ height: typography.footnote.lineHeight, justifyContent: 'center' }}>
            <Icon name="alert-circle" size={16} color="danger" />
          </View>
        ) : null}
        {message ? (
          <Text variant="footnote" color={invalid ? 'danger' : 'textMuted'} style={{ flex: 1 }}>
            {message}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

// The field's border is the focus indicator, so drop the browser's outline inside it.
const webInput = Platform.select({
  web: { outlineStyle: 'solid', outlineWidth: 0, resize: 'none' },
}) as TextStyle | undefined;

// React Native's types don't list `inherit`; react-native-web accepts any CSS cursor.
const webInheritCursor = Platform.select({ web: { cursor: 'inherit' as 'auto' } }) as
  | TextStyle
  | undefined;
