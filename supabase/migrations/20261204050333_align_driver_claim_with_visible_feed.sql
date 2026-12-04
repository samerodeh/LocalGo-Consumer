-- The driver feed exposes available orders to approved drivers. Claiming one
-- must use the same eligibility rule; an expired private offer is not required.
-- The security definer function owns the atomic claim, so direct table writes
-- granted temporarily in the preceding migration are revoked here.
REVOKE UPDATE (accepted_by, accepted_at, eta_minutes, delivery_status, picked_up_at, nearby_at, arrived_at, delivered_at, pickup_photo_url, dropoff_photo_url) ON public.orders FROM authenticated;
REVOKE INSERT (driver_id, order_id, status, updated_at) ON public.driver_orders FROM authenticated;
REVOKE UPDATE (status, updated_at) ON public.driver_orders FROM authenticated;

CREATE OR REPLACE FUNCTION public.driver_accept_offer(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  uid uuid := auth.uid();
  claimed uuid;
BEGIN
  IF uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.approved_drivers WHERE id = uid
  ) THEN
    RAISE EXCEPTION 'Driver approval required' USING errcode = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(uid::text, 0));

  IF EXISTS (
    SELECT 1 FROM public.orders
    WHERE accepted_by = uid
      AND delivery_status IN ('accepted', 'picked_up', 'nearby', 'arrived')
  ) THEN
    RETURN NULL;
  END IF;

  UPDATE public.orders
  SET accepted_by = uid, accepted_at = now(), delivery_status = 'accepted'
  WHERE id = p_order_id
    AND accepted_by IS NULL
    AND status = 'available'
    AND delivery_status = 'available'
    AND public.order_customer_still_exists(customer_id)
  RETURNING id INTO claimed;

  IF claimed IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.driver_orders (driver_id, order_id, status, updated_at)
  VALUES (uid, claimed, 'accepted', now())
  ON CONFLICT (driver_id, order_id)
  DO UPDATE SET status = 'accepted', updated_at = now();

  UPDATE public.driver_dispatch
  SET offer_order_id = NULL, offer_expires_at = NULL, updated_at = now()
  WHERE driver_id = uid AND offer_order_id = claimed;

  RETURN jsonb_build_object('ok', true, 'acceptedAt', now());
END
$function$;
