export const BAG_STORAGE_KEY = "minilikha_bag_v1"

export function readSavedBag(storage) {
  try {
    const saved = JSON.parse(storage.getItem(BAG_STORAGE_KEY) || "[]")
    return Array.isArray(saved) ? saved.filter((line) => line && typeof line.key === "string" && Number.isInteger(line.productId) && Number.isInteger(line.quantity) && line.quantity > 0 && typeof line.materialChoice === "string") : []
  } catch { return [] }
}

export function saveBag(storage, lines) {
  storage.setItem(BAG_STORAGE_KEY, JSON.stringify(lines))
}
