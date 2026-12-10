import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeContext';
import { radius, space } from '../src/theme/theme';
import { myMerchants, myMerchantOrders, myMerchantSales, myMerchantPerformance, saveMyMerchant,
  type ManagedMerchant, type MerchantOrder, type MerchantSales, type MerchantPerformance } from '../src/lib/merchants';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
type Hours = NonNullable<ManagedMerchant['opening_hours']>;

export default function MerchantManageScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [merchants, setMerchants] = useState<ManagedMerchant[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, { cuisine: string; local: boolean; hours: Record<string, string> }>>({});
  const [orders, setOrders] = useState<Record<string, MerchantOrder[]>>({});
  const [orderErrors, setOrderErrors] = useState<Record<string, string>>({});
  const [sales, setSales] = useState<Record<string, MerchantSales>>({});
  const [performance, setPerformance] = useState<Record<string, MerchantPerformance>>({});

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const rows = await myMerchants();
      setMerchants(rows);
      const [orderResults, salesResults, performanceResults] = await Promise.all([
        Promise.allSettled(rows.map((row) => myMerchantOrders(row.id))),
        Promise.allSettled(rows.map((row) => myMerchantSales(row.id))),
        Promise.allSettled(rows.map((row) => myMerchantPerformance(row.id))),
      ]);
      setOrders(Object.fromEntries(rows.map((row, index) => [row.id,
        orderResults[index].status === 'fulfilled' ? orderResults[index].value : [],
      ])));
      setOrderErrors(Object.fromEntries(rows.flatMap((row, index) =>
        orderResults[index].status === 'rejected' ? [[row.id, 'Could not load paid orders.']] : [])));
      setSales(Object.fromEntries(rows.flatMap((row, index) =>
        salesResults[index].status === 'fulfilled' ? [[row.id, salesResults[index].value]] : [])));
      setPerformance(Object.fromEntries(rows.flatMap((row, index) =>
        performanceResults[index].status === 'fulfilled' ? [[row.id, performanceResults[index].value]] : [])));
      setEdits(Object.fromEntries(rows.map((row) => [row.id, {
        cuisine: row.cuisine,
        local: row.local_business_opt_in,
        hours: Object.fromEntries(DAYS.map((day) => [day,
          row.opening_hours?.[day]?.map((window) => `${window.open}-${window.close}`).join(', ') ?? '',
        ])),
      }])));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load merchants.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async (merchant: ManagedMerchant) => {
    const edit = edits[merchant.id];
    if (!edit || busy) return;
    const hours: Hours = {};
    for (const day of DAYS) {
      const value = edit.hours[day].trim();
      if (!value) continue;
      const windows = value.split(',').map((part) => {
        const match = part.trim().match(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/);
        return match ? { open: match[0].slice(0, 5), close: match[0].slice(6) } : null;
      });
      if (windows.length > 3 || windows.some((window) => !window || window.close <= window.open)) {
        setError(`Check ${day.toUpperCase()} hours. Use 09:00-17:00, with up to three comma-separated windows.`);
        return;
      }
      hours[day] = windows as { open: string; close: string }[];
    }
    setBusy(merchant.id); setError(null); setNotice(null);
    try {
      const saved = await saveMyMerchant(merchant.id, {
        cuisine: edit.cuisine.trim(), local_business_opt_in: edit.local,
        opening_hours: Object.keys(hours).length ? hours : null,
      });
      setMerchants((old) => old.map((row) => row.id === saved.id ? saved : row));
      setNotice(`${saved.name} saved.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save merchant.'); }
    finally { setBusy(null); }
  };

  const inputStyle = { borderWidth: 1, borderColor: colors.gray300, borderRadius: radius.md,
    paddingHorizontal: space.md, minHeight: 44, backgroundColor: colors.white, color: colors.navy };
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.offWhite }} edges={['top']}>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: space.xxl }}>
      <Pressable onPress={() => router.back()} accessibilityRole="button"><Text style={{ color: colors.orange }}>← Back</Text></Pressable>
      <Text style={{ fontSize: 28, fontWeight: '800', color: colors.navy }}>Your businesses</Text>
      <Text style={{ color: colors.textLight }}>Manage your public description and hours. LocalGO staff control publication.</Text>
      {loading ? <ActivityIndicator color={colors.orange} /> : null}
      {!loading && !merchants.length && !error ? <Text style={{ color: colors.textLight }}>No business is linked to this account yet. Contact LocalGO support to claim yours.</Text> : null}
      {merchants.map((merchant) => {
        const edit = edits[merchant.id];
        if (!edit) return null;
        return <View key={merchant.id} style={{ padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.white, gap: space.md }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: colors.navy }}>{merchant.name}</Text>
          <Text style={{ color: colors.textLight }}>{merchant.address} · {merchant.publication_status}</Text>
          <Text style={{ color: colors.navy }}>Cuisine or category</Text>
          <TextInput value={edit.cuisine} accessibilityLabel={`${merchant.name} cuisine`}
            onChangeText={(value) => setEdits((old) => ({ ...old, [merchant.id]: { ...edit, cuisine: value } }))}
            style={inputStyle} maxLength={120} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.navy, flex: 1 }}>Show in Support local businesses</Text>
            <Switch value={edit.local} onValueChange={(value) => setEdits((old) => ({ ...old, [merchant.id]: { ...edit, local: value } }))} />
          </View>
          <Text style={{ color: colors.textLight }}>Hours: 24-hour time, for example 09:00-17:00. Leave a day blank when closed.</Text>
          {DAYS.map((day) => <View key={day} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Text style={{ color: colors.navy, width: 40 }}>{day.toUpperCase()}</Text>
            <TextInput value={edit.hours[day]} accessibilityLabel={`${merchant.name} ${day} hours`}
              placeholder="09:00-17:00" placeholderTextColor={colors.textLight}
              onChangeText={(value) => setEdits((old) => ({ ...old, [merchant.id]: { ...edit, hours: { ...edit.hours, [day]: value } } }))}
              style={[inputStyle, { flex: 1 }]} />
          </View>)}
          <Pressable disabled={busy !== null} onPress={() => void save(merchant)} accessibilityRole="button"
            style={{ backgroundColor: colors.orange, borderRadius: radius.md, padding: space.md, alignItems: 'center' }}>
            <Text style={{ color: colors.white, fontWeight: '700' }}>{busy === merchant.id ? 'Saving…' : 'Save profile'}</Text>
          </Pressable>
          {merchant.merchant_type === 'restaurant' ? <Pressable
            onPress={() => router.push(`/merchant-menu/${merchant.id}`)} accessibilityRole="button"
            style={{ borderWidth: 1, borderColor: colors.orange, borderRadius: radius.md, padding: space.md, alignItems: 'center' }}>
            <Text style={{ color: colors.orange, fontWeight: '700' }}>Manage menu and prices</Text>
          </Pressable> : null}
          <Text style={{ fontSize: 19, fontWeight: '800', color: colors.navy }}>Recent performance</Text>
          {performance[merchant.id] ? <View style={{ gap: space.xs }}>
            <Text style={{ color: colors.navy, fontWeight: '700' }}>
              {performance[merchant.id].paid_orders_7d} paid orders in 7 days · {performance[merchant.id].paid_orders_30d} in 30 days
            </Text>
            <Text style={{ color: colors.textLight }}>
              {performance[merchant.id].delivered_orders_30d} delivered · {performance[merchant.id].refunded_orders_30d} refunded in 30 days
            </Text>
            <Text style={{ color: colors.navy }}>
              C${(performance[merchant.id].net_item_cents_30d / 100).toFixed(2)} item value after completed refunds in 30 days
            </Text>
            {performance[merchant.id].top_items.length ? <Text style={{ color: colors.navy, fontWeight: '700' }}>Popular items</Text> : null}
            {performance[merchant.id].top_items.map((item) => <Text key={item.item_id} style={{ color: colors.textLight }}>
              {item.name} · {item.quantity} sold
            </Text>)}
            {performance[merchant.id].missing_receipts_30d > 0 ? <Text style={{ color: colors.textLight }}>
              {performance[merchant.id].missing_receipts_30d} older orders lack item receipts and are excluded from popular items.
            </Text> : null}
            <Text style={{ color: colors.textLight }}>Only orders linked to this business are counted. Older unlinked orders are excluded.</Text>
          </View> : <Text style={{ color: colors.textLight }}>Performance summary unavailable.</Text>}
          <Text style={{ fontSize: 19, fontWeight: '800', color: colors.navy }}>Paid orders</Text>
          {sales[merchant.id] ? <View style={{ gap: space.xs }}>
            <Text style={{ color: colors.navy, fontWeight: '700' }}>
              {sales[merchant.id].paid_order_count} paid orders · C${(sales[merchant.id].gross_items_cents / 100).toFixed(2)} gross item value
            </Text>
            <Text style={{ color: colors.navy, fontWeight: '700' }}>
              C${(sales[merchant.id].net_items_cents / 100).toFixed(2)} after completed full refunds
            </Text>
            {sales[merchant.id].refunded_order_count > 0 ? <Text style={{ color: colors.textLight }}>
              {sales[merchant.id].refunded_order_count} refunded orders · C${(sales[merchant.id].refunded_items_cents / 100).toFixed(2)} item value refunded
            </Text> : null}
            {sales[merchant.id].pending_refund_count > 0 ? <Text style={{ color: colors.textLight }}>
              {sales[merchant.id].pending_refund_count} refunds are still processing and remain in net item value.
            </Text> : null}
            <Text style={{ color: colors.textLight }}>Delivery fees, tips, commission and actual settlement are excluded.</Text>
            {sales[merchant.id].missing_breakdown_count > 0 ? <Text style={{ color: colors.textLight }}>
              {sales[merchant.id].missing_breakdown_count} older paid orders have no verified item breakdown and are excluded.
            </Text> : null}
          </View> : <Text style={{ color: colors.textLight }}>Sales summary unavailable.</Text>}
          <Text style={{ color: colors.textLight }}>The latest 100 orders. Customer addresses and payment details are hidden.</Text>
          {orderErrors[merchant.id] ? <Text style={{ color: colors.danger }}>{orderErrors[merchant.id]}</Text> : null}
          {!orders[merchant.id]?.length && !orderErrors[merchant.id] ?
            <Text style={{ color: colors.textLight }}>No paid orders yet.</Text> : null}
          {orders[merchant.id]?.map((order) => <View key={order.id}
            style={{ borderTopWidth: 1, borderTopColor: colors.gray200, paddingTop: space.md, gap: space.xs }}>
            <Text style={{ color: colors.navy, fontWeight: '700' }}>{order.order_number} · {order.delivery_status}</Text>
            <Text style={{ color: colors.textLight }}>{new Date(order.created_at).toLocaleString()} · {order.item_count} items</Text>
            <Text style={{ color: colors.navy }}>{order.items.join(', ')}</Text>
            {order.refund_status ? <Text style={{ color: colors.orange }}>
              Refund: {order.refund_status === 'succeeded' ? 'completed' : order.refund_status === 'failed' ? 'needs review' : 'processing'}
            </Text> : null}
            <Text style={{ color: colors.textLight }}>Customer total: ${Number(order.order_total).toFixed(2)} CAD, including fees and tip</Text>
          </View>)}
        </View>;
      })}
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      {notice ? <Text style={{ color: colors.navy }}>{notice}</Text> : null}
    </ScrollView>
  </SafeAreaView>;
}
