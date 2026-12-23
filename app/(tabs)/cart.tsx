import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Icon } from '../../src/components/ui/Icon';
import { SafeAreaView } from 'react-native-safe-area-context';
import { elevation, radius, space } from '../../src/theme/theme';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { DisplayText } from '../../src/components/DisplayText';
import { GradientButton } from '../../src/components/GradientButton';
import { RemoteImage } from '../../src/components/RemoteImage';
import { CartNotice } from '../../src/components/CartNotice';
import { ConfirmModal } from '../../src/components/ConfirmModal';
import { BottomSheet } from '../../src/components/ui/BottomSheet';
import { PressableScale } from '../../src/components/ui/PressableScale';
import { Chip } from '../../src/components/ui/Chip';
import { EmptyState } from '../../src/components/ui/EmptyState';
import { QuantityStepper } from '../../src/components/ui/QuantityStepper';
import { needsChoices, optionsFor, requestText } from '../../src/data/itemOptions';
import { alTaib, restaurantById } from '../../src/data/restaurants';
import { itemFit } from '../../src/components/ui/photoFit';
import { useCartStore } from '../../src/store/cartStore';
import { useAddressStore, addressDisplayName } from '../../src/store/addressStore';
import { useAuthStore } from '../../src/store/authStore';
import { serverCartEnabled } from '../../src/lib/serverCart';
import { placeOrder } from '../../src/lib/placeOrder';
import { isValidDeliveryLocation } from '../../src/lib/deliveryLocation';
// Goer chatbot disabled for now.
// import { GoerFab } from '../../src/components/goer/GoerFab';

/** DoorDash-style tip presets, as a percentage of the food subtotal. */
const TIP_PRESETS = [0, 15, 18, 20, 25] as const;
const DEFAULT_TIP_PERCENT = 18;
const round2 = (n: number) => Math.round(n * 100) / 100;

export default function CartScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const lines = useCartStore((s) => s.lines);
  const add = useCartStore((s) => s.add);
  const decrement = useCartStore((s) => s.decrement);
  const subtotal = useCartStore((s) => s.subtotal());
  const deliveryFee = useCartStore((s) => s.deliveryFee());
  const cartRestaurantID = useCartStore((s) => s.restaurantID);
  const cartRevision = useCartStore((s) => s.revision);
  const cartBusy = useCartStore((s) => s.busy);
  const requests = useCartStore((s) => s.requests);
  const [problem, setProblem] = useState<string | null>(null);

  const savedAddresses = useAddressStore((s) => s.allAddresses);
  const mainAddress = useAddressStore((s) => s.defaultAddress);
  // The address for this order only; null follows the customer's main address.
  const [orderAddressId, setOrderAddressId] = useState<string | null>(null);
  const [choosingAddress, setChoosingAddress] = useState(false);
  const deliverTo = savedAddresses.find((a) => a.id === orderAddressId) ?? mainAddress;
  const currentUser = useAuthStore((s) => s.currentUser);

  const [processing, setProcessing] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  // Tip is either one of the % presets or a custom dollar amount.
  const [tipPercent, setTipPercent] = useState<number | null>(DEFAULT_TIP_PERCENT);
  const [customTip, setCustomTip] = useState('');

  const tip = useMemo(() => {
    if (tipPercent === null) {
      const parsed = parseFloat(customTip);
      return Number.isFinite(parsed) && parsed > 0 ? round2(parsed) : 0;
    }
    return round2((subtotal * tipPercent) / 100);
  }, [tipPercent, customTip, subtotal]);

  const total = round2(subtotal + deliveryFee + tip);
  const hasValidLocation = isValidDeliveryLocation(deliverTo);
  const openAddressForm = () => {
    // A newly added address becomes the main one, so follow it.
    setOrderAddressId(null);
    setChoosingAddress(false);
    router.push({ pathname: '/address', params: { add: '1', from: 'cart', ...(savedAddresses.length ? {} : { locate: '1' }) } });
  };

  // Checkout is gated on a verified delivery location: no valid address, no
  // confirm dialog — the user is routed to the Address screen instead.
  const startCheckout = () => {
    const cart = useCartStore.getState();
    if (serverCartEnabled && (cart.busy || cart.pending || cart.revision === null)) {
      setProblem(cart.busy ? 'Still updating your cart. Try again in a moment.' : 'Refresh your cart above, then place your order.');
      return;
    }
    const incomplete = lines.find((line) => needsChoices(line.item, requests[line.item.id]));
    if (incomplete) {
      router.push({ pathname: '/restaurant/[id]', params: { id: cartRestaurantID ?? alTaib.id, item: incomplete.item.id } });
      return;
    }
    setProblem(null);
    if (!isValidDeliveryLocation(deliverTo)) {
      openAddressForm();
      return;
    }
    setConfirmVisible(true);
  };

  const submitOrder = async () => {
    if (lines.length === 0 || processing) return;
    const deliveryAddress = deliverTo;
    if (!isValidDeliveryLocation(deliveryAddress)) {
      openAddressForm();
      return;
    }
    setProcessing(true);

    const result = await placeOrder({
      lines,
      subtotal,
      deliveryFee,
      tip,
      total,
      restaurantID: cartRestaurantID,
      deliveryAddress,
      customer: currentUser,
      cartRevision: cartRevision ?? undefined,
    });

    setProcessing(false);
    if (useAuthStore.getState().currentUser?.email !== currentUser?.email) return;
    if (result.ok) {
      setOrderAddressId(null);
      // Paid but undispatched: the money is gone, so this must never look like
      // a failure the user should retry. The confirmation screen says so.
      // Replace (not push) so the hardware back button can't return to the
      // now-paid, cleared cart. The id lets the confirmation screen show this
      // exact order rather than guessing at the newest one.
      router.replace({ pathname: '/order-confirmed', params: { id: result.orderId, ...(result.warning ? { notice: result.warning } : {}) } });
    } else if (result.canceled) {
      // User dismissed the payment sheet. Nothing was charged and the cart is
      // untouched — say nothing and leave them on it.
    } else {
      setProblem(result.error);
    }
  };

  const restaurant = cartRestaurantID ? restaurantById(cartRestaurantID) : undefined;
  const itemTotal = lines.reduce((n, l) => n + l.quantity, 0);

  if (lines.length === 0) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.titleBar}>
          <DisplayText size={36} weight="black" accessibilityRole="header">
            Cart
          </DisplayText>
        </View>
        <CartNotice />
        <View style={styles.empty}>
          <EmptyState
            icon="bag-handle-outline"
            title="Your cart is empty"
            body="Add a few dishes from a restaurant and they'll show up here."
            actionLabel="Browse restaurants"
            onAction={() => router.push('/(tabs)')}
          />
        </View>
        {/* <GoerFab /> */}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.titleBar}>
        <DisplayText size={36} weight="black" accessibilityRole="header">
          Cart
        </DisplayText>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <CartNotice />

        {/* Items, grouped under the restaurant they're from */}
        <View style={styles.card}>
          {restaurant ? (
            <Pressable
              style={styles.storeRow}
              onPress={() => router.push(`/restaurant/${restaurant.id}`)}
              accessibilityRole="button"
              accessibilityLabel={`${restaurant.name}. Add more items`}
            >
              <RemoteImage
                urlString={restaurant.logoURL}
                fallbackIcon={restaurant.heroIcon}
                style={styles.storeLogo}
                borderRadius={20}
                iconSize={16}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.storeName}>{restaurant.name}</Text>
                <Text style={styles.storeMeta}>
                  {itemTotal} item{itemTotal === 1 ? '' : 's'}
                </Text>
              </View>
              <View style={styles.addMore}>
                <Icon name="add" size={16} color={colors.navy} />
                <Text style={styles.addMoreText}>Add items</Text>
              </View>
            </Pressable>
          ) : null}
          {lines.map((line, i) => (
            <View
              key={line.item.id}
              style={[styles.row, (i > 0 || restaurant) && styles.rowDivider]}
            >
              <RemoteImage
                urlString={line.item.imageURL}
                fallbackIcon={line.item.icon}
                style={styles.rowImage}
                iconSize={20}
                borderRadius={radius.md}
                fit={itemFit(line.item)}
                inset={6}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.rowName} numberOfLines={2}>
                  {line.item.name}
                </Text>
                {needsChoices(line.item, requests[line.item.id]) ? (
                  <Text style={[styles.rowNote, { color: colors.danger }]}>Choose what goes in before you order</Text>
                ) : requestText(requests[line.item.id]) ? (
                  <Text style={styles.rowNote} numberOfLines={3}>{requestText(requests[line.item.id])}</Text>
                ) : null}
                {optionsFor(line.item) ? (
                  <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel={`Edit choices for ${line.item.name}`}
                    onPress={() => router.push({ pathname: '/restaurant/[id]', params: { id: cartRestaurantID ?? alTaib.id, item: line.item.id } })}>
                    <Text style={styles.rowEdit}>Edit choices</Text>
                  </Pressable>
                ) : null}
                <Text style={styles.rowPrice}>${(line.item.price * line.quantity).toFixed(2)}</Text>
              </View>
              <QuantityStepper
                quantity={line.quantity}
                onAdd={() => add(line.item)}
                onRemove={() => decrement(line.item)}
                itemName={line.item.name}
                size="sm"
                trashAtOne
              />
            </View>
          ))}
        </View>

        {/* Delivery */}
        <Text style={styles.cardTitle}>Delivery</Text>
        <Pressable
          style={[styles.card, styles.addressCard]}
          onPress={() => (savedAddresses.length > 0 ? setChoosingAddress(true) : openAddressForm())}
          accessibilityRole="button"
          accessibilityLabel={
            hasValidLocation && deliverTo
              ? `Deliver to ${deliverTo.addressLine}. Change`
              : 'Add a delivery address'
          }
        >
          <View
            style={[
              styles.iconTile,
              { backgroundColor: hasValidLocation ? colors.orangeTint : colors.dangerTint },
            ]}
          >
            <Icon
              name={hasValidLocation ? 'location' : 'alert-circle'}
              size={20}
              color={hasValidLocation ? colors.orange : colors.danger}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text
              style={[styles.addressTitle, !hasValidLocation && { color: colors.danger }]}
              numberOfLines={1}
            >
              {hasValidLocation && deliverTo
                ? deliverTo.addressLine
                : 'Add a delivery address'}
            </Text>
            <Text style={styles.addressSub} numberOfLines={1}>
              {hasValidLocation && deliverTo
                ? deliverTo.deliveryPreference
                : 'Needed before you can place your order'}
            </Text>
          </View>
          <Icon name="chevron-forward" size={18} color={colors.gray400} />
        </Pressable>

        {/* Tip your driver (DoorDash-style) */}
        <Text style={styles.cardTitle}>Tip your driver</Text>
        <View style={styles.card}>
          <Text style={styles.tipSub}>100% of your tip goes to the driver.</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.tipScroller}
            contentContainerStyle={styles.tipRow}
          >
            {TIP_PRESETS.map((pct) => (
              <Chip
                key={pct}
                label={pct === 0 ? 'None' : `${pct}%`}
                sublabel={pct !== 0 ? `$${round2((subtotal * pct) / 100).toFixed(2)}` : undefined}
                active={tipPercent === pct}
                tall
                onPress={() => {
                  setTipPercent(pct);
                  setCustomTip('');
                }}
              />
            ))}
            <Chip
              label="Custom"
              tall
              active={tipPercent === null}
              onPress={() => setTipPercent(null)}
            />
          </ScrollView>
          {tipPercent === null ? (
            <View style={styles.customTipRow}>
              <Text style={styles.customTipDollar}>$</Text>
              <TextInput
                placeholder="0.00"
                placeholderTextColor={colors.gray400}
                value={customTip}
                onChangeText={setCustomTip}
                keyboardType="decimal-pad"
                style={styles.customTipInput}
                accessibilityLabel="Custom tip amount"
                autoFocus
              />
            </View>
          ) : null}
        </View>

        {/* Summary */}
        <Text style={styles.cardTitle}>Summary</Text>
        <View style={[styles.card, { gap: space.md }]}>
          <SummaryRow label="Subtotal" value={subtotal} styles={styles} />
          <SummaryRow label="Delivery fee" value={deliveryFee} styles={styles} />
          <SummaryRow label="Driver tip" value={tip} styles={styles} />
          <View style={styles.divider} />
          <SummaryRow label="Total" value={total} emphasized styles={styles} />
        </View>
      </ScrollView>

      <View style={styles.checkoutBar}>
        {problem ? <Text style={styles.problem} accessibilityLiveRegion="polite">{problem}</Text> : null}
        <GradientButton
          title="Place order"
          trailing={`$${total.toFixed(2)}`}
          loading={processing}
          disabled={cartBusy}
          onPress={startCheckout}
        />
      </View>

      {/* Lifted clear of the summary/checkout bar below. */}
      {/* <GoerFab bottomOffset={210} /> */}

      <BottomSheet visible={choosingAddress} onClose={() => setChoosingAddress(false)}>
        <DisplayText size={28} weight="bold" accessibilityRole="header">Deliver this order to</DisplayText>
        <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ paddingVertical: space.md }}>
          {savedAddresses.map((address) => {
            const chosen = address.id === deliverTo?.id;
            return (
              <PressableScale
                key={address.id}
                haptic
                style={[styles.pick, chosen && { borderColor: colors.orange }]}
                onPress={() => { setOrderAddressId(address.id); setProblem(null); setChoosingAddress(false); }}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen }}
                accessibilityLabel={`${addressDisplayName(address)}, ${address.addressLine}`}
              >
                <Icon name={address.personalLabel === 'Work' ? 'briefcase' : address.personalLabel === 'Home' ? 'home' : 'location'}
                  size={18} color={chosen ? colors.orange : colors.navy} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.addressTitle}>{addressDisplayName(address)}</Text>
                  <Text style={styles.addressSub} numberOfLines={1}>
                    {[address.addressLine, address.apartmentSuite, address.postalCode].filter(Boolean).join(', ')}
                  </Text>
                </View>
                {chosen ? <Icon name="checkmark-circle" size={22} color={colors.orange} /> : null}
              </PressableScale>
            );
          })}
        </ScrollView>
        <PressableScale style={styles.pickNew} onPress={openAddressForm} accessibilityRole="button">
          <Icon name="add" size={18} color={colors.orangeDark} />
          <Text style={styles.pickNewText}>Add a new address</Text>
        </PressableScale>
      </BottomSheet>

      <ConfirmModal
        visible={confirmVisible}
        title="Place your order?"
        message={`You're about to order ${lines.reduce((n, l) => n + l.quantity, 0)} item${
          lines.reduce((n, l) => n + l.quantity, 0) === 1 ? '' : 's'
        } for $${total.toFixed(2)} (incl. $${tip.toFixed(2)} tip), delivered to ${deliverTo?.addressLine ?? 'your address'}.`}
        confirmLabel="Yes, Order"
        cancelLabel="Not yet"
        onCancel={() => setConfirmVisible(false)}
        onConfirm={() => {
          setConfirmVisible(false);
          void submitOrder();
        }}
      />
    </SafeAreaView>
  );
}

function SummaryRow({
  label,
  value,
  emphasized,
  styles,
}: {
  label: string;
  value: number;
  emphasized?: boolean;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <View style={styles.summaryRow}>
      <Text style={[styles.summaryLabel, emphasized && styles.summaryStrong]}>{label}</Text>
      <Text style={[styles.summaryValue, emphasized && styles.summaryStrong]}>
        ${value.toFixed(2)}
      </Text>
    </View>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.offWhite },
    titleBar: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.sm },
    scroll: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
    empty: { flex: 1, justifyContent: 'center', paddingBottom: 80 },
    card: {
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      padding: space.lg,
      ...elevation('card', colors.shadow),
    },
    cardTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.navy,
      marginTop: space.xxl,
      marginBottom: space.md,
    },
    storeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      paddingBottom: space.md,
    },
    storeLogo: { width: 40, height: 40 },
    storeName: { fontSize: 16, fontWeight: '800', color: colors.navy },
    storeMeta: { fontSize: 13, color: colors.textLight },
    addMore: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.gray100,
      paddingHorizontal: 12,
      height: 32,
      borderRadius: radius.pill,
    },
    addMoreText: { fontSize: 13, fontWeight: '700', color: colors.navy },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
    rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray200 },
    rowImage: { width: 56, height: 56 },
    rowName: { fontSize: 15, fontWeight: '700', color: colors.navy },
    rowNote: { fontSize: 13, lineHeight: 18, color: colors.textLight },
    rowEdit: { fontSize: 13, fontWeight: '700', color: colors.orangeDark, paddingVertical: 2 },
    problem: { fontSize: 14, lineHeight: 20, color: colors.danger, marginBottom: space.md },
    rowPrice: { fontSize: 14, color: colors.textLight, fontWeight: '600' },
    addressCard: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    iconTile: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pick: {
      flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, marginBottom: space.sm,
      borderRadius: radius.lg, borderWidth: 2, borderColor: colors.gray200,
    },
    pickNew: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, height: 48 },
    pickNewText: { fontSize: 15, fontWeight: '700', color: colors.orangeDark },
    addressTitle: { fontSize: 15, fontWeight: '700', color: colors.navy },
    addressSub: { fontSize: 13, color: colors.textLight, marginTop: 2 },
    tipSub: { fontSize: 13, color: colors.textLight },
    tipScroller: { marginHorizontal: -space.lg, marginTop: space.md },
    tipRow: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg },
    customTipRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.gray100,
      borderRadius: radius.md,
      paddingHorizontal: 14,
      marginTop: space.md,
    },
    customTipDollar: { fontSize: 16, fontWeight: '700', color: colors.navy },
    customTipInput: {
      flex: 1,
      paddingVertical: 12,
      paddingHorizontal: 6,
      fontSize: 16,
      color: colors.navy,
    },
    summaryRow: { flexDirection: 'row', justifyContent: 'space-between' },
    summaryLabel: { fontSize: 15, color: colors.textLight },
    summaryValue: { fontSize: 15, color: colors.navy, fontWeight: '600' },
    summaryStrong: { fontSize: 17, fontWeight: '800', color: colors.navy },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.gray300 },
    checkoutBar: {
      backgroundColor: colors.white,
      paddingHorizontal: space.lg,
      paddingTop: space.md,
      paddingBottom: space.lg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.gray200,
    },
  });
