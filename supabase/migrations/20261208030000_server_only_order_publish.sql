-- Paid orders are published only by the backend after it verifies Stripe.
-- Client INSERT grants/policies permit forged driver-feed rows and gross sales.
drop policy if exists "anon can insert orders" on public.orders;
drop policy if exists "customer inserts own order" on public.orders;
revoke insert on public.orders from anon, authenticated;
grant insert on public.orders to service_role;
