import test from "node:test"
import assert from "node:assert/strict"
import { getDeliveryProgress, withDeliveryProgress, orderStatusForDelivery } from "./delivery.js"

test("delivered and collected orders become Completed and cannot regress", () => {
  for (const current of ["Pending", "Processing", "Shipped"]) {
    assert.equal(orderStatusForDelivery(current, "Delivered"), "Completed")
    assert.equal(orderStatusForDelivery(current, "Collected"), "Completed")
  }
  assert.equal(orderStatusForDelivery("Completed", "Order Placed"), "Completed")
  assert.equal(orderStatusForDelivery("Cancelled", "Delivered"), "Cancelled")
})

test("closed orders override stale delivery stages", () => {
  assert.equal(getDeliveryProgress({ order_status: "Cancelled" }, { delivery_progress: "In Transit" }), "Cancelled")
  assert.equal(getDeliveryProgress({ order_status: "Completed", shipping_method: "Store pickup" }, {}), "Collected")
  assert.equal(getDeliveryProgress({ order_status: "Completed" }, { delivery_progress: "Preparing Parcel" }), "Delivered")
})

test("existing orders have sensible defaults and retain saved progress", () => {
  assert.equal(getDeliveryProgress({ order_status: "Pending" }), "Order Placed")
  assert.equal(getDeliveryProgress({ order_status: "Processing" }), "Preparing Parcel")
  assert.equal(getDeliveryProgress({ order_status: "Shipped" }), "In Transit")
  assert.equal(getDeliveryProgress({ order_status: "Shipped" }, { delivery_progress: "Out for Delivery" }), "Out for Delivery")
})

test("updates preserve order metadata and append timestamps without duplicate events", () => {
  const meta = { vat_amount: 12, item_specs: [{ product_id: 1 }] }
  const first = withDeliveryProgress(meta, "Order Placed", "2026-12-14T00:00:00Z")
  const next = withDeliveryProgress(first, "Preparing Parcel", "2026-12-14T01:00:00Z")
  assert.equal(next.vat_amount, 12)
  assert.deepEqual(next.item_specs, meta.item_specs)
  assert.equal(next.delivery_history.length, 2)
  assert.equal(next.delivery_updated_at, "2026-12-14T01:00:00Z")
  assert.equal(withDeliveryProgress(next, "Preparing Parcel"), next)
  assert.throws(() => withDeliveryProgress(next, "invalid"), /Invalid/)
})
