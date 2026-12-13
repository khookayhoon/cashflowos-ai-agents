-- ============================================================
-- KKH OS — per-advisor monthly KPI figures keyed in by Owner / Manager / Admin
-- on the Advisor KPIs page (from Toyota's portal reports). Safe to re-run.
--   metric = tss | ssi_outlet | ssi_sa | nps | ins_1st | ins_sub | myapps        (actuals)
--          | ins_1st_target | ins_sub_target | myapps_target                   (targets)
-- Sales actuals come live from dealer_sales; TSS target = 15% of sales (computed).
-- ============================================================
create table if not exists sa_kpi (
  year        int     not null,
  month       int     not null check (month between 1 and 12),
  short_name  text    not null,
  metric      text    not null,
  value       numeric not null,
  updated_by  text,
  updated_at  timestamptz not null default now(),
  primary key (year, month, short_name, metric)
);
alter table sa_kpi enable row level security;
grant all on sa_kpi to service_role;
notify pgrst, 'reload schema';
