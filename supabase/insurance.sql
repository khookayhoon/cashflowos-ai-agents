-- ============================================================
-- KKH OS — Insurance Renewal tab (owner, 25 Dec 2026). Safe to re-run.
-- Run once in Supabase › SQL Editor.
--
-- insurance_policies  — one row per policy from Toyota's insurance reports in the Drive folder:
--                        VD120R1 "New Insurance Retention" (1st-year cover on cars we sold, by chassis)
--                        VD130R1 "Insurance Renewal Retention" (policies we renewed, by reg no).
--                        End date = expiry = the month the renewal is due (the target month).
-- insurance_followups — what the SA / office marked: Renewed (insurer, cover note, premium) or Not renewing.
-- insurance_files     — which Drive files were already read (so old files aren't downloaded every sync).
-- ============================================================
create table if not exists insurance_policies (
  policy_key      text primary key,          -- '1:<chassis>:<end>' or 'R:<reg no>:<end>'
  report          text not null check (report in ('first', 'renewal')),
  report_month    text,                      -- 'YYYY-MM' the Toyota report is for
  chassis_no      text,
  reg_no          text,
  invoice_no      text,
  invoice_date    date,
  customer_name   text,
  prev_cover_note text,
  cover_note      text,
  inception_date  date,
  end_date        date not null,
  insurer         text,
  cover_type      text,
  handler         text,                      -- VD130R1: who renewed it last time (SA full name or OFFICE)
  source_file     text,
  synced_at       timestamptz not null default now()
);
create index if not exists insurance_policies_end on insurance_policies (end_date);
create index if not exists insurance_policies_reg on insurance_policies (reg_no);
create index if not exists insurance_policies_chassis on insurance_policies (chassis_no);

create table if not exists insurance_followups (
  policy_key  text primary key,
  outcome     text not null check (outcome in ('renewed', 'not_renewing')),
  insurer     text,
  cover_note  text,
  premium     numeric,
  reason      text,
  by_name     text,
  updated_at  timestamptz not null default now()
);

create table if not exists insurance_files (
  file_id       text primary key,
  modified_time text,
  name          text,
  report        text,                         -- 'first' | 'renewal' | 'other'
  report_month  text,
  rows          integer,
  imported_at   timestamptz not null default now()
);

alter table insurance_policies enable row level security;
alter table insurance_followups enable row level security;
alter table insurance_files enable row level security;
notify pgrst, 'reload schema';
