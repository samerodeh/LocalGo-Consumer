import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useCartStore } from '../store/cartStore';
import { serverCartEnabled } from '../lib/serverCart';
import { cancelPendingCheckout } from '../lib/checkoutSession';
import { useTheme } from '../theme/ThemeContext';
import { radius, space } from '../theme/theme';
import { ConfirmModal } from './ConfirmModal';
import { Icon } from './ui/Icon';
import { PressableScale } from './ui/PressableScale';

/** Silent while the cart is healthy; appears only when the customer must act. */
export function CartNotice() {
  const { colors } = useTheme();
  const error = useCartStore((s) => s.error);
  const busy = useCartStore((s) => s.busy);
  const pending = useCartStore((s) => s.pending);
  const retry = useCartStore((s) => s.retryPending);
  const refresh = useCartStore((s) => s.refresh);
  const refreshPrices = useCartStore((s) => s.refreshPrices);
  const owner = useCartStore((s) => s.ownerEmail);
  const [confirming, setConfirming] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  if ((!error && !pending) || busy) return null;

  const release = async () => {
    setConfirming(false);
    if (!owner) return;
    try {
      await cancelPendingCheckout(owner);
      if (useCartStore.getState().ownerEmail === owner) await refresh();
      setReleaseError(null);
    } catch (cause) {
      if (useCartStore.getState().ownerEmail === owner) {
        setReleaseError(cause instanceof Error ? cause.message : 'That checkout could not be canceled.');
      }
    }
  };
  const action = (label: string, onPress: () => void) => (
    <PressableScale hitSlop={6} accessibilityRole="button" onPress={onPress}>
      <Text style={[styles.action, { color: colors.navy }]}>{label}</Text>
    </PressableScale>
  );

  return (
    <View accessibilityLiveRegion="polite" style={[styles.banner, { backgroundColor: colors.dangerTint }]}>
      <View style={styles.row}>
        <Icon name="alert-circle" size={18} color={colors.danger} />
        <Text style={[styles.message, { color: colors.danger }]}>
          {releaseError ?? (pending ? "Your last cart change didn't go through. Try it again before you order." : error)}
        </Text>
      </View>
      <View style={styles.actions}>
        {serverCartEnabled || pending
          ? action(pending ? 'Try again' : 'Refresh cart', () => { void (pending ? retry() : refresh()).catch(() => {}); })
          : null}
        {serverCartEnabled && owner && !pending
          ? action('Update prices', () => { void refreshPrices().catch(() => {}); }) : null}
        {serverCartEnabled && owner ? action('Cancel unfinished checkout', () => setConfirming(true)) : null}
      </View>
      <ConfirmModal
        visible={confirming}
        title="Cancel unfinished checkout?"
        message="This cancels an unpaid attempt and unlocks your cart. Paid orders can't be canceled here."
        confirmLabel="Cancel checkout"
        cancelLabel="Keep checkout"
        destructive
        onCancel={() => setConfirming(false)}
        onConfirm={() => void release()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.lg, padding: space.md, gap: space.sm, marginVertical: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  message: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, paddingLeft: 26 },
  action: { fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
});
