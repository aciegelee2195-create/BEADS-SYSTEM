import test from "node:test"
import assert from "node:assert/strict"
import { calculateOrderPricing, allocateItemTotals } from "../src/pricing.js"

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

test("rounded item prices add up to the exact displayed items total", () => {
  const amounts = [0.05, 0.05, 0.05]
  const pricing = calculateOrderPricing(0.15, "Luzon")
  const lines = allocateItemTotals(amounts, pricing.vat)
  assert.equal(Math.round(lines.reduce((sum, line) => sum + line, 0) * 100), Math.round(pricing.items * 100))
})
