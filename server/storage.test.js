import test from "node:test"
import assert from "node:assert/strict"
import { isValidImageBuffer } from "./storage.js"

test("rejects storage error JSON even when it is labelled as an image", () => {
  const storageError = Buffer.from('{"statusCode":"404","error":"Bucket not found"}')
  for (const type of ["image/png", "image/jpeg", "image/gif", "image/webp"]) {
    assert.equal(isValidImageBuffer(storageError, type), false)
  }
})

test("recognizes supported image signatures and rejects mismatched types", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aQAAAABJRU5ErkJggg==", "base64")
  assert.equal(isValidImageBuffer(png, "image/png"), true)
  assert.equal(isValidImageBuffer(png, "image/jpeg"), false)
  assert.equal(isValidImageBuffer(Buffer.from("GIF89a000000"), "image/gif"), true)
  assert.equal(isValidImageBuffer(Buffer.from("RIFF0000WEBP"), "image/webp"), true)
})
