-- The driver endpoints forward the driver's JWT, so PostgREST needs column
-- privileges in addition to the existing approved-driver RLS policies.
-- Keep financial and customer fields read-only to drivers.
GRANT UPDATE (
  accepted_by, accepted_at, eta_minutes, delivery_status,
  picked_up_at, nearby_at, arrived_at, delivered_at,
  pickup_photo_url, dropoff_photo_url
) ON public.orders TO authenticated;

GRANT INSERT (driver_id, order_id, status, updated_at)
  ON public.driver_orders TO authenticated;
GRANT UPDATE (status, updated_at)
  ON public.driver_orders TO authenticated;
