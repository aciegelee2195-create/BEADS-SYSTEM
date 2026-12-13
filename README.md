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
