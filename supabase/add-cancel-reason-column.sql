-- Ensure `orders.cancel_reason` exists in Supabase and allow 'Cancelled' in `transactions.status`
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT DEFAULT '';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'transactions_status_check'
  ) THEN
    ALTER TABLE public.transactions DROP CONSTRAINT transactions_status_check;
  END IF;
  ALTER TABLE public.transactions
    ADD CONSTRAINT transactions_status_check
    CHECK (status IN ('Pending', 'Processing', 'Shipped', 'Completed', 'Cancelled', 'Failed', 'Refunded'));
END $$;

-- Align mirrored transactions with orders that were actually cancelled.
-- Keep unrelated failed payments unchanged.
UPDATE public.transactions AS tx
SET status = 'Cancelled', updated_at = NOW()
FROM public.orders AS orders
WHERE tx.invoice_no = orders.order_number
  AND LOWER(TRIM(orders.order_status)) = 'cancelled'
  AND LOWER(TRIM(tx.status)) IN ('failed', 'restored', 'pending');
