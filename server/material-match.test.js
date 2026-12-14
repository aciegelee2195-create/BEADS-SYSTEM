import test from "node:test"
import assert from "node:assert/strict"
import { findLinkedMaterial } from "./material-match.js"

test("uses only the explicitly linked material and never falls back to unrelated stock", () => {
  const materials = [{ sku: "WOOD-1" }, { sku: "GLASS-1" }]
  assert.equal(findLinkedMaterial(materials, "GLASS-1"), materials[1])
  assert.equal(findLinkedMaterial(materials, "MISSING"), null)
  assert.equal(findLinkedMaterial(materials, ""), null)
  assert.equal(findLinkedMaterial([{ sku: "A" }, { sku: "A" }], "A"), null)
})
