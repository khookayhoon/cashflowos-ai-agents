-- ============================================================
-- KKH OS — Sales tab "current situation" (MTD performance, risk review,
-- C/F and MTD orders by model). Safe to re-run.
-- ============================================================
-- Booking (RCO) date of each sold car, from the Sales Register.
alter table dealer_sales  add column if not exists rco_date date;
-- Why a booking left the STM Outstanding export: 'invoiced' or 'cancelled' (detected from 13 Dec 2026).
alter table dealer_orders add column if not exists closed_reason text;
alter table dealer_orders add column if not exists closed_at date;

-- Targets & Commitments › Model (one row per year + month + model group).
create table if not exists model_targets (
  year int not null, month int not null, model_group text not null,
  sales_target numeric, order_target numeric, updated text,
  synced_at timestamptz not null default now(),
  primary key (year, month, model_group)
);
alter table model_targets enable row level security;
grant all on model_targets to service_role;
notify pgrst, 'reload schema';
