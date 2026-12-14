# BEADS-SYSTEM

Delivery Progress is updated in Admin → Sales Management and appears in the
customer's order history and receipt. Customer order details refresh every 15
seconds while the page is visible. These are studio updates, not live courier GPS.

Progress is stored in Supabase `public.orders.admin_notes`, inside the existing
`[[META:...]]` JSON under `delivery_progress`, `delivery_updated_at`, and
`delivery_history`. No schema migration is required. To initialize older orders,
run `node scripts/backfill-delivery-progress.js`; it preserves existing metadata
and notes and verifies the saved values. Run delivery tests with
`node --test server/delivery.test.js`.

Order transactions sync automatically after checkout, cancellation, completion,
and delivery changes. On startup and every 30 seconds while the API is running,
the server also reconciles Supabase `orders` and `order_items` into `transactions`
by invoice number. It repairs missing/outdated mirrors, verifies writes, retries
failed mirrors on subsequent sweeps, and preserves historical transactions.
Run `node scripts/reconcile-transactions.js` for a manual repair/verification.
Products, materials, and suppliers save directly to their Supabase tables;
successful changes notify open views, with periodic refresh as a fallback.
Deleting a product with historical orders archives it as Draft to preserve receipts.
Run sync tests with `node --test server/transaction-sync.test.js`.

Customer address choices use a bundled snapshot of the [Philippine Standard Geographic Code API](https://psgc.gitlab.io/api/) downloaded December 2026. Update the snapshot when geographic classifications change. Metro Manila and independent cities are presented as province-level choices for delivery addresses.
