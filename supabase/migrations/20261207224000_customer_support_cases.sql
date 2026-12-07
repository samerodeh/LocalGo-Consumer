-- Private customer cases. Only FastAPI's verified customer route may read or
-- submit them; staff resolution requires a separate audited operator flow.
create table if not exists public.localgo_support_cases (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  category text not null check (category in ('delivery', 'missing_item', 'payment', 'other')),
  message text not null check (length(trim(message)) between 10 and 2000),
  status text not null default 'open' check (status in ('open', 'in_review', 'resolved')),
  resolution_note text check (resolution_note is null or length(resolution_note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists localgo_support_cases_customer_created_idx
  on public.localgo_support_cases (customer_id, created_at desc);
alter table public.localgo_support_cases enable row level security;
revoke all on public.localgo_support_cases from public, anon, authenticated;
grant select, insert, update on public.localgo_support_cases to service_role;
