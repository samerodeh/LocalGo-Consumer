import { StyleSheet, Text, View } from 'react-native';
import { radius } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import { RemoteImage } from '../RemoteImage';
import { PressableScale } from '../ui/PressableScale';
import { itemFit } from '../ui/photoFit';
import type { DishPick } from './discovery';

interface Props {
  pick: DishPick;
  onPress: () => void;
  /** Points on a shelf, or '100%' in a grid. */
  width?: number | '100%';
}

/** Compact dish tile for horizontal shelves: photo, name, price, and which kitchen it's from. */
export function DishCard({ pick, onPress, width = 156 }: Props) {
  const { colors } = useTheme();
  const { item, restaurant } = pick;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, $${item.price.toFixed(2)}, from ${restaurant.name}`}
      style={{ width }}
    >
      <RemoteImage
        urlString={item.imageURL}
        fallbackIcon={item.icon}
        style={[styles.photo, typeof width === 'number' ? { width, height: width * 0.78 } : { width, aspectRatio: 1.28 }]}
        borderRadius={radius.lg}
        iconSize={28}
        fit={itemFit(item)}
        inset={12}
      />
      <View style={styles.body}>
        <Text numberOfLines={1} style={[styles.name, { color: colors.navy }]}>
          {item.name}
        </Text>
        <View style={styles.metaRow}>
          <Text style={[styles.price, { color: colors.navy }]}>${item.price.toFixed(2)}</Text>
          <Text numberOfLines={1} style={[styles.from, { color: colors.textLight }]}>
            {restaurant.name}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  photo: {},
  body: { paddingTop: 8, gap: 2 },
  name: { fontSize: 14, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  price: { fontSize: 13, fontWeight: '600' },
  from: { fontSize: 13, flexShrink: 1 },
});
