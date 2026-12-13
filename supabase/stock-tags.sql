-- ============================================================
-- KKH OS — Stock tab: optional accessories + KKH OS car tags
-- (booking tagged to a car, or a transfer out). Safe to re-run.
-- ============================================================
alter table dealer_stock       add column if not exists opt_accy text;
alter table dealer_allocations add column if not exists opt_accy text;
alter table dealer_orders      add column if not exists opt_accy text;

-- One tag per car. car_key = '<FDP month YYYY-MM>:<FDP sequence>' (same in both Toyota exports).
create table if not exists stock_tags (
  car_key     text primary key,
  kind        text not null check (kind in ('order', 'swap_out', 'd2d_out')),
  rco_no      text,          -- kind = order
  outlet      text,          -- kind = swap_out / d2d_out: where the car goes
  note        text,
  chassis_no  text,
  model_code  text,
  tagged_by   text,
  tagged_at   timestamptz not null default now()
);
create unique index if not exists stock_tags_rco on stock_tags (rco_no) where rco_no is not null;
alter table stock_tags enable row level security;
grant all on stock_tags to service_role;
notify pgrst, 'reload schema';

-- Master Reference › Outlets (for swap out / D2D out).
create table if not exists outlets (outlet_code text primary key, outlet_name text, note text, synced_at timestamptz not null default now());
alter table outlets enable row level security;
grant all on outlets to service_role;
notify pgrst, 'reload schema';

-- Owner's own FDP working sheet ("FDP N…" file in Drive): Type / Month / From per car.
create table if not exists fdp_plan (plan_key text primary key, tab text, in_type text, month_label text, from_code text, from_outlet text, seq text, chassis_no text, synced_at timestamptz not null default now());
alter table fdp_plan enable row level security;
grant all on fdp_plan to service_role;
notify pgrst, 'reload schema';

-- New stock not in the FDP N sheet: Owner/Manager set Type / From / Month in KKH OS.
create table if not exists car_plan (car_key text primary key, in_type text, from_code text, month text, chassis_no text, set_by text, set_at timestamptz not null default now());
alter table car_plan enable row level security;
grant all on car_plan to service_role;
notify pgrst, 'reload schema';

-- Stock ledger: full FDP N sheet columns + the current stock month (month rollover).
alter table fdp_plan add column if not exists model_code text, add column if not exists colour text, add column if not exists accy text,
  add column if not exists status text, add column if not exists location text, add column if not exists rco_no text,
  add column if not exists customer text, add column if not exists sa_name text, add column if not exists di text, add column if not exists model_year text;
create table if not exists app_settings (key text primary key, value text, updated_by text, updated_at timestamptz not null default now());
alter table app_settings enable row level security;
grant all on app_settings to service_role;
insert into app_settings (key, value, updated_by) values ('stock_month', '2026-12', 'setup') on conflict (key) do nothing;
notify pgrst, 'reload schema';
