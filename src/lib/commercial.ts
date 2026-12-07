import { API_URL } from './api';
import { supabase } from './supabase';

export interface DraftCommercialSettings {
  points_per_cad: number;
  point_value_cents: number;
  referral_inviter_points: number;
  referral_invitee_points: number;
  plus_monthly_cents: number;
  plus_delivery_discount_cents: number;
  publication_status: 'draft';
  updated_at: string;
}

async function settingsRequest(method: 'GET' | 'PUT', values?: Omit<DraftCommercialSettings, 'publication_status' | 'updated_at'>): Promise<DraftCommercialSettings> {
  if (!API_URL || !supabase) throw new Error('Admin settings are unavailable.');
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) throw new Error('Sign in as a LocalGO admin.');
  const response = await fetch(`${API_URL}/v1/admin/commercial/settings`, {
    method, headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
    ...(values ? { body: JSON.stringify(values) } : {}),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Could not save admin settings.');
  return body;
}

export const getDraftCommercialSettings = () => settingsRequest('GET');
export const saveDraftCommercialSettings = (values: Omit<DraftCommercialSettings, 'publication_status' | 'updated_at'>) => settingsRequest('PUT', values);
