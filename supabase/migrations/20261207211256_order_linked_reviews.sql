-- A review is tied to a server-priced merchant and one delivered order.
-- The FastAPI route verifies customer ownership and delivery before inserting.
alter table public.orders
  add column if not exists merchant_id text;

create table if not exists public.localgo_reviews (
  order_id uuid primary key references public.orders(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  merchant_id text not null,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (length(comment) <= 1500),
  status text not null default 'published'
    check (status in ('published', 'hidden')),
  created_at timestamptz not null default now()
);

create index if not exists localgo_reviews_merchant_published_idx
  on public.localgo_reviews (merchant_id, created_at desc)
  where status = 'published';

alter table public.localgo_reviews enable row level security;
-- No direct client access: public reads use a projection from FastAPI and
-- writes use the server's verified customer session and service role.
revoke all on public.localgo_reviews from public, anon, authenticated;
grant select, insert, update on public.localgo_reviews to service_role;

create or replace view public.localgo_review_stats
  with (security_invoker = true) as
  select merchant_id, count(*)::integer as review_count,
         round(avg(rating)::numeric, 1) as average_rating
  from public.localgo_reviews
  where status = 'published'
  group by merchant_id;
revoke all on public.localgo_review_stats from public, anon, authenticated;
grant select on public.localgo_review_stats to service_role;
