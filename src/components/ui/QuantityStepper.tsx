import { StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { Icon } from './Icon';
import { elevation, radius } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import { PressableScale } from './PressableScale';

interface Props {
  quantity: number;
  onAdd: () => void;
  onRemove: () => void;
  /** Item name, so "Add" / "Remove" are announced with what they act on. */
  itemName: string;
  size?: 'sm' | 'md';
  /** Show a trash icon instead of minus at quantity 1 (cart rows). */
  trashAtOne?: boolean;
}

/**
 * DoorDash-style stepper. At zero it is a single round "+" that floats on the
 * item photo; once something is added it opens into a pill showing the count,
 * so the menu always tells you what is already in your cart.
 */
export function QuantityStepper({
  quantity,
  onAdd,
  onRemove,
  itemName,
  size = 'md',
  trashAtOne = false,
}: Props) {
  const { colors } = useTheme();
  const h = size === 'sm' ? 32 : 36;
  const icon = size === 'sm' ? 16 : 18;

  if (quantity <= 0) {
    return (
      <PressableScale
        haptic
        onPress={onAdd}
        accessibilityRole="button"
        accessibilityLabel={`Add ${itemName}`}
        testID="add-item"
        hitSlop={8}
        pressedScale={0.9}
        style={[
          styles.addOnly,
          { width: h, height: h, borderRadius: h / 2, backgroundColor: colors.white },
          elevation('card', colors.shadow),
        ]}
      >
        <Icon name="add" size={icon + 2} color={colors.navy} />
      </PressableScale>
    );
  }

  return (
    <View
      style={[
        styles.pill,
        { height: h, backgroundColor: colors.navy },
        elevation('card', colors.shadow),
      ]}
    >
      <PressableScale
        haptic
        onPress={onRemove}
        accessibilityRole="button"
        accessibilityLabel={quantity === 1 ? `Remove ${itemName}` : `Remove one ${itemName}`}
        hitSlop={6}
        pressedScale={0.85}
        style={[styles.seg, { width: h }]}
      >
        <Icon
          name={trashAtOne && quantity === 1 ? 'trash-outline' : 'remove'}
          size={icon}
          color={colors.offWhite}
        />
      </PressableScale>
      <Animated.Text
        key={quantity}
        entering={ZoomIn.duration(140)}
        style={[styles.count, { color: colors.offWhite }]}
        accessibilityLabel={`${quantity} in cart`}
      >
        {quantity}
      </Animated.Text>
      <PressableScale
        haptic
        onPress={onAdd}
        accessibilityRole="button"
        accessibilityLabel={`Add one more ${itemName}`}
        hitSlop={6}
        pressedScale={0.85}
        style={[styles.seg, { width: h }]}
      >
        <Icon name="add" size={icon} color={colors.offWhite} />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  addOnly: { alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill },
  seg: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  count: { minWidth: 16, textAlign: 'center', fontSize: 14, fontWeight: '700' },
});
