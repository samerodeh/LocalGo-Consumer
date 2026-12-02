import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { elevation } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import type { IoniconName } from '../../types';
import { PressableScale } from './PressableScale';

type Variant = 'glass' | 'surface' | 'tint' | 'plain';

interface Props {
  icon: IoniconName;
  onPress: () => void;
  /** Required: icon-only buttons have no visible text for screen readers. */
  accessibilityLabel: string;
  variant?: Variant;
  size?: number;
  iconSize?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Circular icon button.
 * - `glass`: floats on photography (back / share on a restaurant hero)
 * - `surface`: sits on the page background with a soft shadow
 * - `tint`: orange-tinted, for secondary accent actions
 * - `plain`: no background, just a comfortable hit target
 */
export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  variant = 'surface',
  size = 40,
  iconSize = 20,
  color,
  style,
}: Props) {
  const { colors } = useTheme();
  const bg =
    variant === 'glass'
      ? colors.glass
      : variant === 'surface'
        ? colors.white
        : variant === 'tint'
          ? colors.orangeTint
          : 'transparent';
  const fg = color ?? (variant === 'tint' ? colors.orange : colors.navy);

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      pressedScale={0.92}
      style={[
        styles.base,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg },
        variant === 'glass' || variant === 'surface' ? elevation('card', colors.shadow) : null,
        style,
      ]}
    >
      <Ionicons name={icon} size={iconSize} color={fg} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center' },
});
