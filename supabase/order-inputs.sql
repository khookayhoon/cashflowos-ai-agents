-- ============================================================
-- KKH OS — Orders tab: what the SA fills in per booking (RCO).
-- Kept apart from dealer_orders so a Drive sync never wipes it. Safe to re-run.
-- ============================================================
create table if not exists order_inputs (
  rco_no        text primary key,
  payment_type  text check (payment_type in ('cash', 'loan', 'po')),  -- Cash / Loan / PO
  tgt_reg_date  date,                                                 -- when the SA plans to register
  updated_by    text,
  updated_at    timestamptz not null default now()
);
alter table order_inputs enable row level security;
grant all on order_inputs to service_role;
notify pgrst, 'reload schema';

-- Status the Owner / Manager tags per booking: Pending / Tagged / Registered.
alter table order_inputs add column if not exists order_status text check (order_status in ('pending', 'tagged', 'registered'));
notify pgrst, 'reload schema';
