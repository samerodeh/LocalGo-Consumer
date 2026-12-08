-- Immutable server-priced components of a paid order. Legacy rows remain null
-- and are excluded from merchant gross item value until reconciled.
alter table public.orders add column if not exists items_subtotal_cents integer
  check (items_subtotal_cents >= 0);
alter table public.orders add column if not exists delivery_fee_cents integer
  check (delivery_fee_cents >= 0);
alter table public.orders add column if not exists tip_cents integer
  check (tip_cents >= 0);

create or replace function public.localgo_merchant_sales(p_merchant_id text)
returns table (paid_order_count bigint, gross_items_cents bigint,
               missing_breakdown_count bigint)
language sql stable set search_path = public
as $$
  select count(*) filter (where items_subtotal_cents is not null),
         coalesce(sum(items_subtotal_cents), 0)::bigint,
         count(*) filter (where items_subtotal_cents is null)
  from public.orders
  where merchant_id = p_merchant_id and payment_intent_id is not null;
$$;
revoke all on function public.localgo_merchant_sales(text) from public, anon, authenticated;
grant execute on function public.localgo_merchant_sales(text) to service_role;
