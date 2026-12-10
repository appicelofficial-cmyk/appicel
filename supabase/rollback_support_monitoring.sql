-- Stop the new history hooks only; preserve all evidence for later review.
-- Stop the external monitor and revert the app separately if rolling back.
begin;
drop trigger if exists support_capture_order on public.pending_cell_orders;
drop trigger if exists support_capture_cell_change on public.cells;
commit;
