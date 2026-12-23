// The restaurant's side of an order: waiting, cooking, something missing, or
// cancelled. Null status means the restaurant is not on the LocalGO tablet.
import { useCallback, useEffect, useState } from 'react';
import { API_URL } from './api';
import { supabase } from './supabase';

export interface RestaurantState {
  status: 'new' | 'awaiting_customer' | 'processing' | 'preparing' | 'ready' | 'cancelled' | null;
  prepMinutes: number | null;
  payment: 'held' | 'charged' | 'released' | 'refunded' | null;
  cancelReason: string | null;
  totalCents: number;
  keptItemIds: string[] | null;
  subtotalCents: number | null;
  missing: string[];
  newTotalCents: number | null;
  answerBy: string | null;
}

const POLL_MS = 8000;

async function call(path: string, body?: unknown): Promise<RestaurantState> {
  if (!API_URL || !supabase) throw new Error('LocalGO is unavailable right now.');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again to see this order.');
  const res = await fetch(`${API_URL}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const detail = await res.json().then((json) => json?.detail).catch(() => null);
    throw new Error(typeof detail === 'string' ? detail : 'Could not update this order. Try again.');
  }
  return res.json();
}

/** Polls while the restaurant can still change something. */
export function useRestaurantState(orderId: string) {
  const [state, setState] = useState<RestaurantState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState(null);
    const load = async () => {
      let again = true;
      try {
        const next = await call(`/v1/orders/${orderId}/restaurant`);
        if (!active) return;
        setState(next);
        again = !['ready', 'cancelled', null].includes(next.status);
      } catch {
        // Demo orders and older backends have nothing to show; keep trying quietly.
      }
      if (active && again) timer = setTimeout(load, POLL_MS);
    };
    void load();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [orderId]);

  const decide = useCallback(async (choice: 'continue' | 'cancel') => {
    setBusy(true);
    setError(null);
    try {
      setState(await call(`/v1/orders/${orderId}/decision`, { choice }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update this order.');
      await call(`/v1/orders/${orderId}/restaurant`).then(setState).catch(() => {});
    } finally {
      setBusy(false);
    }
  }, [orderId]);

  return { state, busy, error, decide };
}
