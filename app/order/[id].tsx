import { useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Icon } from '../../src/components/ui/Icon';
import type { IoniconName } from '../../src/types';
import { SafeAreaView } from 'react-native-safe-area-context';
import { elevation, radius, space } from '../../src/theme/theme';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { DisplayText } from '../../src/components/DisplayText';
import { RestaurantStatusCard } from '../../src/components/RestaurantStatusCard';
import { OrderReceipt } from '../../src/components/OrderReceipt';
import { OrderReviewCard } from '../../src/components/OrderReviewCard';
import { GradientButton } from '../../src/components/GradientButton';
import { EmptyState } from '../../src/components/ui/EmptyState';
import { IconButton } from '../../src/components/ui/IconButton';
import { OrderProgressBar } from '../../src/components/ui/OrderProgressBar';
import { OrderProofImage } from '../../src/components/OrderProofImage';
import { useOrdersStore } from '../../src/store/ordersStore';
import { isInFlight, needsDriverFollowUp, needsPickupFollowUp, placedAtLabel, statusPresentation } from '../../src/lib/orderFormat';
import type { DeliveryStatus, OrderRecord } from '../../src/types';

/** The delivery's milestones, in order — the same four the customer gets a
 *  push for. Shown as a vertical timeline so a glance says where the order is. */
const STEPS: {
  key: DeliveryStatus;
  label: string;
  detail: string;
  icon: IoniconName;
}[] = [
  {
    key: 'accepted',
    label: 'Driver assigned',
    detail: 'A driver accepted your order.',
    icon: 'person-circle-outline',
  },
  {
    key: 'picked_up',
    label: 'Picked up',
    detail: 'Your order is with the driver and on its way to you.',
    icon: 'bicycle-outline',
  },
  {
    key: 'nearby',
    label: 'Almost there',
    detail: 'Your driver is a few minutes away.',
    icon: 'navigate-outline',
  },
  {
    key: 'arrived',
    label: 'At your door',
    detail: 'Your driver has arrived at your drop-off spot.',
    icon: 'home-outline',
  },
  {
    key: 'delivered',
    label: 'Delivered',
    detail: 'Your order has been dropped off. See the delivery photo below.',
    icon: 'checkmark-circle-outline',
  },
];

const STEP_INDEX: Record<DeliveryStatus, number> = {
  available: -1,
  accepted: 0,
  picked_up: 1,
  nearby: 2,
  arrived: 3,
  delivered: 4,
};

/**
 * One order in full: where it is, what was in it, and what it cost. Reached
 * from the Orders tab and from tapping any delivery-progress push.
 */
export default function OrderDetailScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { id } = useLocalSearchParams<{ id: string }>();

  // Subscribed to the list rather than looked up once, so the timeline advances
  // live while this screen is open (the realtime tracker writes into the store).
  const orders = useOrdersStore((s) => s.orders);
  const syncDeliveryStatus = useOrdersStore((s) => s.syncDeliveryStatus);
  const syncCloudHistory = useOrdersStore((s) => s.syncCloudHistory);
  const order = useMemo(() => orders.find((o) => o.id === id), [orders, id]);

  const [kitchen, setKitchen] = useState<string | null>(null);
  // Until the restaurant accepts there is no driver to track.
  const noDriverYet = kitchen !== null && !['preparing', 'ready'].includes(kitchen);

  // A push can open this screen straight from a cold start, before the store
  // has caught up with what the driver did.
  useEffect(() => {
    void syncCloudHistory().then(syncDeliveryStatus);
  }, [syncCloudHistory, syncDeliveryStatus]);

  if (!order) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Header onBack={() => router.back()} title="Order" styles={styles} colors={colors} />
        <View style={styles.missing}>
          <EmptyState
            icon="help-circle-outline"
            title="Order not found"
            body="This order isn't saved on this device. Orders placed on another phone won't appear here."
            actionLabel="Back to orders"
            onAction={() => router.back()}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Header
        onBack={() => router.back()}
        title={order.orderNumber ?? 'Order'}
        styles={styles}
        colors={colors}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.headline}>
          <DisplayText size={34} weight="black" accessibilityRole="header">
            {statusPresentation(order).label}
          </DisplayText>
          <Text style={styles.placedAt}>
            {order.restaurantName}, placed {placedAtLabel(order.placedAt)}
          </Text>
          {isInFlight(order) ? (
            <View style={{ marginTop: space.sm }}>
              <OrderProgressBar status={order.deliveryStatus} />
            </View>
          ) : null}
        </View>

        <RestaurantStatusCard orderId={order.id} onState={setKitchen} />

        {needsPickupFollowUp(order) ? (
          <View style={styles.followUpCard}>
            <Icon name="information-circle-outline" size={22} color={colors.navy} />
            <View style={styles.followUpText}>
              <Text style={styles.followUpTitle}>No pickup update yet</Text>
              <Text style={styles.followUpBody}>
                We haven’t received a pickup update from the driver. You can message the driver or contact support about this order.
              </Text>
            </View>
          </View>
        ) : null}

        {!noDriverYet && needsDriverFollowUp(order) ? (
          <View style={styles.followUpCard}>
            <Icon name="information-circle-outline" size={22} color={colors.navy} />
            <View style={styles.followUpText}>
              <Text style={styles.followUpTitle}>Still waiting for a driver</Text>
              <Text style={styles.followUpBody}>
                Your order has not been accepted by a driver. Contact support so we can check it with the restaurant.
              </Text>
            </View>
          </View>
        ) : null}

        {noDriverYet ? null : <DeliveryTimeline order={order} styles={styles} colors={colors} />}

        {/* The driver's pickup photo. */}
        {order.pickupPhotoURL ? (
          <View style={styles.photoCard}>
            <Text style={styles.photoLabel}>Your order at pickup</Text>
            <OrderProofImage reference={order.pickupPhotoURL} orderId={order.id} style={styles.photo} />
            <Text style={styles.photoHint}>
              Your driver took this when they collected your order.
            </Text>
          </View>
        ) : null}

        {order.dropoffPhotoURL ? (
          <View style={styles.photoCard}>
            <Text style={styles.photoLabel}>Your order at drop-off</Text>
            <OrderProofImage reference={order.dropoffPhotoURL} orderId={order.id} style={styles.photo} />
            <Text style={styles.photoHint}>Your driver took this photo when they delivered your order.</Text>
          </View>
        ) : null}

        <OrderReceipt order={order} />
        <OrderReviewCard order={order} />
        <GradientButton title="Get help with this order" icon="help-circle-outline"
          onPress={() => router.push({ pathname: '/support', params: { orderId: order.id } })} />

        {/* Chat only exists once a driver has claimed the order — before that
            there's no one on the other end of the thread. */}
        {order.deliveryStatus && order.deliveryStatus !== 'available' && isInFlight(order) ? (
          <GradientButton
            title="Chat with driver"
            icon="chatbubble-ellipses"
            onPress={() => router.push({ pathname: '/chat', params: { orderId: order.id } })}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function DeliveryTimeline({
  order,
  styles,
  colors,
}: {
  order: OrderRecord;
  styles: ReturnType<typeof makeStyles>;
  colors: ThemePalette;
}) {
  const current = order.deliveryStatus ? STEP_INDEX[order.deliveryStatus] : -1;

  return (
    <View style={styles.timelineCard}>
      <Text style={styles.timelineTitle}>Delivery progress</Text>
      {current < 0 ? (
        <Text style={styles.timelineWaiting}>
          Waiting for a driver to pick up your order. We'll notify you the moment one does.
        </Text>
      ) : null}

      {STEPS.map((step, i) => {
        const done = i <= current;
        const active = i === current;
        return (
          <View key={step.key} style={styles.stepRow}>
            <View style={styles.stepRail}>
              <View style={[styles.stepNode, done && styles.stepNodeDone]}>
                <Icon
                  name={step.icon}
                  size={14}
                  color={done ? colors.onAccent : colors.gray400}
                />
              </View>
              {i < STEPS.length - 1 ? (
                <View style={[styles.stepLine, i < current && styles.stepLineDone]} />
              ) : null}
            </View>
            <View style={styles.stepText}>
              <Text style={[styles.stepLabel, done && styles.stepLabelDone]}>{step.label}</Text>
              {active || done ? <Text style={styles.stepDetail}>{step.detail}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Header({
  onBack,
  title,
  styles,
  colors,
}: {
  onBack: () => void;
  title: string;
  styles: ReturnType<typeof makeStyles>;
  colors: ThemePalette;
}) {
  return (
    <View style={styles.header}>
      <IconButton icon="chevron-back" accessibilityLabel="Back" onPress={onBack} color={colors.navy} />
      <Text style={styles.headerTitle} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.backBtn} />
    </View>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.offWhite },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: space.lg,
      paddingVertical: space.sm,
    },
    headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', color: colors.navy },
    backBtn: { width: 40 },
    scroll: { padding: space.lg, paddingTop: space.sm, gap: space.lg, paddingBottom: 48 },
    headline: { gap: 6, paddingBottom: space.sm },
    placedAt: { fontSize: 14, color: colors.textLight },
    followUpCard: {
      flexDirection: 'row', gap: space.sm, padding: space.lg,
      borderRadius: radius.xl, backgroundColor: colors.white,
      ...elevation('card', colors.shadow),
    },
    followUpText: { flex: 1, gap: 4 },
    followUpTitle: { fontSize: 15, fontWeight: '800', color: colors.navy },
    followUpBody: { fontSize: 13, lineHeight: 19, color: colors.textLight },
    timelineCard: {
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      padding: space.lg,
      gap: 4,
      ...elevation('card', colors.shadow),
    },
    timelineTitle: { fontSize: 15, fontWeight: '800', color: colors.navy, marginBottom: 6 },
    timelineWaiting: { fontSize: 13, color: colors.textLight, marginBottom: 10, lineHeight: 19 },
    stepRow: { flexDirection: 'row', gap: 12 },
    stepRail: { alignItems: 'center', width: 30 },
    stepNode: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.gray100,
      borderWidth: 2,
      borderColor: colors.gray200,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepNodeDone: { backgroundColor: colors.orange, borderColor: colors.orange },
    stepLine: { width: 2, flex: 1, minHeight: 18, backgroundColor: colors.gray200 },
    stepLineDone: { backgroundColor: colors.orange },
    stepText: { flex: 1, paddingBottom: 16, gap: 2 },
    stepLabel: { fontSize: 14, fontWeight: '700', color: colors.gray400, marginTop: 4 },
    stepLabelDone: { color: colors.navy },
    stepDetail: { fontSize: 12.5, color: colors.textLight, lineHeight: 18 },
    photoCard: {
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      padding: space.lg,
      gap: 10,
      ...elevation('card', colors.shadow),
    },
    photoLabel: { fontSize: 15, fontWeight: '800', color: colors.navy },
    photo: { width: '100%', height: 200, borderRadius: radius.md, backgroundColor: colors.gray100 },
    photoHint: { fontSize: 12.5, color: colors.textLight, lineHeight: 18 },
    missing: { flex: 1, justifyContent: 'center', paddingBottom: 80 },
  });
