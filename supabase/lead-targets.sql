-- ============================================================
-- KKH OS — monthly lead target per advisor (how many new leads each SA
-- should key in). Set by the Owner / Manager on the Targets page.
-- Kept apart from sa_targets so a Drive sync never wipes it. Safe to re-run.
-- Leads themselves stay in `records` (category='lead', meta.advisor = short name).
-- ============================================================
create table if not exists lead_targets (
  year        int  not null,
  month       int  not null check (month between 1 and 12),
  short_name  text not null,
  target      int  not null check (target >= 0),
  updated_by  text,
  updated_at  timestamptz not null default now(),
  primary key (year, month, short_name)
);
alter table lead_targets enable row level security;
grant all on lead_targets to service_role;
notify pgrst, 'reload schema';
