-- Full refunds remove the order's verified item value from net sales.
-- This is an order report, not a merchant settlement or payout ledger.
drop function if exists public.localgo_merchant_sales(text);
create function public.localgo_merchant_sales(p_merchant_id text)
returns table (
  paid_order_count bigint,
  gross_items_cents bigint,
  refunded_order_count bigint,
  refunded_items_cents bigint,
  net_items_cents bigint,
  pending_refund_count bigint,
  missing_breakdown_count bigint
)
language sql stable set search_path = public
as $$
  select
    count(*) filter (where o.items_subtotal_cents is not null),
    coalesce(sum(o.items_subtotal_cents), 0)::bigint,
    count(*) filter (where o.items_subtotal_cents is not null and r.status = 'succeeded'),
    coalesce(sum(o.items_subtotal_cents) filter (where r.status = 'succeeded'), 0)::bigint,
    coalesce(sum(o.items_subtotal_cents) filter (where r.status is distinct from 'succeeded'), 0)::bigint,
    count(*) filter (where r.status = 'pending'),
    count(*) filter (where o.items_subtotal_cents is null)
  from public.orders o
  left join public.localgo_support_refunds r on r.order_id = o.id
  where o.merchant_id = p_merchant_id and o.payment_intent_id is not null;
$$;
revoke all on function public.localgo_merchant_sales(text) from public, anon, authenticated;
grant execute on function public.localgo_merchant_sales(text) to service_role;
