-- Staff transitions and their audit record happen in one transaction.
create table if not exists public.localgo_support_case_events (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.localgo_support_cases(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  previous_status text not null,
  status text not null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists localgo_support_case_events_case_idx
  on public.localgo_support_case_events (case_id, created_at);
alter table public.localgo_support_case_events enable row level security;
revoke all on public.localgo_support_case_events from public, anon, authenticated;
grant select, insert on public.localgo_support_case_events to service_role;

create or replace function public.localgo_support_transition(
  p_case_id uuid, p_actor_id uuid, p_status text, p_note text default null
) returns setof public.localgo_support_cases
language plpgsql security definer set search_path = '' as $$
declare
  current_case public.localgo_support_cases%rowtype;
  clean_note text := nullif(trim(p_note), '');
  previous_status text;
begin
  if p_status not in ('in_review', 'resolved') then
    raise exception 'Invalid support status';
  end if;
  if clean_note is not null and length(clean_note) > 2000 then
    raise exception 'Support note is too long';
  end if;
  if p_status = 'resolved' and (clean_note is null or length(clean_note) < 10) then
    raise exception 'A resolution requires an explanation';
  end if;
  select * into current_case from public.localgo_support_cases
    where id = p_case_id for update;
  if not found then raise exception 'Support case not found'; end if;
  if current_case.status = 'resolved' or current_case.status = p_status then
    raise exception 'Invalid support transition';
  end if;
  previous_status := current_case.status;
  update public.localgo_support_cases
    set status = p_status,
        resolution_note = case when p_status = 'resolved' then clean_note else resolution_note end,
        updated_at = now()
    where id = p_case_id returning * into current_case;
  insert into public.localgo_support_case_events
    (case_id, actor_id, previous_status, status, note)
    values (p_case_id, p_actor_id, previous_status, p_status, clean_note);
  return next current_case;
end;
$$;
revoke all on function public.localgo_support_transition(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.localgo_support_transition(uuid, uuid, text, text)
  to service_role;
