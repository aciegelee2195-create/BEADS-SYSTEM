import test from "node:test"
import assert from "node:assert/strict"
import { isCompletedSale } from "../src/sales.js"

test("sales include completed orders only", () => {
  const orders = [
    { order_status: "Completed", total: 120 },
    { order_status: "Pending", total: 80 },
    { order_status: "Processing", total: 50 },
    { order_status: "Shipped", total: 40 },
    { order_status: "Cancelled", total: 90 },
  ]
  assert.equal(orders.filter(isCompletedSale).reduce((sum, order) => sum + order.total, 0), 120)
})
