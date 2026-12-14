import test from "node:test"
import assert from "node:assert/strict"
import { createTransactionSync, transactionFromOrder, transactionMatches } from "./transaction-sync.js"

const order = {
  id: 1, order_number: "TEST-1", customer_name: "Test Customer", order_status: "Pending",
  subtotal: 100, shipping_fee: 10, total: 122, payment_method: "GCash", placed_at: "2026-12-14T00:00:00Z",
  admin_notes: '[[META:{"vat_amount":12,"vat_rate":12,"org_name":"Bead Charms"}]]',
}
const items = [{ id: 1, order_id: 1, quantity: 2, product_name: "Test Beads" }]

function fakeDatabase() {
  const tables = { orders: [{ ...order }], order_items: structuredClone(items), transactions: [] }
  let writes = 0
  let failNext = false
  const db = {
    tables,
    get writes() { return writes },
    failOnce() { failNext = true },
    from(table) {
      let predicates = [], payload, updating = false, single = false, start = 0, end = Infinity
      const query = {
        select() { return query },
        eq(key, value) { predicates.push(row => row[key] === value); return query },
        is(key, value) { return query.eq(key, value) },
        in(key, values) { predicates.push(row => values.includes(row[key])); return query },
        order() { return query },
        range(a, b) { start = a; end = b; return query },
        maybeSingle() { single = true; return query },
        single() { single = true; return query },
        upsert(value) { payload = value; return query },
        update(value) { payload = value; updating = true; return query },
        then(resolve, reject) {
          return Promise.resolve().then(() => {
            if (payload) {
              if (failNext) { failNext = false; return { data: null, error: new Error("Database temporarily unavailable") } }
              writes++
              if (updating) {
                const row = tables[table].find(row => predicates.every(predicate => predicate(row)))
                if (row) Object.assign(row, payload)
                return { data: row ? structuredClone(row) : null, error: null }
              }
              const existing = tables[table].find(row => row.invoice_no === payload.invoice_no)
              if (existing) Object.assign(existing, payload)
              else tables[table].push({ id: "test-transaction", ...payload })
              return { data: structuredClone(tables[table].find(row => row.invoice_no === payload.invoice_no)), error: null }
            }
            const rows = tables[table].filter(row => predicates.every(predicate => predicate(row))).slice(start, end + 1)
            return { data: structuredClone(single ? rows[0] || null : rows), error: null }
          }).then(resolve, reject)
        },
      }
      return query
    },
  }
  return db
}

test("all order stages project correctly, including cancellation reasons and completion", () => {
  for (const status of ["Pending", "Processing", "Shipped", "Completed", "Cancelled"]) {
    const tx = transactionFromOrder({ ...order, order_status: status }, items)
    assert.equal(tx.status, status)
    assert.equal(tx.amount, 122)
    assert.equal(tx.tax_amount, 12)
    assert.equal(tx.items_count, 2)
  }
  const tx = transactionFromOrder({ ...order, admin_notes: '[[META:{"cancelled":true,"cancel_reason":"Changed mind"}]]' }, items)
  assert.equal(tx.status, "Cancelled")
  assert.match(tx.product_summary, /^\[CANCELLED: Changed mind\]/)
})

test("reconciliation creates missing transactions, fixes status changes, and is idempotent", async () => {
  const db = fakeDatabase()
  const sync = createTransactionSync(db)
  assert.equal((await sync.reconcile()).updated, 1)
  assert.equal((await sync.reconcile()).unchanged, 1)
  assert.equal(db.writes, 1)
  db.tables.orders[0].order_status = "Completed"
  await sync.reconcile()
  assert.equal(db.tables.transactions[0].status, "Completed")
  db.tables.orders[0].order_status = "Cancelled"
  await sync.reconcile()
  assert.equal(db.tables.transactions[0].status, "Cancelled")
  assert.equal(db.tables.transactions.length, 1)
})

test("failed writes are reported and repaired by the next sweep", async () => {
  const db = fakeDatabase(), errors = []
  const sync = createTransactionSync(db, error => errors.push(error))
  db.failOnce()
  assert.equal((await sync.reconcile()).failed, 1)
  assert.equal(errors.length, 1)
  assert.equal(db.tables.transactions.length, 0)
  assert.equal((await sync.reconcile()).updated, 1)
})

test("concurrent sync requests do not create duplicate invoice records", async () => {
  const db = fakeDatabase(), sync = createTransactionSync(db)
  await Promise.all([sync.syncOrder("TEST-1"), sync.syncOrder("TEST-1")])
  assert.equal(db.tables.transactions.length, 1)
  assert.equal(db.writes, 1)
})

test("historical transactions survive source deletion and incomplete checkouts are deferred", async () => {
  const db = fakeDatabase(), sync = createTransactionSync(db)
  await sync.reconcile()
  db.tables.orders = []
  assert.equal((await sync.syncOrder("TEST-1")).skipped, true)
  assert.equal(db.tables.transactions.length, 1)
  db.tables.orders = [{ ...order }]
  db.tables.order_items = []
  assert.equal((await sync.reconcile()).skipped, 1)
})

test("database numeric strings compare without unnecessary writes", () => {
  const projection = transactionFromOrder(order, items)
  assert.equal(transactionMatches({ ...projection, amount: "122.00" }, projection), true)
})

test("delivery completion is saved to both the source order and transaction", async () => {
  const db = fakeDatabase(), sync = createTransactionSync(db)
  db.tables.orders[0].order_status = "pending"
  db.tables.orders[0].admin_notes = '[[META:{"delivery_progress":"Delivered"}]]'
  await sync.reconcile()
  assert.equal(db.tables.orders[0].order_status, "Completed")
  assert.equal(db.tables.transactions[0].status, "Completed")
  assert.equal((await sync.reconcile()).unchanged, 1)
})

test("a correct transaction cannot hide an incorrect source order status", async () => {
  const db = fakeDatabase(), sync = createTransactionSync(db)
  db.tables.orders[0].admin_notes = '[[META:{"delivery_progress":"Collected"}]]'
  db.tables.transactions.push(transactionFromOrder(db.tables.orders[0], items))
  await sync.reconcile()
  assert.equal(db.tables.orders[0].order_status, "Completed")
  assert.equal(db.tables.transactions[0].status, "Completed")
})

test("an admin correction to a completed order remains saved on subsequent refreshes", async () => {
  const db = fakeDatabase(), sync = createTransactionSync(db)
  db.tables.orders[0].order_status = "Completed"
  db.tables.orders[0].admin_notes = '[[META:{"delivery_progress":"Delivered"}]]'
  await sync.reconcile()
  db.tables.orders[0].order_status = "Processing"
  db.tables.orders[0].admin_notes = '[[META:{"delivery_progress":"Preparing Parcel"}]]'
  await sync.reconcile()
  assert.equal(db.tables.orders[0].order_status, "Processing")
  assert.equal(db.tables.transactions[0].status, "Processing")
  assert.equal((await sync.reconcile()).unchanged, 1)
  assert.equal(db.tables.orders[0].order_status, "Processing")
})


test("new tax-free orders stay tax-free in the transaction database", () => {
  const tx = transactionFromOrder({ ...order, total: 105, admin_notes: '[[META:{"vat_amount":0,"vat_rate":0,"discount_amount":5}]]' }, items)
  assert.equal(tx.tax_rate, 0)
  assert.equal(tx.tax_amount, 0)
  assert.equal(tx.amount, 105)
})
