import test from "node:test"
import assert from "node:assert/strict"
import { calculateOrderPricing } from "../src/pricing.js"

test("charges the correct shipping fee for each island group", () => {
  for (const [area, fee] of [["Luzon", 55], ["Visayas", 85], ["Mindanao", 100]]) {
    assert.equal(calculateOrderPricing(100, area).shipping, fee)
  }
})

test("applies five percent at the displayed 1000-peso threshold", () => {
  assert.equal(calculateOrderPricing(892.85, "Luzon").discount, 0)
  assert.deepEqual(calculateOrderPricing(1000, "Visayas"), { vat: 120, items: 1120, discount: 56, shipping: 85, total: 1149 })
  assert.equal(calculateOrderPricing(892.86, "Mindanao").discount, 50)
})

test("rejects missing or unknown delivery areas", () => {
  for (const area of ["", "Unknown", "toString"]) assert.throws(() => calculateOrderPricing(100, area))
})
