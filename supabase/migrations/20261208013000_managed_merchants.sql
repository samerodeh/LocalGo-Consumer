-- Merchant profile publication is controlled by LocalGO staff. Owners may
-- update their profile after an admin attaches a verified account.
create table if not exists public.localgo_merchants (
  id text primary key check (id ~ '^[a-z0-9-]{2,80}$'),
  owner_id uuid references auth.users(id) on delete set null,
  name text not null check (length(trim(name)) between 2 and 120),
  cuisine text not null default '' check (length(cuisine) <= 120),
  address text not null check (length(trim(address)) between 5 and 240),
  merchant_type text not null default 'restaurant'
    check (merchant_type in ('restaurant', 'grocery', 'retail')),
  publication_status text not null default 'draft'
    check (publication_status in ('draft', 'published')),
  local_business_opt_in boolean not null default false,
  opening_hours jsonb,
  delivery_eta_minutes integer check (delivery_eta_minutes between 1 and 240),
  delivery_fee_cents integer not null default 500 check (delivery_fee_cents between 0 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists localgo_merchants_public_idx
  on public.localgo_merchants (merchant_type, id)
  where publication_status = 'published';
create index if not exists localgo_merchants_owner_idx
  on public.localgo_merchants (owner_id) where owner_id is not null;
alter table public.localgo_merchants enable row level security;
revoke all on public.localgo_merchants from public, anon, authenticated;
grant select, insert, update on public.localgo_merchants to service_role;

insert into public.localgo_merchants
  (id, name, cuisine, address, merchant_type, publication_status, delivery_eta_minutes)
values
  ('al-taib', 'Al Taib', 'Boulangerie & Grills', '2125 Guy St, Montreal, QC',
   'restaurant', 'published', 20),
  ('chateau-kabab', 'Château Kabab', 'Persian & Iraqi Grill',
   '2140 Rue Guy, Montreal, QC', 'restaurant', 'draft', 30)
on conflict (id) do nothing;
