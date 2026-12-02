import { StyleSheet, View } from 'react-native';
import { radius } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import type { DeliveryStatus } from '../../types';

/** Placed → accepted → picked up → nearby → at the door, as filled segments. */
const STAGE: Record<DeliveryStatus | 'placed', number> = {
  placed: 1,
  available: 1,
  accepted: 2,
  picked_up: 3,
  nearby: 4,
  arrived: 5,
  delivered: 5,
};
const SEGMENTS = 5;

export function OrderProgressBar({ status }: { status: DeliveryStatus | null }) {
  const { colors } = useTheme();
  const filled = STAGE[status ?? 'placed'];
  return (
    <View
      style={styles.row}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: SEGMENTS, now: filled }}
    >
      {Array.from({ length: SEGMENTS }, (_, i) => (
        <View
          key={i}
          style={[styles.seg, { backgroundColor: i < filled ? colors.orange : colors.gray200 }]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 4 },
  seg: { flex: 1, height: 5, borderRadius: radius.pill },
});
