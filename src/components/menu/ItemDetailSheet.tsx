import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { elevation, radius, space, type } from '../../theme/theme';
import { useTheme, type ThemePalette } from '../../theme/ThemeContext';
import type { MenuItem } from '../../types';
import { DisplayText } from '../DisplayText';
import { GradientButton } from '../GradientButton';
import { RemoteImage } from '../RemoteImage';
import { IconButton } from '../ui/IconButton';
import { PressableScale } from '../ui/PressableScale';
import { itemFit } from '../ui/photoFit';

interface Props {
  item: MenuItem | null;
  onClose: () => void;
  onAdd: (item: MenuItem, quantity: number) => void;
}

export function ItemDetailSheet({ item, onClose, onAdd }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => setQuantity(1), [item?.id]);

  return (
    <Modal visible={item !== null} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close item details" />
        {item ? (
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
            <View style={styles.handle} />
            <IconButton
              icon="close"
              variant="plain"
              accessibilityLabel="Close item details"
              onPress={onClose}
              style={styles.close}
            />
            <ScrollView style={styles.scroller} showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
              <RemoteImage
                urlString={item.imageURL}
                fallbackIcon={item.icon}
                style={styles.photo}
                borderRadius={radius.xl}
                iconSize={48}
                fit={itemFit(item)}
                inset={space.lg}
              />
              <DisplayText size={34} weight="bold" accessibilityRole="header">
                {item.name}
              </DisplayText>
              <Text style={styles.price}>${item.price.toFixed(2)}</Text>
              {item.itemDescription ? <Text style={styles.description}>{item.itemDescription}</Text> : null}
            </ScrollView>
            <View style={styles.footer}>
              <View style={styles.stepper}>
                <PressableScale
                  style={styles.stepperButton}
                  onPress={() => setQuantity((n) => Math.max(1, n - 1))}
                  accessibilityRole="button"
                  accessibilityLabel={`Decrease quantity of ${item.name}`}
                  disabled={quantity === 1}
                >
                  <Text style={[styles.stepperSymbol, quantity === 1 && styles.disabled]}>−</Text>
                </PressableScale>
                <Text style={styles.quantity} accessibilityLabel={`Quantity ${quantity}`}>{quantity}</Text>
                <PressableScale
                  style={styles.stepperButton}
                  onPress={() => setQuantity((n) => n + 1)}
                  accessibilityRole="button"
                  accessibilityLabel={`Increase quantity of ${item.name}`}
                >
                  <Text style={styles.stepperSymbol}>+</Text>
                </PressableScale>
              </View>
              <GradientButton
                title={`Add ${quantity} to cart · $${(item.price * quantity).toFixed(2)}`}
                onPress={() => {
                  onAdd(item, quantity);
                  onClose();
                }}
              />
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const makeStyles = (colors: ThemePalette) => StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.scrim },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    ...elevation('float', colors.shadow),
  },
  handle: { width: 40, height: 4, borderRadius: radius.pill, backgroundColor: colors.gray300, alignSelf: 'center' },
  close: { alignSelf: 'flex-end' },
  scroller: { flexShrink: 1 },
  content: { gap: space.md, paddingBottom: space.xl },
  photo: { width: '100%', height: 240 },
  price: { ...type.title, color: colors.navy },
  description: { ...type.body, color: colors.textLight },
  footer: { gap: space.md, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray200 },
  stepper: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: space.xl },
  stepperButton: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.gray100, alignItems: 'center', justifyContent: 'center' },
  stepperSymbol: { fontSize: 24, color: colors.navy },
  disabled: { color: colors.gray400 },
  quantity: { ...type.title, color: colors.navy, minWidth: 24, textAlign: 'center' },
});
