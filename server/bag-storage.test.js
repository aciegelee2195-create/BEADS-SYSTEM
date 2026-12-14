import test from "node:test"
import assert from "node:assert/strict"
import { BAG_STORAGE_KEY, readSavedBag, saveBag } from "../src/bag-storage.js"

function memoryStorage() {
  const values = new Map()
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test("a refreshed page restores customized bag items and their product snapshots", () => {
  const storage = memoryStorage()
  const bag = [{ key: "a", productId: 2, quantity: 3, materialChoice: "Glass", sizeChoice: "large", colorNote: "pink", snapshot: { id: 2, name: "Bracelet", price: 50 } }]
  saveBag(storage, bag)
  assert.deepEqual(readSavedBag(storage), bag)
  assert.deepEqual(readSavedBag(storage), bag)
})

test("invalid and broken saved data does not prevent the store from loading", () => {
  const storage = memoryStorage()
  storage.setItem(BAG_STORAGE_KEY, "not json")
  assert.deepEqual(readSavedBag(storage), [])
  storage.setItem(BAG_STORAGE_KEY, JSON.stringify([{ key: "a", productId: 1, quantity: 0, materialChoice: "Glass" }, { key: "b", productId: 2, quantity: 1, materialChoice: "Wood" }]))
  assert.equal(readSavedBag(storage).length, 1)
})

test("storage failures surface to the caller instead of pretending the bag is saved", () => {
  assert.throws(() => saveBag({ setItem() { throw new Error("quota") } }, []), /quota/)
})
