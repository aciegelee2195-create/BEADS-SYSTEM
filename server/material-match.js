// Only an explicit SKU is a reliable link between a product and its material.
// Do not guess a material from its name or use an arbitrary first record.
export function findLinkedMaterial(materials, sku) {
  const key = String(sku || "").trim()
  if (!key) return null
  const matches = materials.filter((material) => String(material.sku || "").trim() === key)
  return matches.length === 1 ? matches[0] : null
}
