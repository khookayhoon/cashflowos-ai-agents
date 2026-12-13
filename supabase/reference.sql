-- ============================================================
-- KKH OS — Master Reference + Targets & Commitments (from the two Google Sheets
-- in the Drive folder; refreshed on every sync). Safe to re-run.
-- ============================================================

-- Master Reference › Advisors (Short Name is the key used everywhere)
create table if not exists dealer_advisors (
  short_name          text primary key,
  full_name           text,
  toyota_id           text,
  joined              text,
  active              boolean not null default true,
  role                text,
  notes               text,
  productivity_target numeric,
  synced_at           timestamptz not null default now()
);

-- Master Reference › Models (one row per full model code)
create table if not exists model_codes (
  model_code      text primary key,
  model           text,
  variant         text,
  fdp_code        text,
  dashboard_group text not null,
  status          text,
  notes           text,
  synced_at       timestamptz not null default now()
);

-- Targets & Commitments › SA (one row per year + month + advisor)
create table if not exists sa_targets (
  year int not null, month int not null, short_name text not null,
  sales_target numeric, order_commit numeric,
  tss numeric, ssi_outlet numeric, ssi_sa numeric, nps numeric, ins_1st numeric, ins_sub numeric,
  updated text, synced_at timestamptz not null default now(),
  primary key (year, month, short_name)
);

-- Targets & Commitments › Outlet (one row per year + month)
create table if not exists outlet_targets (
  year int not null, month int not null,
  sales numeric, orders numeric,
  tss numeric, ssi_outlet numeric, ssi_sa numeric, nps numeric, ins_1st numeric, ins_sub numeric,
  updated text, synced_at timestamptz not null default now(),
  primary key (year, month)
);

-- Targets & Commitments › OAP (one row per year + model)
create table if not exists oap_targets (
  year int not null, model text not null, model_group text not null,
  oap numeric, rap numeric, updated text, synced_at timestamptz not null default now(),
  primary key (year, model)
);

alter table dealer_advisors enable row level security;
alter table model_codes     enable row level security;
alter table sa_targets      enable row level security;
alter table outlet_targets  enable row level security;
alter table oap_targets     enable row level security;
grant all on dealer_advisors, model_codes, sa_targets, outlet_targets, oap_targets to service_role;
notify pgrst, 'reload schema';
