export const SHIPPING_BY_AREA = Object.freeze({ Luzon: 55, Visayas: 85, Mindanao: 100 })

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
