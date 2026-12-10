-- Owner-facing operational metrics. Only the FastAPI service role can call it
-- after checking merchant ownership; this is not a settlement report.
create or replace function public.localgo_merchant_performance(p_merchant_id text)
returns jsonb language sql stable set search_path = public as $$
  with paid as (
    select o.id, o.created_at, o.delivery_status, o.items_subtotal_cents,
           o.receipt_lines, r.status as refund_status
    from public.orders o
    left join public.localgo_support_refunds r on r.order_id = o.id
    where o.merchant_id = p_merchant_id
      and o.payment_intent_id is not null
      and o.created_at >= now() - interval '30 days'
  ), totals as (
    select count(*) filter (where created_at >= now() - interval '7 days') as paid_orders_7d,
           count(*) as paid_orders_30d,
           count(*) filter (where delivery_status = 'delivered') as delivered_orders_30d,
           count(*) filter (where refund_status = 'succeeded') as refunded_orders_30d,
           coalesce(sum(items_subtotal_cents) filter (
             where refund_status is distinct from 'succeeded'), 0) as net_item_cents_30d,
           count(*) filter (where receipt_lines is null) as missing_receipts_30d
    from paid
  ), popular as (
    select line->>'item_id' as item_id,
           max(line->>'name') as name,
           sum((line->>'quantity')::integer) as quantity
    from paid p cross join lateral jsonb_array_elements(
      case when jsonb_typeof(p.receipt_lines) = 'array' then p.receipt_lines else '[]'::jsonb end
    ) as line
    where p.refund_status is distinct from 'succeeded'
      and line->>'item_id' is not null
      and line->>'quantity' ~ '^[0-9]{1,2}$'
    group by line->>'item_id'
    order by quantity desc, item_id
    limit 5
  )
  select jsonb_build_object(
    'paid_orders_7d', totals.paid_orders_7d,
    'paid_orders_30d', totals.paid_orders_30d,
    'delivered_orders_30d', totals.delivered_orders_30d,
    'refunded_orders_30d', totals.refunded_orders_30d,
    'net_item_cents_30d', totals.net_item_cents_30d,
    'missing_receipts_30d', totals.missing_receipts_30d,
    'top_items', coalesce((select jsonb_agg(to_jsonb(popular) order by popular.quantity desc, popular.item_id)
                           from popular), '[]'::jsonb)
  ) from totals;
$$;
revoke all on function public.localgo_merchant_performance(text) from public, anon, authenticated;
grant execute on function public.localgo_merchant_performance(text) to service_role;
