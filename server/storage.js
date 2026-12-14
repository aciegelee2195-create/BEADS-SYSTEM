import path from "node:path"
import crypto from "node:crypto"
import { supabase } from "./supabase.js"

export const PRODUCT_BUCKET = "product-images"

const MIME_BY_EXT = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
}

const EXT_BY_MIME = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
}

let bucketReadyPromise = null

export async function ensureProductBucket() {
  if (!supabase) throw new Error("Supabase client is not configured.")
  if (!bucketReadyPromise) {
    bucketReadyPromise = (async () => {
      const { data: existing, error: getErr } =
        await supabase.storage.getBucket(PRODUCT_BUCKET)

      if (getErr || !existing) {
        const { error: createErr } = await supabase.storage.createBucket(
          PRODUCT_BUCKET,
          {
            public: true,
            fileSizeLimit: 8 * 1024 * 1024,
          },
        )
        if (
          createErr &&
          !String(createErr.message).toLowerCase().includes("already exists")
        ) {
          bucketReadyPromise = null
          throw createErr
        }
      } else if (!existing.public) {
        const { error } = await supabase.storage.updateBucket(PRODUCT_BUCKET, {
          public: true,
          fileSizeLimit: 8 * 1024 * 1024,
        })
        if (error) throw error
      }
    })()
  }
  try { return await bucketReadyPromise } catch (error) { bucketReadyPromise = null; throw error }
}

export function getProductBucketPublicUrl(objectPath) {
  const clean = String(objectPath || "bead-mix.jpg").replace(/^\/+/, "")
  const { data } = supabase.storage.from(PRODUCT_BUCKET).getPublicUrl(clean)
  return data.publicUrl
}

export function resolveBucketImageUrl(rawImage) {
  const val = String(rawImage || "").trim()
  if (!val) {
    return getProductBucketPublicUrl("bead-mix.jpg")
  }
  if (val.startsWith("data:image/")) {
    return val
  }
  if (/^https?:\/\//i.test(val)) {
    return val
  }
  if (val.startsWith("/assets/products/")) {
    return getProductBucketPublicUrl(path.posix.basename(val))
  }
  if (!val.startsWith("/assets/")) {
    const clean = val.replace(/^\/+/, "").replace(/^product-images\//, "")
    return getProductBucketPublicUrl(clean)
  }
  return val
}

export async function listProductBucketImages() {
  await ensureProductBucket()
  const results = []

  const [{ data: rootFiles }, { data: catalogFiles }] = await Promise.all([
    supabase.storage.from(PRODUCT_BUCKET).list("", {
      limit: 100,
      sortBy: { column: "name", order: "asc" },
    }),
    supabase.storage.from(PRODUCT_BUCKET).list("catalog", {
      limit: 100,
      sortBy: { column: "created_at", order: "desc" },
    }),
  ])

  for (const item of catalogFiles || []) {
    if (item.id && /\.(jpe?g|png|webp|gif|svg)$/i.test(item.name)) {
      const objectPath = `catalog/${item.name}`
      results.push({
        name: item.name,
        path: objectPath,
        url: getProductBucketPublicUrl(objectPath),
      })
    }
  }

  for (const item of rootFiles || []) {
    if (item.id && /\.(jpe?g|png|webp|gif|svg)$/i.test(item.name)) {
      results.push({
        name: item.name,
        path: item.name,
        url: getProductBucketPublicUrl(item.name),
      })
    }
  }

  return results
}

export function getContentTypeFromFilename(filename) {
  const ext = path.extname(filename).toLowerCase()
  return MIME_BY_EXT[ext] || "image/jpeg"
}

export function isValidImageBuffer(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false
  if (mimeType === "image/png") return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  if (mimeType === "image/jpeg" || mimeType === "image/jpg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  if (mimeType === "image/gif") return ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString("ascii"))
  if (mimeType === "image/webp") return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP"
  return false
}

export async function verifyStoredProductImage(url) {
  const base = getProductBucketPublicUrl("")
  const bucketPrefix = base.slice(0, base.lastIndexOf("/") + 1)
  if (!String(url).startsWith(bucketPrefix)) throw new Error("Choose a picture from the gallery or upload a new image.")
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
  const type = (response.headers.get("content-type") || "").split(";")[0].toLowerCase()
  if (!response.ok || !isValidImageBuffer(Buffer.from(await response.arrayBuffer()), type)) {
    throw new Error("The selected picture is unavailable or invalid. Please upload it again.")
  }
}

export async function uploadBufferToProductBucket(
  buffer,
  objectPath,
  contentType = "image/jpeg",
) {
  await ensureProductBucket()
  const { error } = await supabase.storage
    .from(PRODUCT_BUCKET)
    .upload(objectPath, buffer, {
      contentType,
      upsert: true,
    })
  if (error) throw error
  return getProductBucketPublicUrl(objectPath)
}

export async function uploadDataUrlToProductBucket(
  dataUrl,
  originalFileName = "product",
  folder = "catalog",
) {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(
    String(dataUrl || "").trim(),
  )
  if (!match) {
    throw new Error("Invalid image data. Please select a valid image file.")
  }
  const mimeType = match[1].toLowerCase()
  const base64Data = match[2]
  const buffer = Buffer.from(base64Data, "base64")

  const ext =
    EXT_BY_MIME[mimeType] ||
    path.extname(originalFileName).replace(".", "").toLowerCase() ||
    "jpg"
  const baseSlug =
    path
      .basename(originalFileName, path.extname(originalFileName))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "product"

  if (!isValidImageBuffer(buffer, mimeType) || buffer.length > 8 * 1024 * 1024) {
    throw new Error("Please select a valid JPG, PNG, WebP, or GIF image smaller than 8 MB.")
  }
  const objectPath = `${folder}/${crypto.randomUUID()}-${baseSlug}.${ext}`
  const url = await uploadBufferToProductBucket(buffer, objectPath, mimeType)
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/") || !isValidImageBuffer(Buffer.from(await response.arrayBuffer()), mimeType)) {
    throw new Error("The uploaded image could not be accessed. Please try again.")
  }
  return url
}
