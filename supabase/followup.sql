-- ============================================================
-- KKH OS — Booking Follow-up agent. Safe to re-run.
-- ============================================================
alter table dealer_orders add column if not exists match_aging_days int;  -- STM "Match Aging"
-- A follow-up approved by Owner/Manager isn't flagged again until `until`.
create table if not exists followup_snooze (
  item_key text primary key, check_kind text, rco_no text, advisor text,
  until date not null, action_id bigint, created_at timestamptz not null default now()
);
alter table followup_snooze enable row level security;
grant all on followup_snooze to service_role;
notify pgrst, 'reload schema';
