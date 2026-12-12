-- ============================================================
-- KKH OS — KPI targets + actuals for the Dashboard scorecard. Safe to re-run.
--   kpi_targets: typed in by Owner/Manager on the KPI Targets page.
--     month = 0  → a single yearly target (SSI / NPS scores)
--     month 1-12 → monthly target for count measures (OAP sales, TSS, renewals)
--   kpi_actuals: monthly actuals read from portal exports in Drive
--     (YTD vehicle sales are counted live from dealer_sales instead).
-- ============================================================
create table if not exists kpi_targets (
  year        int     not null,
  month       int     not null check (month between 0 and 12),
  metric      text    not null,
  target      numeric not null,
  updated_by  text,
  updated_at  timestamptz not null default now(),
  primary key (year, month, metric)
);

create table if not exists kpi_actuals (
  year       int     not null,
  month      int     not null check (month between 1 and 12),
  metric     text    not null,
  value      numeric not null,
  source     text,
  synced_at  timestamptz not null default now(),
  primary key (year, month, metric)
);

alter table kpi_targets enable row level security;
alter table kpi_actuals enable row level security;
grant all on kpi_targets, kpi_actuals to service_role;
notify pgrst, 'reload schema';
