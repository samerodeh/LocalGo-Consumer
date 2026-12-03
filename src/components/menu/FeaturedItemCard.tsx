import { StyleSheet, Text, View } from 'react-native';
import { radius } from '../../theme/theme';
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
  width?: number;
}

/** Large photo tile for the "Featured" shelf at the top of a menu. */
export function FeaturedItemCard({ item, quantity, onAdd, onRemove, onOpen, width = 150 }: Props) {
  const { colors } = useTheme();
  return (
    <View style={{ width }}>
      <View>
        <PressableScale onPress={onOpen} accessibilityRole="button" accessibilityLabel={`View ${item.name} details`}>
          <RemoteImage
            urlString={item.imageURL}
            fallbackIcon={item.icon}
            style={{ width, height: width }}
            borderRadius={radius.lg}
            iconSize={30}
            fit={itemFit(item)}
            inset={14}
          />
        </PressableScale>
        <View style={styles.stepper}>
          <QuantityStepper
            quantity={quantity}
            onAdd={onAdd}
            onRemove={onRemove}
            itemName={item.name}
            size="sm"
          />
        </View>
      </View>
      <PressableScale onPress={onOpen} accessibilityRole="button" accessibilityLabel={`View ${item.name} details`}>
        <Text numberOfLines={2} style={[styles.name, { color: colors.navy }]}>
          {item.name}
        </Text>
      </PressableScale>
      <Text style={[styles.price, { color: colors.textLight }]}>${item.price.toFixed(2)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stepper: { position: 'absolute', right: 8, bottom: 8 },
  name: { fontSize: 14, fontWeight: '700', marginTop: 8, lineHeight: 18 },
  price: { fontSize: 13, fontWeight: '600', marginTop: 2 },
});
