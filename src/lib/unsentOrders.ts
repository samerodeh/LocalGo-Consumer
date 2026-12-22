import AsyncStorage from '@react-native-async-storage/async-storage';
import { publishOrderToDispatch, type DispatchOrderInput, type DispatchResult } from './dispatch';

/**
 * Orders whose payment has started but which LocalGO has not confirmed yet.
 *
 * An order is saved here before the card is charged and removed once the
 * server has it. If the connection drops or the app is closed in between, it
 * is sent again on the next launch, on return to the app, or while it stays
 * open. Resending is safe: the server verifies the payment and treats a
 * repeated order id as the same order.
 */
export interface UnsentOrder {
  startedAt: number;
  /** False until this app saw the payment succeed. The server decides either way. */
  paid: boolean;
  input: Omit<DispatchOrderInput, 'accessToken'>;
}

/** Nobody wants lunch delivered the next day: after this, support handles it. */
export const RESEND_WINDOW_MS = 60 * 60 * 1000;

const key = (email: string) => `localgo.unsent-orders:${email.toLowerCase()}`;
let queue: Promise<unknown> = Promise.resolve();

/** One storage change at a time, so two orders cannot overwrite each other. */
function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
}

async function read(email: string): Promise<UnsentOrder[]> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(key(email))) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

export function saveUnsent(email: string, order: UnsentOrder): Promise<void> {
  return serialized(async () => {
    const others = (await read(email)).filter((o) => o.input.orderId !== order.input.orderId);
    await AsyncStorage.setItem(key(email), JSON.stringify([...others, order]));
  });
}

export function forgetUnsent(email: string, orderId: string): Promise<void> {
  return serialized(async () => {
    const all = await read(email);
    const left = all.filter((o) => o.input.orderId !== orderId);
    if (left.length === all.length) return;
    if (left.length) await AsyncStorage.setItem(key(email), JSON.stringify(left));
    else await AsyncStorage.removeItem(key(email));
  });
}

/** Orders checkout is handling right now; the resender leaves them alone. */
export const checkoutInProgress = new Set<string>();
let resending = false;

/**
 * Sends what is waiting for this account. `paidOnly` is for the frequent timer:
 * payments the customer probably abandoned are only checked on launch and return.
 */
export async function resendUnsent(
  email: string,
  customerId: string,
  accessToken: string,
  onSent: (order: UnsentOrder, result: DispatchResult) => void,
  { paidOnly = false, now = Date.now() }: { paidOnly?: boolean; now?: number } = {},
): Promise<void> {
  if (resending) return;
  resending = true;
  try {
    for (const order of await read(email)) {
      const { orderId } = order.input;
      if (checkoutInProgress.has(orderId) || order.input.customerId !== customerId) continue;
      if (now - order.startedAt > RESEND_WINDOW_MS) { await forgetUnsent(email, orderId); continue; }
      if (paidOnly && !order.paid) continue;
      const result = await publishOrderToDispatch({ ...order.input, accessToken }, [0]);
      if (!result) continue;
      await forgetUnsent(email, orderId);
      onSent(order, result);
    }
  } finally { resending = false; }
}
