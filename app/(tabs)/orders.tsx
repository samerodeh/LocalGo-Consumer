import { useCallback, useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Icon } from '../../src/components/ui/Icon';
import { SafeAreaView } from 'react-native-safe-area-context';
import { elevation, radius, space } from '../../src/theme/theme';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { DisplayText } from '../../src/components/DisplayText';
import { OrderStatusBadge } from '../../src/components/OrderStatusBadge';
import { RemoteImage } from '../../src/components/RemoteImage';
import { EmptyState } from '../../src/components/ui/EmptyState';
import { OrderProgressBar } from '../../src/components/ui/OrderProgressBar';
import { PressableScale } from '../../src/components/ui/PressableScale';
import { restaurantById } from '../../src/data/restaurants';
import { useOrdersStore } from '../../src/store/ordersStore';
import {
  isInFlight,
  itemCountLabel,
  money,
  placedAtLabel,
  statusPresentation,
} from '../../src/lib/orderFormat';
import type { OrderRecord } from '../../src/types';

/**
 * The customer's order history. In-flight orders sit at the top under "Active"
 * so the thing they're waiting on is the first thing they see; everything else
 * is a scrollable record of past orders. Tapping any of them opens the full
 * receipt.
 *
 * Cached per account for offline reading; when signed in it restores paid
 * orders from the server, including orders placed on another device.
 */
export default function OrdersScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const orders = useOrdersStore((s) => s.orders);
  const historyError = useOrdersStore((s) => s.historyError);
  const syncDeliveryStatus = useOrdersStore((s) => s.syncDeliveryStatus);
  const syncCloudHistory = useOrdersStore((s) => s.syncCloudHistory);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(useCallback(() => {
    void syncCloudHistory().then(syncDeliveryStatus);
  }, [syncCloudHistory, syncDeliveryStatus]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await syncCloudHistory();
    await syncDeliveryStatus();
    setRefreshing(false);
  }, [syncCloudHistory, syncDeliveryStatus]);

  const { active, past } = useMemo(() => {
    const active: OrderRecord[] = [];
    const past: OrderRecord[] = [];
    for (const order of orders) (isInFlight(order) ? active : past).push(order);
    return { active, past };
  }, [orders]);

  const open = (order: OrderRecord) =>
    router.push({ pathname: '/order/[id]', params: { id: order.id } });

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.titleBar}>
        <DisplayText size={36} weight="black" accessibilityRole="header">
          Orders
        </DisplayText>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.orange} />
        }
      >
        {historyError ? <Text style={{ color: colors.textLight }}>{historyError}</Text> : null}
        {orders.length === 0 ? (
          <View style={styles.empty}>
            <EmptyState
              icon="receipt-outline"
              title="No orders yet"
              body="When you place an order, you can follow it here and find the receipt later."
              actionLabel="Browse restaurants"
              onAction={() => router.push('/(tabs)')}
            />
          </View>
        ) : (
          <>
            {active.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>On the way</Text>
                {active.map((order) => (
                  <OrderRow key={order.id} order={order} onPress={open} styles={styles} colors={colors} live />
                ))}
              </View>
            ) : null}

            {past.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>
                  {active.length > 0 ? 'Past orders' : 'Your orders'}
                </Text>
                {past.map((order) => (
                  <OrderRow key={order.id} order={order} onPress={open} styles={styles} colors={colors} />
                ))}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** One order in the list: who it was from, when, what it cost, and where it
 *  got to. Enough to recognise an order without opening it. Live orders also
 *  show a progress bar and their current status as the headline. */
function OrderRow({
  order,
  onPress,
  styles,
  colors,
  live = false,
}: {
  order: OrderRecord;
  onPress: (order: OrderRecord) => void;
  styles: ReturnType<typeof makeStyles>;
  colors: ThemePalette;
  live?: boolean;
}) {
  const restaurant = restaurantById(order.restaurantID);
  return (
    <PressableScale
      style={styles.card}
      onPress={() => onPress(order)}
      accessibilityRole="button"
      accessibilityLabel={`${order.restaurantName}, ${money(order.totalCents)}, ${statusPresentation(order).label}`}
    >
      <View style={styles.cardTop}>
        <RemoteImage
          urlString={restaurant?.logoURL ?? null}
          fallbackIcon={restaurant?.heroIcon ?? 'storefront-outline'}
          style={styles.logo}
          borderRadius={24}
          iconSize={18}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.restaurant} numberOfLines={1}>
            {order.restaurantName}
          </Text>
          <Text style={styles.meta}>
            {placedAtLabel(order.placedAt)}, {itemCountLabel(order)}
          </Text>
        </View>
        <Text style={styles.total}>{money(order.totalCents)}</Text>
      </View>

      {live ? (
        <View style={styles.liveBlock}>
          <Text style={styles.liveStatus}>{statusPresentation(order).label}</Text>
          <OrderProgressBar status={order.deliveryStatus} />
        </View>
      ) : (
        /* The first couple of items, so the row is recognisable at a glance. */
        <Text style={styles.items} numberOfLines={1}>
          {order.items.map((item) => `${item.quantity}× ${item.name}`).join(', ')}
        </Text>
      )}

      <View style={styles.cardBottom}>
        {live ? (
          <Text style={styles.items} numberOfLines={1}>
            {order.items.map((item) => `${item.quantity}× ${item.name}`).join(', ')}
          </Text>
        ) : (
          <OrderStatusBadge order={order} />
        )}
        <View style={styles.cardBottomRight}>
          {order.orderNumber ? (
            <Text style={styles.orderNumber}>{order.orderNumber}</Text>
          ) : null}
          <Icon name="chevron-forward" size={16} color={colors.gray400} />
        </View>
      </View>
    </PressableScale>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.offWhite },
    titleBar: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.sm },
    scroll: { padding: space.lg, paddingTop: space.xs, gap: space.xxl, paddingBottom: space.xxxl, flexGrow: 1 },
    section: { gap: space.md },
    sectionTitle: { fontSize: 17, fontWeight: '800', color: colors.navy },
    card: {
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      padding: space.lg,
      gap: space.md,
      ...elevation('card', colors.shadow),
    },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    logo: { width: 48, height: 48 },
    restaurant: { fontSize: 16, fontWeight: '800', color: colors.navy },
    meta: { fontSize: 13, color: colors.textLight },
    total: { fontSize: 16, fontWeight: '800', color: colors.navy },
    liveBlock: { gap: space.sm },
    liveStatus: { fontSize: 15, fontWeight: '700', color: colors.orangeDark },
    items: { flex: 1, fontSize: 13, color: colors.textLight },
    cardBottom: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.gray200,
      paddingTop: space.md,
    },
    cardBottomRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    orderNumber: { fontSize: 13, color: colors.textLight, fontWeight: '600' },
    empty: { flex: 1, justifyContent: 'center', paddingBottom: 80 },
  });
