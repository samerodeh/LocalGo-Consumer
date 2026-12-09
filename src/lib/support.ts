import { API_URL } from './api';
import { supabase } from './supabase';

export type CaseCategory = 'delivery' | 'missing_item' | 'payment' | 'other';
export interface SupportCase {
  id: string;
  order_id: string | null;
  requester_type: 'customer' | 'driver';
  category: CaseCategory;
  message: string;
  status: 'open' | 'in_review' | 'resolved';
  resolution_note: string | null;
  created_at: string;
  refund: { status: 'pending' | 'succeeded' | 'failed'; amount_cents: number } | null;
}
export interface StaffCase extends SupportCase {
  customer_id: string;
  refundable_amount_cents: number | null;
}
export interface StalledDelivery {
  id: string;
  order_number: string;
  merchant_id: string | null;
  created_at: string;
  delivery_status: 'available' | 'accepted';
  accepted_at: string | null;
  accepted_by: string | null;
}

async function request(path: string, init?: RequestInit): Promise<any> {
  if (!API_URL || !supabase) throw new Error('Support is temporarily unavailable.');
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) throw new Error('Sign in to contact support.');
  const response = await fetch(`${API_URL}/v1/support${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${data.session.access_token}`,
      'Content-Type': 'application/json', ...init?.headers },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Support is temporarily unavailable.');
  return body;
}

export async function listSupportCases(): Promise<SupportCase[]> {
  const body = await request('/cases');
  return body.cases;
}

export async function createSupportCase(input: {
  order_id: string | null; category: CaseCategory; message: string;
}): Promise<SupportCase> {
  return request('/cases', { method: 'POST', body: JSON.stringify(input) });
}

export async function supportStaffRole(): Promise<'support' | 'admin' | null> {
  try {
    const result = await request('/staff/me');
    return result.role === 'support' || result.role === 'admin' ? result.role : null;
  } catch { return null; }
}

export async function listStaffCases(): Promise<StaffCase[]> {
  const body = await request('/staff/cases');
  return body.cases;
}

export async function listStalledDeliveries(): Promise<StalledDelivery[]> {
  const body = await request('/staff/stalled-deliveries');
  return body.deliveries;
}

export async function transitionSupportCase(id: string, status: 'in_review' | 'resolved', note: string): Promise<StaffCase> {
  return request(`/staff/cases/${encodeURIComponent(id)}/transition`, {
    method: 'POST', body: JSON.stringify({ status, note }),
  });
}

export async function refundSupportCase(id: string): Promise<{ status: 'pending' | 'succeeded'; amount_cents: number }> {
  return request(`/staff/cases/${encodeURIComponent(id)}/refund`, { method: 'POST' });
}
