-- The merchant order inbox filters by merchant and paid status, newest first.
create index if not exists orders_merchant_paid_recent_idx
  on public.orders (merchant_id, created_at desc)
  where payment_intent_id is not null;
