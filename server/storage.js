import path from "node:path"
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
        if (createErr && !String(createErr.message).toLowerCase().includes("already exists")) {
          bucketReadyPromise = null
          throw createErr
        }
      } else if (!existing.public) {
        await supabase.storage.updateBucket(PRODUCT_BUCKET, {
          public: true,
          fileSizeLimit: 8 * 1024 * 1024,
        })
      }
    })()
  }
  return bucketReadyPromise
}

export function getProductBucketPublicUrl(objectPath) {
  const { data } = supabase.storage.from(PRODUCT_BUCKET).getPublicUrl(objectPath)
  return data.publicUrl
}

export function getContentTypeFromFilename(filename) {
  const ext = path.extname(filename).toLowerCase()
  return MIME_BY_EXT[ext] || "image/jpeg"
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

  const objectPath = `catalog/${Date.now()}-${baseSlug}.${ext}`
  return uploadBufferToProductBucket(buffer, objectPath, mimeType)
}
