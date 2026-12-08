import { supabase } from './supabase';

/** Resolve a stored proof reference only for the order being displayed. */
export async function signedOrderPhoto(reference: string, orderId: string): Promise<string | null> {
  const base = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  if (!supabase || !base) return null;
  const prefix = `${base}/storage/v1/object/public/order-photos/`;
  if (!reference.startsWith(prefix)) return null;
  const path = reference.slice(prefix.length);
  if (!path.startsWith(`${orderId}/`) ||
      !/^(pickup|dropoff)-[A-Za-z0-9_-]+\.(jpg|jpeg|png)$/.test(path.slice(orderId.length + 1))) return null;
  const { data, error } = await supabase.storage.from('order-photos').createSignedUrl(path, 3600);
  // Existing public buckets do not need SELECT policies to display by URL.
  // Once the coordinated private-bucket migration runs, signing is required.
  return error ? reference : data.signedUrl;
}
