-- Customer addresses and order details are readable only by their customer
-- account and approved drivers who need the shared dispatch board.
create table if not exists public.approved_drivers (
  id uuid primary key references auth.users(id) on delete cascade,
  singleton boolean not null default true
);
alter table public.approved_drivers enable row level security;
grant select on public.approved_drivers to authenticated;
drop policy if exists "driver reads own approval" on public.approved_drivers;
create policy "driver reads own approval" on public.approved_drivers
  for select to authenticated using (id = (select auth.uid()));

create or replace function public.order_customer_still_exists(p_customer_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = p_customer_id)
$$;
revoke all on function public.order_customer_still_exists(uuid) from public, anon;
grant execute on function public.order_customer_still_exists(uuid) to authenticated, service_role;

drop policy if exists "authenticated can read orders" on public.orders;
create policy "authenticated can read orders" on public.orders for select to authenticated
using (
  (customer_id = (select auth.uid()) and exists (
    select 1 from public.customers c where c.id = (select auth.uid())
  ))
  or (exists (
    select 1 from public.approved_drivers d where d.id = (select auth.uid())
  ) and public.order_customer_still_exists(customer_id))
);
