import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCartStore } from '../store/cartStore';
import { serverCartEnabled } from '../lib/serverCart';
import { cancelPendingCheckout } from '../lib/checkoutSession';
import { useTheme } from '../theme/ThemeContext';
import { radius, space } from '../theme/theme';

export function CartNotice() {
  const { colors } = useTheme();
  const error = useCartStore(s => s.error);
  const busy = useCartStore(s => s.busy);
  const pending = useCartStore(s => s.pending);
  const retry = useCartStore(s => s.retryPending);
  const refresh = useCartStore(s => s.refresh);
  const refreshPrices = useCartStore(s => s.refreshPrices);
  const owner = useCartStore(s => s.ownerEmail);
  if (!error && !busy && !pending && !serverCartEnabled) return null;

  const tone = error || pending ? 'warn' : 'info';
  const bg = tone === 'warn' ? colors.dangerTint : colors.gray100;
  const fg = tone === 'warn' ? colors.danger : colors.navy;
  const icon = busy ? 'sync' : error ? 'alert-circle' : pending ? 'time' : 'cloud-done';
  const message = busy
    ? 'Updating cart…'
    : error ?? (pending ? 'A cart request needs reconciliation.' : 'Server cart connected.');

  return (
    <View accessibilityLiveRegion="polite" style={[styles.banner, { backgroundColor: bg }]}>
      <View style={styles.row}>
        <Ionicons name={icon} size={18} color={fg} />
        <Text style={[styles.message, { color: fg }]}>{message}</Text>
      </View>
      {!busy ? (
        <View style={styles.actions}>
          <Pressable
            hitSlop={6}
            accessibilityRole="button"
            onPress={() => { void (pending ? retry() : refresh()).catch(() => {}); }}
          >
            <Text style={[styles.action, { color: colors.orange }]}>
              {pending ? 'Retry pending request' : 'Refresh cart'}
            </Text>
          </Pressable>
          {serverCartEnabled && owner && !pending ? <Pressable
            hitSlop={6} accessibilityRole="button"
            onPress={() => { void refreshPrices().catch(() => {}); }}>
            <Text style={[styles.action, { color: colors.orange }]}>Update menu prices</Text>
          </Pressable> : null}
          {serverCartEnabled && owner ? (
            <Pressable
              hitSlop={6}
              accessibilityRole="button"
              onPress={() => {
                Alert.alert('Cancel unfinished checkout?', 'Unpaid payment attempts will be canceled before the cart unlocks. Paid or processing orders cannot be canceled here.', [
                  { text: 'Keep checkout', style: 'cancel' },
                  { text: 'Cancel checkout', onPress: () => { void cancelPendingCheckout(owner).then(async () => {
                    if (useCartStore.getState().ownerEmail === owner) await refresh();
                  }).catch(error => { if (useCartStore.getState().ownerEmail === owner) Alert.alert('Checkout not released', error.message); }); } },
                ]);
              }}
            >
              <Text style={[styles.action, { color: colors.orange }]}>Cancel unfinished checkout</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.lg, padding: space.md, gap: space.sm, marginVertical: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  message: { flex: 1, fontSize: 14, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, paddingLeft: 26 },
  action: { fontSize: 14, fontWeight: '700' },
});
