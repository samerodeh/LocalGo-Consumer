-- Public image URLs remain in existing customer screens and emails, but
-- clients cannot list the bucket or replace a proof photo. Only the driver
-- assigned to the UUID-named order folder may add a new image.
drop policy if exists "order photos are publicly readable" on storage.objects;
drop policy if exists "authenticated can upload order photos" on storage.objects;
drop policy if exists "authenticated can update order photos" on storage.objects;

create policy "assigned driver can upload order photo" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'order-photos'
    and exists (
      select 1 from public.orders o
      where o.id::text = (storage.foldername(name))[1]
        and o.accepted_by = (select auth.uid())
        and o.delivery_status in ('accepted', 'picked_up', 'nearby', 'arrived')
    )
  );
