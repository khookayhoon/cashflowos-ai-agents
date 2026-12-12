-- ============================================================
-- KKH OS — DEALER DATA (Toyota/UMW portal exports) + payment proofs.
-- Safe to re-run. Customer data is NAME ONLY by owner decision.
-- ============================================================

create table if not exists dealer_sales (
  chassis_no      text primary key,
  invoice_no      text,
  invoice_date    date,
  model_code      text,
  colour          text,
  reg_no          text,
  reg_date        date,
  rco_no          text,
  customer_ref    text,
  customer_name   text,
  advisor_code    text,
  advisor_name    text,
  invoice_amount  numeric,
  hp_amount       numeric,
  bank_code       text,
  synced_at       timestamptz not null default now()
);
create index if not exists dealer_sales_inv_date_idx on dealer_sales (invoice_date desc);
create index if not exists dealer_sales_advisor_idx on dealer_sales (upper(advisor_name));

create table if not exists dealer_orders (
  rco_no          text primary key,
  rco_date        date,
  ap_date         date,
  fdp_seq         text,
  model_code      text,
  matched_chassis text,
  ext_colour      text,
  int_colour      text,
  model_year      int,
  advisor_name    text,
  customer_name   text,
  order_status    text,
  down_payment    boolean,
  e_drafter       boolean,
  e_excise        boolean,
  trade_in        boolean,
  jpj_reg         boolean,
  di_date         date,
  rco_aging_days  int,
  active          boolean not null default true,   -- false = no longer in the latest STM export
  synced_at       timestamptz not null default now()
);
create index if not exists dealer_orders_advisor_idx on dealer_orders (upper(advisor_name));

create table if not exists dealer_stock (
  stock_key           text primary key,
  stock_type          text,
  fdp_month           date,
  fdp_seq             text,
  ap_date             date,
  sdp_date            date,
  di_date             date,
  outlet_receipt_date date,
  model_code          text,
  chassis_no          text,
  engine_no           text,
  ext_colour          text,
  int_colour          text,
  model_year          int,
  rco_no              text,
  active              boolean not null default true,
  synced_at           timestamptz not null default now()
);

create table if not exists dealer_allocations (
  alloc_key            text primary key,
  fdp_type             text,
  fdp_seq              text,
  allocation_plan_date date,
  allocation_date      date,
  payment_due_date     date,
  sdp_date             date,
  di_date              date,
  model_code           text,
  chassis_no           text,
  colour               text,
  rco_no               text,
  reserved             boolean,
  remarks              text,
  active               boolean not null default true,
  synced_at            timestamptz not null default now()
);

-- Payment proofs uploaded by advisors; Admin / Owner / Manager / Executive verify them.
create table if not exists payment_proofs (
  id               bigint generated always as identity primary key,
  kind             text not null check (kind in ('booking_fee','down_payment','insurance_1st','insurance_renewal','bank_disbursement')),
  chassis_no       text,
  rco_no           text,
  amount           numeric not null check (amount > 0),
  received_date    date not null,
  file_path        text not null,
  file_mime        text,
  file_name        text,
  note             text,
  status           text not null default 'submitted' check (status in ('submitted','verified','rejected')),
  uploaded_by      bigint references app_users(id) on delete set null,
  uploaded_by_name text,
  verified_by      bigint references app_users(id) on delete set null,
  verified_by_name text,
  verified_at      timestamptz,
  reject_reason    text,
  created_at       timestamptz not null default now(),
  check (chassis_no is not null or rco_no is not null)
);
create index if not exists payment_proofs_chassis_idx on payment_proofs (chassis_no);
create index if not exists payment_proofs_rco_idx on payment_proofs (rco_no);
create index if not exists payment_proofs_status_idx on payment_proofs (status);

-- Each Drive sync run (manual button, daily cron, or command line).
create table if not exists sync_runs (
  id           bigint generated always as identity primary key,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  trigger      text not null,
  triggered_by text,
  ok           boolean,
  summary      jsonb not null default '{}'::jsonb,
  error        text
);

-- Cash In / Customers rows created by the sync carry a stable key so re-syncs update, not duplicate.
alter table records add column if not exists sync_key text;
create unique index if not exists records_sync_key_uidx on records (sync_key);

-- Link a team member to their advisor name in the dealer reports (Advisors see only their own data).
alter table app_users add column if not exists advisor_name text;

-- Roles v3: + admin (finance checks).
alter table app_users drop constraint if exists app_users_role_check;
alter table app_users add constraint app_users_role_check check (role in ('owner','manager','executive','advisor','admin'));

alter table dealer_sales       enable row level security;
alter table dealer_orders      enable row level security;
alter table dealer_stock       enable row level security;
alter table dealer_allocations enable row level security;
alter table payment_proofs     enable row level security;
alter table sync_runs          enable row level security;
grant all on dealer_sales, dealer_orders, dealer_stock, dealer_allocations, payment_proofs, sync_runs to service_role;
grant all on all sequences in schema public to service_role;
notify pgrst, 'reload schema';
