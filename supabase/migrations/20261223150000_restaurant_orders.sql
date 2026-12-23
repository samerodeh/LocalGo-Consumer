-- Restaurant tablet flow. Additive only: with uses_tablet = false (the default)
-- orders behave exactly as before. All writes here are made by the backend with
-- the service role; signed-in users get no new write access.
alter table public.localgo_merchants
  add column if not exists uses_tablet boolean not null default false,
  add column if not exists paused_until timestamptz;

alter table public.orders
  add column if not exists restaurant_status text
    check (restaurant_status in ('new','awaiting_customer','processing','preparing','ready','cancelled')),
  add column if not exists restaurant_status_at timestamptz,
  add column if not exists restaurant_alerted_at timestamptz,
  add column if not exists prep_minutes integer check (prep_minutes between 1 and 180),
  add column if not exists unavailable_item_ids text[],
  add column if not exists payment_state text check (payment_state in ('held','charged','released','refunded')),
  add column if not exists cancel_reason text;

create index if not exists orders_restaurant_open_idx on public.orders (restaurant_status, restaurant_status_at)
  where restaurant_status in ('new','awaiting_customer','processing');

create table if not exists public.localgo_sold_out (
  merchant_id text not null references public.localgo_merchants(id) on delete cascade,
  item_id text not null,
  until timestamptz,
  primary key (merchant_id, item_id)
);
alter table public.localgo_sold_out enable row level security;
revoke all on public.localgo_sold_out from anon, authenticated;
grant all on public.localgo_sold_out to service_role;

-- A driver cannot claim an order the restaurant has not accepted. Skipping the
-- row makes driver_accept_offer report it as unavailable.
create or replace function public.localgo_guard_restaurant_claim() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.accepted_by is null and new.accepted_by is not null
     and old.restaurant_status is not null and old.restaurant_status not in ('preparing','ready') then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists localgo_guard_restaurant_claim on public.orders;
create trigger localgo_guard_restaurant_claim before update on public.orders
  for each row execute function public.localgo_guard_restaurant_claim();

-- A cancelled order took no money (or gave it back), so it is not a sale.

create or replace function public.localgo_merchant_sales(p_merchant_id text)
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
  where o.merchant_id = p_merchant_id and o.payment_intent_id is not null
      and o.restaurant_status is distinct from 'cancelled';
$$;

create or replace function public.localgo_merchant_performance(p_merchant_id text)
returns jsonb language sql stable set search_path = public as $$
  with paid as (
    select o.id, o.created_at, o.delivery_status, o.items_subtotal_cents,
           o.receipt_lines, r.status as refund_status
    from public.orders o
    left join public.localgo_support_refunds r on r.order_id = o.id
    where o.merchant_id = p_merchant_id
      and o.payment_intent_id is not null
      and o.restaurant_status is distinct from 'cancelled'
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
