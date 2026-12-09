-- Keep an audit record whenever staff hide or restore a public review.
create table if not exists public.localgo_review_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.localgo_reviews(order_id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  previous_status text not null,
  status text not null,
  reason text not null check (length(trim(reason)) between 10 and 1000),
  created_at timestamptz not null default now()
);
alter table public.localgo_review_events enable row level security;
revoke all on public.localgo_review_events from public, anon, authenticated;
grant select on public.localgo_review_events to service_role;

create or replace function public.localgo_moderate_review(
  p_order_id uuid, p_actor_id uuid, p_status text, p_reason text
) returns setof public.localgo_reviews
language plpgsql security definer set search_path = '' as $$
declare v_review public.localgo_reviews%rowtype;
declare v_previous text;
begin
  if p_status not in ('published', 'hidden') or
     length(trim(coalesce(p_reason, ''))) not between 10 and 1000 then
    raise exception 'Invalid review decision';
  end if;
  select * into v_review from public.localgo_reviews where order_id = p_order_id for update;
  if not found then raise exception 'Review not found'; end if;
  if v_review.status = p_status then raise exception 'Review status is unchanged'; end if;
  v_previous := v_review.status;
  update public.localgo_reviews set status = p_status
    where order_id = p_order_id returning * into v_review;
  insert into public.localgo_review_events
    (order_id, actor_id, previous_status, status, reason)
  values (p_order_id, p_actor_id, v_previous, p_status, trim(p_reason));
  return next v_review;
end;
$$;
revoke all on function public.localgo_moderate_review(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.localgo_moderate_review(uuid,uuid,text,text)
  to service_role;
