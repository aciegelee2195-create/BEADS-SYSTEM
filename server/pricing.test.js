import test from "node:test"
import assert from "node:assert/strict"
import { calculateOrderPricing, allocateItemTotals } from "../src/pricing.js"

test("charges the correct shipping fee for each island group", () => {
  for (const [area, fee] of [["Luzon", 55], ["Visayas", 85], ["Mindanao", 100]]) {
    assert.equal(calculateOrderPricing(100, area).shipping, fee)
  }
})

test("applies five percent at the displayed 1000-peso threshold", () => {
  assert.equal(calculateOrderPricing(999.99, "Luzon").discount, 0)
  assert.deepEqual(calculateOrderPricing(1000, "Visayas"), { vat: 0, items: 1000, discount: 50, shipping: 85, total: 1035 })
  assert.equal(calculateOrderPricing(1000, "Mindanao").discount, 50)
})

test("rejects missing or unknown delivery areas", () => {
  for (const area of ["", "Unknown", "toString"]) assert.throws(() => calculateOrderPricing(100, area))
})

test("rounded item prices add up to the exact displayed items total", () => {
  const amounts = [0.05, 0.05, 0.05]
  const pricing = calculateOrderPricing(0.15, "Luzon")
  const lines = allocateItemTotals(amounts, pricing.vat)
  assert.equal(Math.round(lines.reduce((sum, line) => sum + line, 0) * 100), Math.round(pricing.items * 100))
})
