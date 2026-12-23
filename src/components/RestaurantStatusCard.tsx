import { useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { elevation, radius, space } from '../theme/theme';
import { useTheme, type ThemePalette } from '../theme/ThemeContext';
import { useOrdersStore } from '../store/ordersStore';
import { useRestaurantState, type RestaurantState } from '../lib/restaurantOrder';
import { GradientButton } from './GradientButton';

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function text(state: RestaurantState): { title: string; body: string } | null {
  const charged = state.payment === 'held' ? 'Your card is held, not charged yet.' : '';
  switch (state.status) {
    case 'new':
    case 'processing':
      return { title: 'Waiting for the restaurant', body: `They usually answer in a few minutes. ${charged}` };
    case 'awaiting_customer':
      return {
        title: `${state.missing.join(', ')} ran out`,
        body: `Continue without it for ${money(state.newTotalCents ?? state.totalCents)}, or cancel. ` +
          'If you do not answer within 5 minutes the order is cancelled and you are not charged.',
      };
    case 'preparing':
      return {
        title: 'Your food is being prepared',
        body: `${state.prepMinutes ? `About ${state.prepMinutes} minutes to cook. ` : ''}Total charged ${money(state.totalCents)}.`,
      };
    case 'ready':
      return { title: 'Your food is ready', body: `Waiting for pickup. Total charged ${money(state.totalCents)}.` };
    case 'cancelled':
      return {
        title: 'Order cancelled',
        body: `${state.cancelReason ?? 'This order was cancelled'}. ` +
          (state.payment === 'refunded' ? 'Your money is being refunded.' : 'You were not charged.'),
      };
    default:
      return null;
  }
}

/** Renders nothing for orders that do not go through a restaurant tablet. */
export function RestaurantStatusCard({ orderId, orderNumber, onState }: {
  orderId: string;
  /** Shown on the home screen, where the card links to the order. */
  orderNumber?: string | null;
  onState?: (status: RestaurantState['status']) => void;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { state, busy, error, decide } = useRestaurantState(orderId);
  const markCancelled = useOrdersStore((s) => s.markCancelled);
  const keepItems = useOrdersStore((s) => s.keepItems);
  const status = state?.status ?? null;

  useEffect(() => {
    if (state?.keptItemIds && state.subtotalCents != null) {
      keepItems(orderId, state.keptItemIds, state.subtotalCents, state.totalCents);
    }
  }, [state, orderId, keepItems]);

  useEffect(() => {
    onState?.(status);
    if (status === 'cancelled') markCancelled(orderId);
  }, [status, orderId, onState, markCancelled]);

  const content = state ? text(state) : null;
  if (!content) return null;

  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Text style={styles.title}>{content.title}</Text>
      <Text style={styles.body}>{content.body}</Text>
      {state?.status === 'awaiting_customer' ? (
        <View style={{ gap: space.sm }}>
          <GradientButton title="Continue without it" height={46} loading={busy}
            onPress={() => void decide('continue')} />
          <Pressable style={styles.cancel} disabled={busy} onPress={() => void decide('cancel')}
            accessibilityRole="button">
            <Text style={styles.cancelText}>Cancel the order</Text>
          </Pressable>
        </View>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {orderNumber ? (
        <Pressable onPress={() => router.push({ pathname: '/order/[id]', params: { id: orderId } })}
          accessibilityRole="button" style={styles.cancel}>
          <Text style={styles.link}>Order {orderNumber} details</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.white, borderRadius: radius.xl, padding: space.lg, gap: space.sm,
      ...elevation('card', colors.shadow),
    },
    title: { fontSize: 17, fontWeight: '800', color: colors.navy },
    body: { fontSize: 14, lineHeight: 20, color: colors.textLight },
    cancel: { alignItems: 'center', padding: 10 },
    cancelText: { color: colors.danger, fontWeight: '700' },
    link: { color: colors.orange, fontWeight: '700' },
    error: { color: colors.danger, fontSize: 13 },
  });
