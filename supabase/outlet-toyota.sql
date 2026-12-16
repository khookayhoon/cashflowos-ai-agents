-- Targets & Commitments › Outlet: Toyota's own monthly targets next to Hiewa's (sales / orders).
alter table outlet_targets add column if not exists toyota_sales numeric;
alter table outlet_targets add column if not exists toyota_orders numeric;
notify pgrst, 'reload schema';
