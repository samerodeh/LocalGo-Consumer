import { API_URL } from './api';
import { supabase } from './supabase';
import { restaurantById } from '../data/restaurants';
import type { Restaurant } from '../types';

export interface PublishedMerchant {
  id: string;
  name: string;
  cuisine: string;
  address: string;
  merchant_type: 'restaurant' | 'grocery' | 'retail';
  local_business_opt_in: boolean;
  opening_hours: Restaurant['openingHours'];
  is_open?: boolean;
  delivery_eta_minutes: number | null;
  delivery_fee_cents: number;
}

export interface ManagedMerchant extends PublishedMerchant {
  publication_status: 'draft' | 'published';
  updated_at: string;
  owner_id?: string | null;
}

async function managedRequest(path: string, init?: RequestInit): Promise<any> {
  if (!API_URL || !supabase) throw new Error('Merchant management is unavailable.');
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) throw new Error('Sign in to manage a merchant.');
  const response = await fetch(`${API_URL}/v1/merchants${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${data.session.access_token}`,
      'Content-Type': 'application/json', ...init?.headers },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Could not manage merchant.');
  return body;
}

export async function myMerchants(): Promise<ManagedMerchant[]> {
  return (await managedRequest('/mine')).merchants;
}

export interface MerchantOrder {
  id: string;
  order_number: string;
  created_at: string;
  items: string[];
  item_count: number;
  order_total: number;
  delivery_status: string;
  refund_status: 'pending' | 'succeeded' | 'failed' | null;
}

export async function myMerchantOrders(id: string): Promise<MerchantOrder[]> {
  return (await managedRequest(`/mine/${encodeURIComponent(id)}/orders`)).orders;
}

export interface ManagedProduct {
  id: string;
  merchant_id: string;
  name: string;
  category: string;
  description: string;
  price_cents: number;
  available: boolean;
  image_url: string | null;
}

export type ProductEdit = Pick<ManagedProduct, 'name' | 'category' | 'description' |
  'price_cents' | 'available' | 'image_url'>;

export async function myMerchantProducts(id: string): Promise<ManagedProduct[]> {
  return (await managedRequest(`/mine/${encodeURIComponent(id)}/products`)).products;
}

export async function saveMerchantProduct(merchantId: string, edit: ProductEdit,
  productId?: string): Promise<ManagedProduct> {
  const base = `/mine/${encodeURIComponent(merchantId)}/products`;
  return managedRequest(productId ? `${base}/${encodeURIComponent(productId)}` : base, {
    method: productId ? 'PUT' : 'POST', body: JSON.stringify(edit),
  });
}

export interface MerchantSales {
  paid_order_count: number;
  gross_items_cents: number;
  refunded_order_count: number;
  refunded_items_cents: number;
  net_items_cents: number;
  pending_refund_count: number;
  missing_breakdown_count: number;
}

export async function myMerchantSales(id: string): Promise<MerchantSales> {
  return managedRequest(`/mine/${encodeURIComponent(id)}/sales`);
}

export interface MerchantPerformance {
  paid_orders_7d: number;
  paid_orders_30d: number;
  delivered_orders_30d: number;
  refunded_orders_30d: number;
  net_item_cents_30d: number;
  missing_receipts_30d: number;
  top_items: { item_id: string; name: string; quantity: number }[];
}

export async function myMerchantPerformance(id: string): Promise<MerchantPerformance> {
  return managedRequest(`/mine/${encodeURIComponent(id)}/performance`);
}

export async function adminMerchants(): Promise<ManagedMerchant[]> {
  return (await managedRequest('/admin')).merchants;
}

export async function saveMyMerchant(id: string, edit: {
  cuisine: string; local_business_opt_in: boolean;
  opening_hours: Restaurant['openingHours'];
}): Promise<ManagedMerchant> {
  return managedRequest(`/mine/${encodeURIComponent(id)}`, {
    method: 'PUT', body: JSON.stringify(edit),
  });
}

export async function saveAdminMerchant(id: string, edit: {
  owner_id: string | null; publication_status: 'draft' | 'published';
}): Promise<ManagedMerchant> {
  return managedRequest(`/admin/${encodeURIComponent(id)}`, {
    method: 'PUT', body: JSON.stringify(edit),
  });
}

export async function publishedMerchants(): Promise<PublishedMerchant[]> {
  if (!API_URL) throw new Error('The merchant directory is unavailable.');
  const response = await fetch(`${API_URL}/v1/merchants`);
  if (!response.ok) throw new Error('The merchant directory is temporarily unavailable.');
  const body = await response.json();
  if (!Array.isArray(body.merchants)) throw new Error('The merchant directory returned invalid data.');
  return body.merchants;
}

/** Static assets and menus are presentation data; publication comes only from the server. */
export function merchantListing(profile: PublishedMerchant): Restaurant {
  const template = restaurantById(profile.id);
  const hasMenu = profile.merchant_type === 'restaurant';
  return {
    id: profile.id,
    name: profile.name,
    cuisine: profile.cuisine,
    address: profile.address,
    merchantType: profile.merchant_type,
    localBusinessOptIn: profile.local_business_opt_in,
    openingHours: profile.opening_hours,
    isOpen: profile.is_open ?? true,
    logoURL: template?.logoURL ?? null,
    heroImageURL: template?.heroImageURL ?? null,
    heroIcon: template?.heroIcon ?? 'storefront',
    rating: null,
    reviewCount: 0,
    deliveryTime: profile.delivery_eta_minutes ? `${profile.delivery_eta_minutes} min` : 'ETA at checkout',
    deliveryFee: hasMenu ? `$${(profile.delivery_fee_cents / 100).toFixed(2)} delivery fee` : 'Ordering coming soon',
    deliveryEtaMinutes: profile.delivery_eta_minutes,
    deliveryFeeCents: profile.delivery_fee_cents,
    hasMenu,
  };
}
