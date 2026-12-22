import { create } from 'zustand';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CartLine, MenuItem } from '../types';
import { menuItemById } from '../data/menu';
import type { ItemRequest } from '../data/itemOptions';
import { CartApiError, customerToken, requestCart, serverCartEnabled, validateCart, type CartRequest, type ServerCart } from '../lib/serverCart';

const DELIVERY_FEE = 5;
interface CartState {
  lines: CartLine[];
  restaurantID: string | null;
  ownerEmail: string | null;
  revision: number | null;
  serverSnapshot: ServerCart | null;
  busy: boolean;
  error: string | null;
  pending: CartRequest | null;
  /** Choices and notes per item id. Kept on the device; the server cart only prices items. */
  requests: Record<string, ItemRequest>;
  setRequest: (itemID: string, request: ItemRequest | null) => void;
  clearRequests: () => void;
  configure: (email: string | null) => Promise<void>;
  refresh: () => Promise<void>;
  refreshPrices: () => Promise<void>;
  retryPending: () => Promise<void>;
  acceptServerCart: (cart: ServerCart) => void;
  mutate: (operation: 'add' | 'set' | 'remove' | 'clear' | 'reprice' | 'decrement', productId?: string, quantity?: number) => Promise<void>;
  add: (item: MenuItem, restaurantID?: string, quantity?: number) => void;
  decrement: (item: MenuItem) => void;
  removeLine: (itemID: string) => void;
  clear: () => void;
  quantityFor: (itemID: string) => number;
  itemCount: () => number;
  subtotal: () => number;
  deliveryFee: () => number;
  total: () => number;
}

let generation = 0;
let queue: Promise<void> = Promise.resolve();
/** Changes sent or waiting. While several are in flight the tapped quantities stay on screen. */
let inFlight = 0;
const requestsKey = (owner: string) => `localgo.cart-requests:${owner.toLowerCase()}`;
const pendingKey = (owner: string) => `localgo.server-cart.pending:${owner.toLowerCase()}`;

export const useCartStore = create<CartState>((set, get) => {
  const report = (error: unknown, epoch: number) => {
    if (generation === epoch) set({ error: error instanceof Error ? error.message : 'Cart request failed.' });
  };
  const linesFrom = (cart: ServerCart): CartLine[] => cart.lines.map(line => ({ quantity: line.quantity, item: {
    ...(menuItemById(line.product_id) ?? { id: line.product_id, category: 'Cart', icon: 'restaurant' as const,
      itemDescription: null, imageURL: null }),
    id: line.product_id, name: line.name, price: line.unit_price_cents / 100,
  } }));
  /** Show a tap at once; the server's reply confirms or corrects it. */
  const showNow = (item: MenuItem, change: number, restaurantID?: string) => set(state => {
    const found = state.lines.some(line => line.item.id === item.id);
    const lines = (found ? state.lines : [...state.lines, { item, quantity: 0 }])
      .map(line => line.item.id === item.id ? { ...line, quantity: line.quantity + change } : line)
      .filter(line => line.quantity > 0);
    return { lines, restaurantID: lines.length ? state.restaurantID ?? restaurantID ?? null : null };
  });
  const saveRequests = (requests: Record<string, ItemRequest>) => {
    set({ requests });
    const owner = get().ownerEmail;
    if (owner) void AsyncStorage.setItem(requestsKey(owner), JSON.stringify(requests)).catch(() => {});
  };
  const forgetRequest = (id: string) => {
    if (!get().requests[id]) return;
    const { [id]: _gone, ...rest } = get().requests;
    saveRequests(rest);
  };
  const run = (work: () => Promise<void>): Promise<void> => {
    const epoch = generation;
    inFlight += 1;
    const next = queue.then(async () => {
      if (epoch !== generation) return;
      set({ busy: true });
      try { await work(); }
      catch (error) {
        report(error, epoch);
        const snapshot = get().serverSnapshot;
        if (epoch === generation) set({ lines: snapshot ? linesFrom(snapshot) : [], restaurantID: snapshot?.merchant_id ?? null });
        throw error;
      }
      finally { if (epoch === generation) { inFlight -= 1; set({ busy: false }); } }
    });
    queue = next.catch(() => {});
    return next;
  };
  const sendPending = async (epoch: number, owner: string, pending: CartRequest) => {
    try {
      const cart = await requestCart(owner, pending);
      if (epoch !== generation) return;
      await AsyncStorage.removeItem(pendingKey(owner));
      if (epoch !== generation) return;
      set({ pending: null, error: null });
      get().acceptServerCart(cart);
      // A replay can return an old receipt; refresh to include later edits.
      try {
        const latest = await requestCart(owner);
        if (epoch === generation) get().acceptServerCart(latest);
      } catch {
        if (epoch === generation) set({ error: 'Cart change confirmed, but the latest refresh failed. Refresh before continuing.' });
      }
    } catch (error) {
      if (error instanceof CartApiError && !error.uncertain && epoch === generation) {
        await AsyncStorage.removeItem(pendingKey(owner));
        if (epoch === generation) {
          set({ pending: null });
          try { const latest = await requestCart(owner);
            if (epoch === generation) get().acceptServerCart(latest);
          } catch { /* Keep the error visible. */ }
        }
      }
      throw error;
    }
  };
  return {
    lines: [], restaurantID: null, ownerEmail: null, revision: null, serverSnapshot: null,
    busy: false, error: null, pending: null, requests: {},
    setRequest: (id, request) => {
      if (!request || (!request.choices.length && !request.note.trim())) { forgetRequest(id); return; }
      saveRequests({ ...get().requests, [id]: request });
    },
    clearRequests: () => saveRequests({}),
    configure: async (email) => {
      const epoch = ++generation;
      queue = Promise.resolve();
      inFlight = 0;
      set({ requests: {}, ownerEmail: email, lines: [], restaurantID: null, revision: null, serverSnapshot: null,
        pending: null, busy: false, error: null });
      if (email) {
        try {
          const kept = await AsyncStorage.getItem(requestsKey(email));
          if (epoch !== generation) return;
          if (kept) set({ requests: { ...JSON.parse(kept), ...get().requests } });
        } catch { /* A lost note only means choosing again. */ }
      }
      if (!serverCartEnabled || !email) return;
      try {
        const saved = await AsyncStorage.getItem(pendingKey(email));
        if (epoch !== generation) return;
        if (saved) {
          const pending = JSON.parse(saved) as CartRequest;
          set({ pending, error: 'A cart change needs reconciliation. Tap Retry pending request.' });
        }
        await get().refresh();
      } catch (error) { report(error, epoch); }
    },
    refresh: async () => {
      if (!serverCartEnabled) return;
      const owner = get().ownerEmail;
      const epoch = generation;
      if (!owner) throw new Error('Sign in before loading the cart.');
      try {
        const cart = await requestCart(owner);
        if (epoch === generation) {
          get().acceptServerCart(cart);
          if (!get().pending) set({ error: null });
        }
      } catch (error) { report(error, epoch); throw error; }
    },
    refreshPrices: async () => get().mutate('reprice'),
    retryPending: () => run(async () => {
      const { ownerEmail, pending } = get();
      if (!ownerEmail || !pending) return;
      await sendPending(generation, ownerEmail, pending);
    }),
    acceptServerCart: (value) => {
      const cart = validateCart(value);
      if (get().revision !== null && cart.revision < get().revision!) return;
      if (inFlight > 1) { set({ revision: cart.revision, serverSnapshot: cart }); return; }
      set({ lines: linesFrom(cart), restaurantID: cart.merchant_id, revision: cart.revision, serverSnapshot: cart });
    },
    mutate: (operation, productId, quantity) => run(async () => {
      const epoch = generation;
      if (!serverCartEnabled) throw new Error('Server cart mode is disabled.');
      const state = get();
      if (!state.ownerEmail || state.revision === null) throw new Error('Load your signed-in cart first.');
      if (state.pending) throw new Error('Reconcile the pending cart request before making another change.');
      if (operation === 'decrement') {
        const current = get().serverSnapshot?.lines.find(line => line.product_id === productId)?.quantity ?? 0;
        if (!current) return;
        operation = current === 1 ? 'remove' : 'set';
        quantity = current - 1;
      }
      const path = operation === 'add' ? '/v1/cart/lines' : operation === 'clear' ? '/v1/cart/clear'
        : operation === 'reprice' ? '/v1/cart/reprice'
        : `/v1/cart/lines/${encodeURIComponent(productId ?? '')}`;
      const { userId } = await customerToken(state.ownerEmail);
      if (epoch !== generation) return;
      const pending: CartRequest = { ownerId: userId, method: operation === 'remove' ? 'DELETE' : operation === 'set' ? 'PATCH' : 'POST',
        path, key: Crypto.randomUUID(), body: { cart_revision: state.revision,
          ...(operation === 'add' ? { product_id: productId } : {}),
          ...(operation === 'add' || operation === 'set' ? { quantity } : {}) } };
      // Persist before sending; a restart can reconcile the exact request.
      await AsyncStorage.setItem(pendingKey(state.ownerEmail), JSON.stringify(pending));
      if (epoch !== generation) return;
      set({ pending, error: null });
      await sendPending(epoch, state.ownerEmail, pending);
    }),
    add: (item, restaurantID, quantity = 1) => {
      if (serverCartEnabled) {
        if (!get().ownerEmail || get().revision === null || get().pending) {
          void get().mutate('add', item.id, quantity).catch(() => {}); return;
        }
        showNow(item, quantity, restaurantID);
        void get().mutate('add', item.id, quantity).catch(() => {}); return;
      }
      set(state => {
        if (restaurantID && state.restaurantID && restaurantID !== state.restaurantID) {
          return { error: 'Clear the cart before switching restaurants.' };
        }
        const exists = state.lines.find(line => line.item.id === item.id);
        return { lines: exists ? state.lines.map(line => line.item.id === item.id ? { ...line, quantity: line.quantity + quantity } : line)
          : [...state.lines, { item, quantity }], restaurantID: state.restaurantID ?? restaurantID ?? null };
      });
    },
    decrement: (item) => {
      const quantity = get().quantityFor(item.id);
      if (!quantity) return;
      if (quantity === 1) forgetRequest(item.id);
      if (serverCartEnabled) {
        if (get().revision !== null && !get().pending) showNow(item, -1);
        void get().mutate('decrement', item.id).catch(() => {}); return;
      }
      set(state => {
        const lines = state.lines.flatMap(line => line.item.id !== item.id ? [line]
          : line.quantity > 1 ? [{ ...line, quantity: line.quantity - 1 }] : []);
        return { lines, restaurantID: lines.length ? state.restaurantID : null };
      });
    },
    removeLine: (id) => {
      forgetRequest(id);
      if (serverCartEnabled) { void get().mutate('remove', id).catch(() => {}); return; }
      set(state => { const lines = state.lines.filter(line => line.item.id !== id);
        return { lines, restaurantID: lines.length ? state.restaurantID : null }; });
    },
    clear: () => {
      get().clearRequests();
      if (serverCartEnabled) { void get().mutate('clear').catch(() => {}); return; }
      set({ lines: [], restaurantID: null });
    },
    quantityFor: id => get().lines.find(line => line.item.id === id)?.quantity ?? 0,
    itemCount: () => get().lines.reduce((n, line) => n + line.quantity, 0),
    subtotal: () => serverCartEnabled && !get().busy ? (get().serverSnapshot?.subtotal_cents ?? 0) / 100
      : get().lines.reduce((n, line) => n + line.item.price * line.quantity, 0),
    deliveryFee: () => serverCartEnabled ? (get().serverSnapshot?.delivery_fee_cents ?? 0) / 100
      : get().lines.length ? DELIVERY_FEE : 0,
    total: () => serverCartEnabled && !get().busy ? (get().serverSnapshot?.total_cents ?? 0) / 100 : get().subtotal() + get().deliveryFee(),
  };
});
