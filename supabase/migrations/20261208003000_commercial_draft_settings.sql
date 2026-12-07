-- Draft values only. No customer API reads this table, and no checkout code
-- applies points, referral credits, discounts, or subscriptions yet.
create table if not exists public.localgo_commercial_settings (
  id smallint primary key default 1 check (id = 1),
  points_per_cad numeric(8,2) not null default 0 check (points_per_cad >= 0 and points_per_cad <= 100),
  point_value_cents integer not null default 0 check (point_value_cents between 0 and 100),
  referral_inviter_points integer not null default 0 check (referral_inviter_points between 0 and 100000),
  referral_invitee_points integer not null default 0 check (referral_invitee_points between 0 and 100000),
  plus_monthly_cents integer not null default 0 check (plus_monthly_cents between 0 and 100000),
  plus_delivery_discount_cents integer not null default 0 check (plus_delivery_discount_cents between 0 and 10000),
  publication_status text not null default 'draft' check (publication_status = 'draft'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.localgo_commercial_settings (id) values (1) on conflict (id) do nothing;
alter table public.localgo_commercial_settings enable row level security;
revoke all on public.localgo_commercial_settings from public, anon, authenticated;
grant select, update on public.localgo_commercial_settings to service_role;
