export type ShippingArea = "Luzon" | "Visayas" | "Mindanao"
export const SHIPPING_BY_AREA: Readonly<Record<ShippingArea, number>>
export function calculateOrderPricing(subtotal: number, area: ShippingArea): { vat: number; items: number; discount: number; shipping: number; total: number }
export function allocateItemTotals(lines: number[], vat: number): number[]
