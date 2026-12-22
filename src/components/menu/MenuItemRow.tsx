import { memo } from 'react';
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
  /** Bowl fillings or a request already chosen for this item. */
  request?: string;
  /** False while the row is far below the fold, so its photo waits its turn. */
  loadPhoto?: boolean;
  onAdd: (item: MenuItem) => void;
  onRemove: (item: MenuItem) => void;
  onOpen: (item: MenuItem) => void;
}

/**
 * Menu line in the Uber Eats layout: words on the left, photo on the right with
 * the stepper riding its bottom corner. Items without a photo keep the stepper
 * in the same column so prices and controls stay aligned down the list.
 */
export const MenuItemRow = memo(function MenuItemRow({
  item, quantity, request, loadPhoto = true, onAdd, onRemove, onOpen,
}: Props) {
  const { colors } = useTheme();
  const inCart = quantity > 0;
  const stepper = (
    <QuantityStepper
      quantity={quantity}
      onAdd={() => onAdd(item)}
      onRemove={() => onRemove(item)}
      itemName={item.name}
      size="sm"
    />
  );
  return (
    <View style={styles.row}>
      <PressableScale style={styles.text} onPress={() => onOpen(item)} accessibilityRole="button" accessibilityLabel={`View ${item.name} details`}>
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
        {request ? (
          <Text style={[styles.request, { color: colors.orangeDark }]} numberOfLines={2}>{request}</Text>
        ) : null}
      </PressableScale>

      {item.imageURL ? (
        <View style={styles.media}>
          <PressableScale onPress={() => onOpen(item)} accessibilityRole="button" accessibilityLabel={`View ${item.name} details`}>
            <RemoteImage
              urlString={item.imageURL}
              style={styles.photo}
              borderRadius={radius.lg}
              fit={itemFit(item)}
              inset={10}
              load={loadPhoto}
            />
          </PressableScale>
          <View style={styles.stepperOnPhoto}>{stepper}</View>
        </View>
      ) : stepper}
    </View>
  );
});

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
  request: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  media: { width: PHOTO, alignItems: 'flex-end', justifyContent: 'center' },
  photo: { width: PHOTO, height: PHOTO },
  stepperOnPhoto: { position: 'absolute', right: 6, bottom: 6 },
});
