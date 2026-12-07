-- The old dispatch endpoint stored 2.5 km for every order regardless of
-- address. Unknown distance is more honest until routing is implemented.
alter table public.orders alter column distance_km drop not null;
update public.orders set distance_km = null where distance_km = 2.5;
