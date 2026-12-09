-- A support case can come from a customer or a verified driver account.
alter table public.localgo_support_cases
  add column if not exists requester_type text not null default 'customer'
  check (requester_type in ('customer', 'driver'));
create index if not exists localgo_support_cases_driver_idx
  on public.localgo_support_cases (customer_id, created_at desc)
  where requester_type = 'driver';
