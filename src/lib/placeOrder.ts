import * as Crypto from 'expo-crypto';
import type { Address, CartLine, StoredUser } from '../types';
import { alTaib, restaurantById } from '../data/restaurants';
import { useCartStore } from '../store/cartStore';
import { useOrdersStore } from '../store/ordersStore';
import { publishOrderToDispatch, type DispatchOrderInput } from './dispatch';
import { checkoutInProgress, forgetUnsent, saveUnsent } from './unsentOrders';
import { deliveryLocationProblem } from './deliveryLocation';
import { isPaymentsConfigured, payForOrder } from './payments';
import { supabase } from './supabase';
import { needsChoices, requestText } from '../data/itemOptions';
import { serverCartEnabled } from './serverCart';
import { beginCheckout, cancelPendingCheckout, forgetCheckout, type CheckoutPin } from './checkoutSession';

/** Everything checkout needs, snapshotted by the caller before the cart mutates. */
export interface PlaceOrderInput {
  lines: CartLine[];
  subtotal: number;
  deliveryFee: number;
  tip: number;
  total: number;
  restaurantID: string | null;
  deliveryAddress: Address | null;
  customer: StoredUser | null;
  cartRevision?: number;
  expectedCheckoutId?: string;
}

export type PlaceOrderResult =
  | {
      ok: true;
      orderId: string;
      /** Paid and recorded, but the driver feed didn't get it. Show this. */
      warning?: string;
    }
  | {
      ok: false;
      error: string;
      /** User dismissed the payment sheet. Nothing was charged; stay quiet. */
      canceled?: boolean;
    };

/**
 * The single checkout pipeline, shared by the Cart screen and Goer's in-chat
 * confirmation card.
 *
 * Order of operations matters and is deliberate:
 *
 *   1. Gate on a verified delivery location (never charge for an undeliverable
 *      order).
 *   2. Charge the card. The backend prices the cart itself — the totals in
 *      `input` are display values and are NOT what gets charged.
 *   3. Only then record the order locally, using the amounts Stripe actually
 *      took.
 *   4. Publish to the driver feed, with retries, because at this point the
 *      customer's money is gone and an order that never reaches a driver is
 *      the worst possible outcome.
 *
 * Uses `getState()` so it's callable outside React components.
 */
let placing = false;
export async function placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  if (placing) return { ok: false, error: 'A checkout is already in progress.' };
  placing = true;
  try { return await placeOrderInternal(input); }
  finally { placing = false; }
}

async function placeOrderInternal(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  const { deliveryAddress, customer, tip } = input;
  const requests = useCartStore.getState().requests;
  const incomplete = input.lines.find((line) => needsChoices(line.item, requests[line.item.id]));
  if (incomplete) {
    return { ok: false, error: `Choose what goes in "${incomplete.item.name}" before you order.` };
  }
  const lines = input.lines.map((line) => {
    const note = requestText(requests[line.item.id]);
    return note ? { ...line, note } : line;
  });
  if (lines.length === 0) return { ok: false, error: 'Your cart is empty.' };

  // Hard gate, shared by the Cart screen and Goer: no order leaves the device
  // without a verified delivery location. Runs before payment on purpose.
  const locationProblem = deliveryLocationProblem(deliveryAddress);
  if (locationProblem) return { ok: false, error: locationProblem };

  const rid = input.restaurantID ?? alTaib.id;
  const restaurant = restaurantById(rid);
  const restaurantName = restaurant?.name ?? rid;

  // Generated up front: it's the Stripe idempotency key, it ties the
  // PaymentIntent to this order server-side, and it's the row's primary key,
  // so a retried dispatch can't create a second order.
  let orderId = Crypto.randomUUID();
  let checkpoint: CheckoutPin | null = null;
  let paid = false;
  let localWarning: string | undefined;
  const email = customer?.email ?? '';

  try {
    if (serverCartEnabled) {
      const cart = useCartStore.getState();
      if (!email || cart.ownerEmail !== email || cart.busy || cart.pending || input.cartRevision === undefined
          || cart.revision !== input.cartRevision) {
        return { ok: false, error: 'Refresh your signed-in cart and reconcile pending changes before confirming.' };
      }
      checkpoint = await beginCheckout(email, input.cartRevision, Math.round(tip * 100), input.expectedCheckoutId);
      if (useCartStore.getState().ownerEmail !== email) return { ok: false, error: 'The active account changed.' };
      orderId = checkpoint.orderId;
    }
    const { data: sessionData } = supabase
      ? await supabase.auth.getSession()
      : { data: { session: null } };
    const accessToken = sessionData.session?.access_token ?? null;
    if (checkpoint && sessionData.session?.user.id !== checkpoint.ownerId) {
      return { ok: false, error: 'Your session changed. Reopen checkout under the original account.' };
    }

    // Amounts as charged. Start from the display values and let the server
    // overwrite them with what it actually billed.
    let subtotal = input.subtotal;
    let deliveryFee = input.deliveryFee;
    let tipCharged = tip;
    let total = input.total;
    let paymentIntentID: string;

    // Kept on the phone from before the charge until the server has the order,
    // so a dropped connection can never swallow a paid one. The server-cart
    // checkout has its own recovery.
    const customerId = checkpoint?.ownerId ?? sessionData.session?.user.id ?? null;
    const canResend = isPaymentsConfigured && !serverCartEnabled && Boolean(email && customerId);
    const startedAt = Date.now();
    const dispatchInput = (paymentIntentId: string): Omit<DispatchOrderInput, 'accessToken'> => ({
      orderId,
      paymentIntentID: isPaymentsConfigured ? paymentIntentId : null,
      lines,
      subtotal,
      deliveryFee,
      tip: tipCharged,
      total,
      restaurantName,
      restaurantAddress: restaurant?.address ?? '',
      customerName: customer
        ? `${customer.firstName} ${customer.lastName}`.trim()
        : 'LocalGO Customer',
      deliveryAddress,
      customerId,
    });
    if (canResend) checkoutInProgress.add(orderId);

    if (isPaymentsConfigured) {
      const outcome = await payForOrder({ orderId, lines, tip, accessToken, cartRevision: checkpoint?.revision,
        ...(canResend ? { onStarted: (id: string) =>
          saveUnsent(email, { startedAt, paid: false, input: dispatchInput(id) }) } : {}) });

      if (outcome.status === 'canceled') {
        if (checkpoint) await cancelPendingCheckout(email);
        if (canResend) await forgetUnsent(email, orderId).catch(() => {});
        return { ok: false, error: 'Payment canceled.', canceled: true };
      }
      if (outcome.status === 'failed') {
        return { ok: false, error: outcome.message };
      }

      paid = true;
      paymentIntentID = outcome.paymentIntentId;
      subtotal = outcome.quote.subtotalCents / 100;
      deliveryFee = outcome.quote.deliveryFeeCents / 100;
      tipCharged = outcome.quote.tipCents / 100;
      total = outcome.quote.totalCents / 100;
      if (canResend) {
        await saveUnsent(email, { startedAt, paid: true, input: dispatchInput(paymentIntentID) }).catch(() => {});
      }
    } else {
      if (serverCartEnabled) return { ok: false, error: 'Live server-cart checkout requires the payment backend.' };
      // Demo mode only — no backend configured, so there is nothing to charge
      // and no real money can be involved. Kept so the app stays fully usable
      // offline, matching how auth and dispatch already degrade. The `demo`
      // prefix makes these records obvious in order history.
      paymentIntentID = `pi_demo_${Crypto.randomUUID().slice(0, 12)}`;
    }

    // Recorded under the SAME id it was paid and dispatched under, so local
    // history, the driver's row, the chat thread, and any push about this order
    // all name one thing. The order number arrives from dispatch below.
    try { await useOrdersStore.getState().record({
      id: orderId,
      orderNumber: null,
      lines,
      subtotal,
      deliveryFee,
      tip: tipCharged,
      total,
      restaurantID: rid,
      restaurantName,
      deliveryAddress,
      paymentIntentID,
      ownerEmail: email || undefined,
    }); } catch {
      localWarning = 'Payment completed, but local order history could not be saved. Keep your order ID for support.';
    }

    // No longer fire-and-forget. Before payments this was best-effort because
    // a failed dispatch cost nothing; now it means a paid order no driver can
    // see, so it's awaited and retried. The backend treats a repeated id as an
    // idempotent success, so retrying can't double-publish.
    const dispatched = await publishOrderToDispatch({ ...dispatchInput(paymentIntentID), accessToken });
    if (dispatched && canResend) await forgetUnsent(email, orderId).catch(() => {});

    if (useCartStore.getState().ownerEmail === email || !email) useCartStore.getState().clearRequests();
    if (serverCartEnabled) {
      if (dispatched && checkpoint) {
        try { await forgetCheckout(email, checkpoint.ownerId, orderId); }
        catch { localWarning = 'Order placed; local checkout recovery data will reconcile on your next checkout.'; }
      }
      if (useCartStore.getState().ownerEmail === email) {
        try { await useCartStore.getState().refresh(); } catch { /* Backend order remains authoritative. */ }
      }
    } else useCartStore.getState().clear();

    // "#LG-1234" — the reference the customer sees on the confirmation screen
    // and in every push about this delivery.
    if (dispatched?.orderNumber) {
      useOrdersStore
        .getState()
        .updateFromServer(orderId, { orderNumber: dispatched.orderNumber });
    }

    if (!dispatched) {
      // Deliberately still `ok`: the charge went through and the order is in
      // local history, so telling the user it failed would be a lie that
      // invites a second payment.
      return {
        ok: true,
        orderId,
        warning:
          canResend
            ? "Your payment went through, but the connection dropped. We'll keep sending your order. Leave LocalGO open until you see an order number."
            : "Your payment went through, but we couldn't reach dispatch. Contact support with your order if no driver picks it up.",
      };
    }

    return { ok: true, orderId, ...(localWarning ? { warning: localWarning } : {}) };
  } catch (err) {
    if (paid) return { ok: true, orderId, warning: 'Payment completed but order recovery is unfinished. Reconcile this same checkout or contact support; do not start another payment.' };
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Something went wrong placing your order.',
    };
  } finally { checkoutInProgress.delete(orderId); }
}
