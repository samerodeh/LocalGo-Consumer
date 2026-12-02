import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { accentGradient, radius } from '../theme/theme';
import { useTheme } from '../theme/ThemeContext';
import type { IoniconName } from '../types';
import { PressableScale } from './ui/PressableScale';

interface Props {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  height?: number;
  style?: StyleProp<ViewStyle>;
  /** Right-aligned value, e.g. the order total on a checkout button. */
  trailing?: string;
  icon?: IoniconName;
}

/** Primary CTA — the orange→orangeDark accent gradient used across the app. */
export function GradientButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  height = 54,
  style,
  trailing,
  icon,
}: Props) {
  const { colors } = useTheme();
  const inactive = disabled || loading;
  return (
    <PressableScale
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      accessibilityLabel={trailing ? `${title}, ${trailing}` : title}
      style={[{ opacity: disabled ? 0.55 : 1 }, style]}
    >
      <LinearGradient
        colors={accentGradient as unknown as [string, string]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[
          styles.button,
          { height, shadowColor: colors.orange },
          trailing ? styles.split : null,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={colors.onAccent} />
        ) : (
          <>
            <View style={styles.row}>
              {icon ? <Ionicons name={icon} size={18} color={colors.onAccent} /> : null}
              <Text style={[styles.label, { color: colors.onAccent }]}>{title}</Text>
            </View>
            {trailing ? (
              <Text style={[styles.label, { color: colors.onAccent }]}>{trailing}</Text>
            ) : null}
          </>
        )}
      </LinearGradient>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  split: { flexDirection: 'row', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontSize: 16, fontWeight: '700' },
});
