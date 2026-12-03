import { StyleSheet, Text, View } from 'react-native';
import { radius, space } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import type { MenuItem } from '../../types';
import { RemoteImage } from '../RemoteImage';
import { QuantityStepper } from '../ui/QuantityStepper';
import { itemFit } from '../ui/photoFit';
import { PressableScale } from '../ui/PressableScale';

interface Props {
  item: MenuItem;
  quantity: number;
  onAdd: () => void;
  onRemove: () => void;
  onOpen: () => void;
}

/**
 * Menu line in the Uber Eats layout: words on the left, photo on the right with
 * the stepper riding its bottom corner. Items without a photo keep the stepper
 * in the same column so prices and controls stay aligned down the list.
 */
export function MenuItemRow({ item, quantity, onAdd, onRemove, onOpen }: Props) {
  const { colors } = useTheme();
  const inCart = quantity > 0;
  return (
    <View style={styles.row}>
      <PressableScale style={styles.text} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`View ${item.name} details`}>
        <View style={styles.nameRow}>
          {inCart ? (
            <View style={[styles.qtyTag, { backgroundColor: colors.orange }]}>
              <Text style={[styles.qtyTagText, { color: colors.onAccent }]}>{quantity}×</Text>
            </View>
          ) : null}
          <Text style={[styles.name, { color: colors.navy }]} numberOfLines={2}>
            {item.name}
          </Text>
        </View>
        <Text style={[styles.price, { color: colors.navy }]}>${item.price.toFixed(2)}</Text>
        {item.itemDescription ? (
          <Text style={[styles.desc, { color: colors.textLight }]} numberOfLines={2}>
            {item.itemDescription}
          </Text>
        ) : null}
      </PressableScale>

      <View style={styles.media}>
        <PressableScale onPress={onOpen} accessibilityRole="button" accessibilityLabel={`View ${item.name} details`}>
          <RemoteImage
            urlString={item.imageURL}
            fallbackIcon={item.icon}
            style={styles.photo}
            borderRadius={radius.lg}
            iconSize={26}
            fit={itemFit(item)}
            inset={10}
          />
        </PressableScale>
        <View
          style={
            itemFit(item) === 'contain'
                ? styles.stepperOnCorner
                : styles.stepperOnPhoto
          }
        >
          <QuantityStepper
            quantity={quantity}
            onAdd={onAdd}
            onRemove={onRemove}
            itemName={item.name}
            size="sm"
          />
        </View>
      </View>
    </View>
  );
}

const PHOTO = 104;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: space.lg,
    paddingVertical: space.lg,
    alignItems: 'center',
  },
  text: { flex: 1, gap: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qtyTag: { paddingHorizontal: 6, height: 20, borderRadius: radius.sm, justifyContent: 'center' },
  qtyTagText: { fontSize: 12, fontWeight: '800' },
  name: { flexShrink: 1, fontSize: 16, fontWeight: '700', lineHeight: 21 },
  price: { fontSize: 14, fontWeight: '600' },
  desc: { fontSize: 13, lineHeight: 18 },
  media: { width: PHOTO, alignItems: 'flex-end', justifyContent: 'center' },
  photo: { width: PHOTO, height: PHOTO },
  stepperOnPhoto: { position: 'absolute', right: 6, bottom: 6 },
  stepperOnCorner: { position: 'absolute', right: -8, bottom: -8 },
});
