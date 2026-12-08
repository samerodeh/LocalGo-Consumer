-- One full Stripe refund per paid order, claimed atomically with the support case.
-- The refund is reserved before the external Stripe call. A retry uses the same
-- idempotency key; after its safe window, staff must reconcile manually.
create table if not exists public.localgo_support_refunds (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null unique references public.localgo_support_cases(id),
  order_id uuid not null unique references public.orders(id),
  actor_id uuid references auth.users(id) on delete set null,
  payment_intent_id text not null,
  amount_cents integer not null check (amount_cents > 0),
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'failed')),
  stripe_refund_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.localgo_support_refunds enable row level security;
revoke all on public.localgo_support_refunds from public, anon, authenticated;
grant select on public.localgo_support_refunds to service_role;

create or replace function public.localgo_support_refund_claim(p_case_id uuid, p_actor_id uuid)
returns setof public.localgo_support_refunds
language plpgsql security definer set search_path = '' as $$
declare
  v_case public.localgo_support_cases%rowtype;
  v_order public.orders%rowtype;
  v_refund public.localgo_support_refunds%rowtype;
begin
  select * into v_case from public.localgo_support_cases where id = p_case_id for update;
  if not found then raise exception 'Support case not found'; end if;
  if v_case.order_id is null then
    raise exception 'A refund requires an order-linked case';
  end if;
  select * into v_order from public.orders where id = v_case.order_id for update;
  if not found or v_order.payment_intent_id is null or
     v_order.customer_id::text is distinct from v_case.customer_id::text then
    raise exception 'No matching paid customer order';
  end if;
  select * into v_refund from public.localgo_support_refunds where order_id = v_order.id;
  if found then
    if v_refund.case_id <> p_case_id then raise exception 'Order has another refund case'; end if;
    return next v_refund;
    return;
  end if;
  if v_case.status <> 'in_review' then
    raise exception 'Case must be in review before a refund';
  end if;
  insert into public.localgo_support_refunds
    (case_id, order_id, actor_id, payment_intent_id, amount_cents)
  values (p_case_id, v_order.id, p_actor_id, v_order.payment_intent_id,
          (v_order.order_total * 100)::integer)
  returning * into v_refund;
  insert into public.localgo_support_case_events
    (case_id, actor_id, previous_status, status, note)
  values (p_case_id, p_actor_id, v_case.status, v_case.status, 'Full refund requested');
  return next v_refund;
end;
$$;
revoke all on function public.localgo_support_refund_claim(uuid, uuid) from public, anon, authenticated;
grant execute on function public.localgo_support_refund_claim(uuid, uuid) to service_role;

create or replace function public.localgo_support_refund_record(
  p_refund_id uuid, p_actor_id uuid, p_stripe_refund_id text, p_status text
) returns setof public.localgo_support_refunds
language plpgsql security definer set search_path = '' as $$
declare v_refund public.localgo_support_refunds%rowtype;
begin
  if p_status not in ('pending', 'succeeded', 'failed') or
     p_stripe_refund_id is null or length(trim(p_stripe_refund_id)) = 0 then
    raise exception 'Invalid refund result';
  end if;
  select * into v_refund from public.localgo_support_refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund not found'; end if;
  if v_refund.stripe_refund_id is not null and v_refund.stripe_refund_id <> p_stripe_refund_id then
    raise exception 'Refund ID conflict';
  end if;
  if v_refund.status = 'succeeded' and p_status <> 'succeeded' then
    raise exception 'Cannot reverse a successful refund';
  end if;
  if v_refund.status is distinct from p_status or v_refund.stripe_refund_id is null then
    update public.localgo_support_refunds
      set status = p_status, stripe_refund_id = p_stripe_refund_id, updated_at = now()
      where id = p_refund_id returning * into v_refund;
    insert into public.localgo_support_case_events
      (case_id, actor_id, previous_status, status, note)
    values (v_refund.case_id, p_actor_id, 'in_review', 'in_review',
            'Stripe refund ' || p_status || ': ' || p_stripe_refund_id);
  end if;
  return next v_refund;
end;
$$;
revoke all on function public.localgo_support_refund_record(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.localgo_support_refund_record(uuid, uuid, text, text)
  to service_role;

-- A case with money still moving cannot be presented as resolved.
create or replace function public.localgo_support_transition(
  p_case_id uuid, p_actor_id uuid, p_status text, p_note text default null
) returns setof public.localgo_support_cases
language plpgsql security definer set search_path = '' as $$
declare
  current_case public.localgo_support_cases%rowtype;
  clean_note text := nullif(trim(p_note), '');
  previous_status text;
begin
  if p_status not in ('in_review', 'resolved') then raise exception 'Invalid support status'; end if;
  if clean_note is not null and length(clean_note) > 2000 then raise exception 'Support note is too long'; end if;
  if p_status = 'resolved' and (clean_note is null or length(clean_note) < 10) then
    raise exception 'A resolution requires an explanation';
  end if;
  select * into current_case from public.localgo_support_cases where id = p_case_id for update;
  if not found then raise exception 'Support case not found'; end if;
  if current_case.status = 'resolved' or current_case.status = p_status then
    raise exception 'Invalid support transition';
  end if;
  if p_status = 'resolved' and exists (
    select 1 from public.localgo_support_refunds
    where case_id = p_case_id and status = 'pending'
  ) then raise exception 'Refund is still pending'; end if;
  previous_status := current_case.status;
  update public.localgo_support_cases set status = p_status,
    resolution_note = case when p_status = 'resolved' then clean_note else resolution_note end,
    updated_at = now() where id = p_case_id returning * into current_case;
  insert into public.localgo_support_case_events (case_id, actor_id, previous_status, status, note)
    values (p_case_id, p_actor_id, previous_status, p_status, clean_note);
  return next current_case;
end;
$$;
revoke all on function public.localgo_support_transition(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.localgo_support_transition(uuid, uuid, text, text)
  to service_role;
