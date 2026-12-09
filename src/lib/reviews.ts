import { API_URL } from './api';
import { supabase } from './supabase';

export interface ReviewSummary {
  merchant_id: string;
  review_count: number;
  average_rating: number;
}

export interface PublicReview {
  rating: number;
  comment: string;
  created_at: string;
}

export interface OwnReview extends PublicReview {
  status: 'published' | 'hidden';
}

async function responseJson(response: Response) {
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body?.detail === 'string' ? body.detail : 'Reviews are unavailable.');
  return body;
}

export async function reviewSummaries(): Promise<ReviewSummary[]> {
  if (!API_URL) return [];
  const body = await responseJson(await fetch(`${API_URL}/v1/reviews/summaries`));
  return body.merchants ?? [];
}

export async function merchantReviews(merchantId: string): Promise<{
  review_count: number; average_rating: number | null; reviews: PublicReview[];
}> {
  if (!API_URL) return { review_count: 0, average_rating: null, reviews: [] };
  return responseJson(await fetch(`${API_URL}/v1/reviews/merchant/${encodeURIComponent(merchantId)}`));
}

async function customerToken(): Promise<string> {
  const { data } = await supabase!.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in to review your order.');
  return token;
}

export async function ownOrderReview(orderId: string): Promise<{ eligible: boolean; review: OwnReview | null }> {
  if (!API_URL || !supabase) return { eligible: false, review: null };
  const token = await customerToken();
  return responseJson(await fetch(`${API_URL}/v1/reviews/order/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  }));
}

export async function submitOrderReview(orderId: string, rating: number, comment: string): Promise<void> {
  if (!API_URL || !supabase) throw new Error('Reviews are unavailable.');
  const token = await customerToken();
  await responseJson(await fetch(`${API_URL}/v1/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ order_id: orderId, rating, comment }),
  }));
}

export interface ModeratedReview extends PublicReview {
  order_id: string;
  merchant_id: string;
  status: 'published' | 'hidden';
}

export async function adminReviews(): Promise<ModeratedReview[]> {
  if (!API_URL || !supabase) throw new Error('Review moderation is unavailable.');
  const token = await customerToken();
  const body = await responseJson(await fetch(`${API_URL}/v1/reviews/admin`, {
    headers: { Authorization: `Bearer ${token}` },
  }));
  return body.reviews;
}

export async function moderateReview(orderId: string, status: 'published' | 'hidden', reason: string): Promise<void> {
  if (!API_URL || !supabase) throw new Error('Review moderation is unavailable.');
  const token = await customerToken();
  await responseJson(await fetch(`${API_URL}/v1/reviews/admin/${encodeURIComponent(orderId)}/moderate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ status, reason }),
  }));
}
