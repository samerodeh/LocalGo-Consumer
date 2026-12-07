import { API_URL } from './api';
import { supabase } from './supabase';

export type CaseCategory = 'delivery' | 'missing_item' | 'payment' | 'other';
export interface SupportCase {
  id: string;
  order_id: string | null;
  category: CaseCategory;
  message: string;
  status: 'open' | 'in_review' | 'resolved';
  resolution_note: string | null;
  created_at: string;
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
