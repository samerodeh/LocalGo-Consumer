CREATE OR REPLACE FUNCTION public.driver_decline_offer(p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.approved_drivers WHERE id=uid) THEN
    RAISE EXCEPTION 'Driver approval required' USING errcode='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,0));
  IF NOT EXISTS (SELECT 1 FROM public.orders
                 WHERE id=p_order_id AND accepted_by IS NULL
                   AND status='available' AND delivery_status='available'
                   AND public.order_customer_still_exists(customer_id)) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.driver_orders(driver_id,order_id,status,updated_at)
  VALUES(uid,p_order_id,'declined',now())
  ON CONFLICT(driver_id,order_id)
  DO UPDATE SET status='declined',updated_at=now();
  UPDATE public.driver_dispatch
  SET offer_order_id=NULL,offer_expires_at=NULL,updated_at=now()
  WHERE driver_id=uid AND offer_order_id=p_order_id;
  RETURN jsonb_build_object('ok',true);
END
$function$;

-- Keep the existing transition and Storage ownership checks, but require a
-- proof photo at pickup as well as at delivery.
DO $migration$
DECLARE definition text;
DECLARE old_guard text := $$if p_status='delivered' and p_photo_url is null then raise exception 'Uploaded drop-off photo required' using errcode='22023'; end if;$$;
DECLARE new_guard text := $$if p_status in ('picked_up','delivered') and p_photo_url is null then raise exception 'Uploaded proof photo required' using errcode='22023'; end if;$$;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO definition FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='driver_update_status';
  IF definition IS NULL OR position(old_guard IN definition)=0 THEN
    RAISE EXCEPTION 'Expected driver_update_status proof guard not found';
  END IF;
  EXECUTE replace(definition,old_guard,new_guard);
END
$migration$;
