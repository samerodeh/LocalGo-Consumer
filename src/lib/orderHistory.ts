import type { DeliveryStatus, OrderRecord } from '../types';

export interface CloudOrder {
  id: string; order_number: string | null; merchant_id: string | null;
  restaurant_name: string; created_at: string;
  delivery_status: DeliveryStatus | null; accepted_at: string | null;
  pickup_photo_url: string | null; dropoff_photo_url: string | null;
  dropoff_address: string; items: string[];
  receipt_lines: { item_id: string; name: string; quantity: number;
    unit_price_cents: number; line_total_cents: number }[] | null;
  items_subtotal_cents: number | null; delivery_fee_cents: number | null;
  tip_cents: number | null; order_total: number; payment_intent_id: string;
}

/** Server history is authoritative for identity, progress and charged totals.
 * An older row without a line snapshot can show the order total but must not
 * invent per-item prices or a fee breakdown. */
export function fromCloud(row: CloudOrder, email: string): OrderRecord {
  const receiptLines = Array.isArray(row.receipt_lines) ? row.receipt_lines : null;
  const items = receiptLines?.map((line, index) => ({
    id: `${row.id}:${index}`, menuItemID: line.item_id, name: line.name,
    quantity: line.quantity, unitPriceCents: line.unit_price_cents,
    lineTotalCents: line.line_total_cents,
  })) ?? (row.items ?? []).map((label, index) => {
    const match = label.match(/^(\d+)×\s+(.+)$/);
    return { id: `${row.id}:${index}`, menuItemID: '', name: match?.[2] ?? label,
      quantity: match ? Number(match[1]) : 1, unitPriceCents: 0, lineTotalCents: 0 };
  });
  return {
    id: row.id, ownerEmail: email, restaurantID: row.merchant_id ?? '',
    restaurantName: row.restaurant_name, placedAt: row.created_at,
    status: 'Placed', orderNumber: row.order_number,
    deliveryStatus: row.delivery_status, acceptedAt: row.accepted_at,
    pickupPhotoURL: row.pickup_photo_url, dropoffPhotoURL: row.dropoff_photo_url,
    currency: 'cad', subtotalCents: row.items_subtotal_cents ?? 0,
    deliveryFeeCents: row.delivery_fee_cents ?? 0, tipCents: row.tip_cents ?? 0,
    totalCents: Math.round(Number(row.order_total) * 100),
    paymentIntentID: row.payment_intent_id,
    receiptDetailAvailable: receiptLines !== null && row.items_subtotal_cents !== null,
    items, deliveryAddressLine: row.dropoff_address,
    deliveryApartmentSuite: '', deliveryInstructions: '', deliveryPreference: '',
  };
}
