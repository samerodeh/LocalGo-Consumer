import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeOutDown, SlideInDown, ZoomIn } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accentGradient, elevation, radius, space } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import { PressableScale } from '../ui/PressableScale';

interface Props {
  itemCount: number;
  subtotal: number;
  onPress: () => void;
}

/** "View cart" bar that floats above the menu once something is in the cart. */
export function FloatingCartBar({ itemCount, subtotal, onPress }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Animated.View
      entering={SlideInDown.springify().damping(18).stiffness(180)}
      exiting={FadeOutDown.duration(160)}
      pointerEvents="box-none"
      style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, space.lg) }]}
    >
      <PressableScale
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`View cart, ${itemCount} item${itemCount === 1 ? '' : 's'}, $${subtotal.toFixed(2)}`}
        style={elevation('float', colors.orange)}
      >
        <LinearGradient
          colors={accentGradient as unknown as [string, string]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.bar}
        >
          <View style={[styles.count, { backgroundColor: colors.onAccent }]}>
            <Animated.Text key={itemCount} entering={ZoomIn.duration(160)} style={[styles.countText, { color: colors.orangeDark }]}>{itemCount}</Animated.Text>
          </View>
          <Text style={[styles.label, { color: colors.onAccent }]}>View cart</Text>
          <Text style={[styles.amount, { color: colors.onAccent }]}>${subtotal.toFixed(2)}</Text>
        </LinearGradient>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 58,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
  },
  count: {
    minWidth: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  countText: { fontSize: 15, fontWeight: '800' },
  label: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  amount: { fontSize: 16, fontWeight: '700', paddingRight: 12 },
});
