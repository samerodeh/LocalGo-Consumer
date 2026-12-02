import { forwardRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { radius, space } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import type { IoniconName } from '../../types';

interface Props extends TextInputProps {
  icon?: IoniconName;
  /** Adds a show/hide toggle and starts hidden. */
  password?: boolean;
  invalid?: boolean;
}

/** Filled input with a leading icon and a visible focus ring. */
export const TextField = forwardRef<TextInput, Props>(function TextField(
  { icon, password = false, invalid = false, style, onFocus, onBlur, ...rest },
  ref,
) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(password);
  const ring = invalid ? colors.danger : focused ? colors.navy : 'transparent';

  return (
    <View style={[styles.wrap, { backgroundColor: colors.gray100, borderColor: ring }]}>
      {icon ? (
        <Ionicons name={icon} size={19} color={focused ? colors.navy : colors.textLight} />
      ) : null}
      <TextInput
        ref={ref}
        placeholderTextColor={colors.textLight}
        secureTextEntry={hidden}
        accessibilityLabel={rest.accessibilityLabel ?? rest.placeholder}
        {...rest}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[styles.input, { color: colors.navy }, style]}
      />
      {password ? (
        <Pressable
          onPress={() => setHidden((h) => !h)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
        >
          <Ionicons
            name={hidden ? 'eye-outline' : 'eye-off-outline'}
            size={20}
            color={colors.textLight}
          />
        </Pressable>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    height: 56,
    borderRadius: radius.lg,
    borderWidth: 2,
    paddingHorizontal: space.lg,
  },
  input: {
    flex: 1,
    fontSize: 16,
    height: '100%',
    // The wrapper draws the focus ring; drop the browser's second outline on web.
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
});
