-- ============================================================
-- KKH OS — daily 8am Dealer Morning Brief log. Safe to re-run.
-- One row per Malaysian day: stops the 9am backup from sending twice, and keeps
-- a snapshot of the numbers so tomorrow's brief can show "since yesterday".
-- ============================================================
create table if not exists brief_runs (
  day       date primary key,                -- Malaysia date
  sent_at   timestamptz not null default now(),
  trigger   text not null,                   -- 'pgcron' (8:00) | 'vercel' (9:00 backup) | 'manual'
  ok        boolean not null default true,
  sent_to   int not null default 0,
  snapshot  jsonb not null default '{}'::jsonb,
  message   text
);
alter table brief_runs enable row level security;
grant all on brief_runs to service_role;
notify pgrst, 'reload schema';
