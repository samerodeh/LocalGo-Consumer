-- Deploy both updated apps and backend before applying this cutover.
-- Stored public-style URLs remain stable references; clients sign them before
-- display, and the backend fetches via the authenticated Storage endpoint.
update storage.buckets set public = false where id = 'order-photos';
drop policy if exists "order photos are publicly readable" on storage.objects;
drop policy if exists "order participants can read proof photos" on storage.objects;
create policy "order participants can read proof photos" on storage.objects
  for select to authenticated using (
    bucket_id = 'order-photos' and exists (
      select 1 from public.orders o
      where o.id::text = (storage.foldername(name))[1]
        and (o.customer_id = (select auth.uid())
             or o.accepted_by = (select auth.uid()))
    )
  );
