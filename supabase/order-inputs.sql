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

-- Letter of Undertaking (LoU) for loan bookings: the finance company + the PDF/JPG the SA attaches.
-- Several per booking are allowed (a newer LoU replaces the old one on screen).
create table if not exists order_lou (
  id               bigint generated always as identity primary key,
  rco_no           text not null,
  finance          text not null,          -- bank / finance company code, e.g. PBB, UTC
  file_path        text not null,          -- in the private 'vault' bucket
  file_mime        text,
  file_name        text,
  uploaded_by      bigint,
  uploaded_by_name text,
  created_at       timestamptz not null default now()
);
create index if not exists order_lou_rco_idx on order_lou (rco_no);
alter table order_lou enable row level security;
grant all on order_lou to service_role;
grant usage, select on all sequences in schema public to service_role;
notify pgrst, 'reload schema';
