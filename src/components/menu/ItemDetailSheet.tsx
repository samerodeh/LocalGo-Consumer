import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { radius, space, type } from '../../theme/theme';
import { useTheme, type ThemePalette } from '../../theme/ThemeContext';
import { MAX_NOTE_LENGTH, optionsFor, type ItemRequest } from '../../data/itemOptions';
import type { MenuItem } from '../../types';
import { successFeedback } from '../../lib/haptics';
import { DisplayText } from '../DisplayText';
import { GradientButton } from '../GradientButton';
import { RemoteImage } from '../RemoteImage';
import { BottomSheet } from '../ui/BottomSheet';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/IconButton';
import { PressableScale } from '../ui/PressableScale';
import { itemFit } from '../ui/photoFit';

interface Props {
  item: MenuItem | null;
  /** What this item already carries in the cart, so reopening it edits instead of restarting. */
  request?: ItemRequest;
  inCart?: number;
  onClose: () => void;
  onSave: (item: MenuItem, addQuantity: number, request: ItemRequest) => void;
}

/** Item details: photo, required choices, a note to the restaurant, then add. */
export function ItemDetailSheet({ item, request, inCart = 0, onClose, onSave }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [quantity, setQuantity] = useState(1);
  const [choices, setChoices] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const group = item ? optionsFor(item) : null;
  // A configured item already in the cart is being edited, not added again.
  const editing = group !== null && inCart > 0;

  useEffect(() => {
    if (!item) return;
    setQuantity(1);
    setChoices(request?.choices ?? []);
    setNote(request?.note ?? '');
    // Only when a different item opens; typing must not reset the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id]);

  if (!item) return null;
  const full = group !== null && choices.length >= group.max;
  const ready = group === null || choices.length > 0;
  const toggle = (choice: string) => setChoices((current) => current.includes(choice)
    ? current.filter((c) => c !== choice) : full ? current : [...current, choice]);

  return (
    <BottomSheet visible onClose={onClose}>
      <View style={styles.close}>
        <IconButton icon="close" variant="plain" accessibilityLabel="Close item details" onPress={onClose} />
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flexShrink: 1 }}>
        <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          {item.imageURL ? (
            <RemoteImage urlString={item.imageURL} style={styles.photo} borderRadius={radius.xl}
              fit={itemFit(item)} inset={space.lg} priority="high" />
          ) : null}
          <DisplayText size={34} weight="bold" accessibilityRole="header">{item.name}</DisplayText>
          <Text style={styles.price}>${item.price.toFixed(2)}</Text>
          {item.itemDescription ? <Text style={styles.description}>{item.itemDescription}</Text> : null}

          {group ? (
            <View style={styles.group}>
              <View style={styles.groupHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.groupTitle}>{group.title}</Text>
                  <Text style={styles.groupHint}>Up to {group.max}. {inCart + (editing ? 0 : quantity) > 1
                    ? 'Every bowl in this order gets the same choices.' : 'At least 1.'}</Text>
                </View>
                <View style={[styles.counter, choices.length > 0 && { backgroundColor: colors.navy }]}>
                  <Text style={[styles.counterText, choices.length > 0 && { color: colors.offWhite }]}>
                    {choices.length === 0 ? 'Required' : `${choices.length} of ${group.max}`}
                  </Text>
                </View>
              </View>
              {group.choices.map((choice) => {
                const on = choices.includes(choice);
                const blocked = full && !on;
                return (
                  <PressableScale key={choice} haptic pressedScale={0.985} disabled={blocked}
                    onPress={() => toggle(choice)} accessibilityRole="checkbox"
                    accessibilityLabel={choice} accessibilityState={{ checked: on, disabled: blocked }}
                    style={[styles.option, blocked && { opacity: 0.4 }]}>
                    <Text style={[styles.optionText, on && { fontWeight: '700' }]}>{choice}</Text>
                    <View style={[styles.box, on && { backgroundColor: colors.orange, borderColor: colors.orange }]}>
                      {on ? <Icon name="checkmark" size={15} color={colors.onAccent} /> : null}
                    </View>
                  </PressableScale>
                );
              })}
            </View>
          ) : null}

          <View style={{ gap: space.sm }}>
            <Text style={styles.groupTitle}>Note for the restaurant</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              maxLength={MAX_NOTE_LENGTH}
              multiline
              placeholder="Optional, e.g. sauce on the side"
              placeholderTextColor={colors.textLight}
              accessibilityLabel="Note for the restaurant"
              style={styles.note}
            />
          </View>
        </ScrollView>
        <View style={styles.footer}>
          {editing ? null : (
            <View style={styles.stepper}>
              <PressableScale haptic style={styles.stepperButton} disabled={quantity === 1}
                onPress={() => setQuantity((n) => Math.max(1, n - 1))} accessibilityRole="button"
                accessibilityLabel={`Decrease quantity of ${item.name}`}>
                <Icon name="remove" size={18} color={quantity === 1 ? colors.gray400 : colors.navy} />
              </PressableScale>
              <Text style={styles.quantity} accessibilityLabel={`Quantity ${quantity}`}>{quantity}</Text>
              <PressableScale haptic style={styles.stepperButton}
                onPress={() => setQuantity((n) => Math.min(20, n + 1))} accessibilityRole="button"
                accessibilityLabel={`Increase quantity of ${item.name}`}>
                <Icon name="add" size={18} color={colors.navy} />
              </PressableScale>
            </View>
          )}
          <GradientButton
            style={{ flex: 1 }}
            title={!ready ? 'Choose at least 1' : editing ? 'Save changes' : 'Add to cart'}
            trailing={ready && !editing ? `$${(item.price * quantity).toFixed(2)}` : undefined}
            disabled={!ready}
            onPress={() => {
              successFeedback();
              onSave(item, editing ? 0 : quantity, { choices, note: note.trim() });
              onClose();
            }}
          />
        </View>
      </KeyboardAvoidingView>
    </BottomSheet>
  );
}

const makeStyles = (colors: ThemePalette) => StyleSheet.create({
  close: { alignItems: 'flex-end', marginTop: -space.sm, marginRight: -space.sm },
  content: { gap: space.md, paddingBottom: space.xl, paddingTop: space.sm },
  photo: { width: '100%', height: 220 },
  price: { ...type.title, color: colors.navy },
  description: { ...type.body, color: colors.textLight },
  group: { marginTop: space.sm },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingBottom: space.sm },
  groupTitle: { fontSize: 17, fontWeight: '800', color: colors.navy },
  groupHint: { fontSize: 13, color: colors.textLight, marginTop: 2 },
  counter: { backgroundColor: colors.gray100, borderRadius: radius.pill, paddingHorizontal: 10, height: 26, justifyContent: 'center' },
  counterText: { fontSize: 12, fontWeight: '700', color: colors.navy },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 50,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray200,
  },
  optionText: { flex: 1, fontSize: 15, color: colors.navy },
  box: {
    width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: colors.gray300,
    alignItems: 'center', justifyContent: 'center',
  },
  note: {
    minHeight: 64, borderRadius: radius.md, backgroundColor: colors.gray100, padding: space.md,
    fontSize: 15, color: colors.navy, textAlignVertical: 'top',
  },
  footer: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray200,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepperButton: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: colors.gray100,
    alignItems: 'center', justifyContent: 'center',
  },
  quantity: { ...type.title, color: colors.navy, minWidth: 22, textAlign: 'center' },
});
