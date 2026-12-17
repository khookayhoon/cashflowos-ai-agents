-- ============================================================
-- KKH OS — Orders tab Status: add Awaiting, Parked, Parking (owner, 17 Dec 2026). Safe to re-run.
-- Run once in Supabase › SQL Editor.
-- ============================================================
alter table order_inputs drop constraint if exists order_inputs_order_status_check;
alter table order_inputs add constraint order_inputs_order_status_check
  check (order_status in ('awaiting', 'parked', 'parking', 'pending', 'registered', 'tagged'));
notify pgrst, 'reload schema';
