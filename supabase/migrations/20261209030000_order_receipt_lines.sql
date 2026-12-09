-- Preserve the verified line prices that were charged at checkout so another
-- device can restore an accurate receipt after local storage is lost.
alter table public.orders add column if not exists receipt_lines jsonb
  check (receipt_lines is null or jsonb_typeof(receipt_lines) = 'array');
