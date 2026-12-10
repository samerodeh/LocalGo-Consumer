-- A merchant can change its own menu through the backend. The backend alone
-- holds the service role; clients never receive direct table privileges.
create table if not exists public.localgo_menu_products (
  id text primary key check (length(id) between 2 and 200),
  merchant_id text not null references public.localgo_merchants(id),
  name text not null check (length(trim(name)) between 1 and 120),
  category text not null check (length(trim(category)) between 1 and 80),
  description text not null default '' check (length(description) <= 1000),
  price_cents integer not null check (price_cents between 1 and 100000),
  available boolean not null default true,
  image_url text check (image_url is null or (length(image_url) <= 1000 and image_url ~ '^https://')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists localgo_menu_products_merchant_idx
  on public.localgo_menu_products (merchant_id, id);
alter table public.localgo_menu_products enable row level security;
revoke all on public.localgo_menu_products from public, anon, authenticated;
grant select, insert, update on public.localgo_menu_products to service_role;
