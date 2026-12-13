-- ============================================================
-- KKH OS — display names + model groups. Safe to re-run.
-- ============================================================

-- 1) Display name chosen by the Owner (shown instead of the person's name).
alter table app_users add column if not exists display_name text;

-- 2) Model groups: model-code family (text before the first '-') → group.
--    The 5 main models for 2026; any code not listed counts as 'Others'.
create table if not exists model_groups (
  code_prefix  text primary key,
  model_group  text not null check (model_group in ('Vios','Yaris','Cross','Hilux','Veloz','Others')),
  updated_by   text,
  updated_at   timestamptz not null default now()
);
insert into model_groups (code_prefix, model_group) values
  ('NGC102R','Vios'), ('NSP151R','Vios'),
  ('NYC100R','Yaris'), ('NYC200R','Yaris'), ('NGC200R','Yaris'),
  ('ZSG10R','Cross'), ('ZVG10R','Cross'),
  ('GUN125R','Hilux'), ('GUN126R','Hilux'),
  ('W151RE','Veloz')
on conflict (code_prefix) do nothing;

alter table model_groups enable row level security;
grant all on model_groups to service_role;
notify pgrst, 'reload schema';
