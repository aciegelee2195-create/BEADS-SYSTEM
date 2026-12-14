export const SHIPPING_BY_AREA = Object.freeze({ Luzon: 55, Visayas: 85, Mindanao: 100 })

// Divide the recorded VAT in cents so displayed line totals sum to the order total.
export function allocateItemTotals(lines, vat) {
  const cents = lines.map((amount) => Math.max(0, Math.round(Number(amount) * 100)))
  const base = cents.reduce((sum, amount) => sum + amount, 0)
  const tax = Math.round(Number(vat) * 100)
  if (!base) return cents.map((amount) => amount / 100)
  const shares = cents.map((amount, index) => {
    const exact = tax * amount / base
    return { index, cents: Math.floor(exact), fraction: exact - Math.floor(exact) }
  })
  let remainder = tax - shares.reduce((sum, share) => sum + share.cents, 0)
  for (const share of [...shares].sort((a, b) => b.fraction - a.fraction || a.index - b.index)) {
    if (remainder-- <= 0) break
    share.cents++
  }
  return shares.map((share) => (cents[share.index] + share.cents) / 100)
}

export function calculateOrderPricing(subtotal, area) {
  const base = Math.round(Number(subtotal) * 100) / 100
  if (!Number.isFinite(base) || base < 0) throw new Error("Invalid order subtotal.")
  if (!Object.hasOwn(SHIPPING_BY_AREA, area)) throw new Error("Choose Luzon, Visayas, or Mindanao for your delivery address.")
  const vat = Math.round(base * 0.12 * 100) / 100
  const items = Math.round((base + vat) * 100) / 100
  const discount = items >= 1000 ? Math.round(items * 0.05 * 100) / 100 : 0
  const shipping = SHIPPING_BY_AREA[area]
  return { vat, items, discount, shipping, total: Math.round((items - discount + shipping) * 100) / 100 }
}
