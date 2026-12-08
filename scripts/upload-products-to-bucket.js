import "dotenv/config"
import fs from "node:fs/promises"
import path from "node:path"
import { supabase, isSupabaseConfigured } from "../server/supabase.js"
import {
  PRODUCT_BUCKET,
  ensureProductBucket,
  getContentTypeFromFilename,
  resolveBucketImageUrl,
  uploadBufferToProductBucket,
} from "../server/storage.js"

if (!isSupabaseConfigured || !supabase) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.")
  process.exit(1)
}

async function run() {
  await ensureProductBucket()
  console.log(`Bucket '${PRODUCT_BUCKET}' is ready and public.`)

  // Clean up any 1x1 E2E test file in catalog/
  await supabase.storage
    .from(PRODUCT_BUCKET)
    .remove(["catalog/1796742429076-test-pearl-ring.png"])
    .catch(() => {})

  // Also check if 'minilikha-media' bucket exists so we keep both buckets populated
  const { data: mediaBucket } = await supabase.storage.getBucket("minilikha-media")

  const productsDir = path.resolve("public/assets/products")
  const entries = await fs.readdir(productsDir, { withFileTypes: true })
  const imageFiles = entries
    .filter((e) => e.isFile() && /\.(jpe?g|png|webp|gif|svg)$/i.test(e.name))
    .map((e) => e.name)

  const urlByFilename = new Map()

  for (const fileName of imageFiles) {
    const fullPath = path.join(productsDir, fileName)
    const buffer = await fs.readFile(fullPath)
    const contentType = getContentTypeFromFilename(fileName)
    const publicUrl = await uploadBufferToProductBucket(
      buffer,
      fileName,
      contentType,
    )
    urlByFilename.set(fileName, publicUrl)

    if (mediaBucket) {
      await supabase.storage
        .from("minilikha-media")
        .upload(fileName, buffer, { contentType, upsert: true })
      await supabase.storage
        .from("minilikha-media")
        .upload(`products/${fileName}`, buffer, { contentType, upsert: true })
    }
    console.log(`Synced ${fileName} -> ${publicUrl}`)
  }

  // Heal any product row with empty, relative, or non-bucket image URL
  const { data: products, error: fetchErr } = await supabase
    .from("products")
    .select("id, name, image")
  if (fetchErr) throw fetchErr

  let updatedProducts = 0
  for (const prod of products || []) {
    const resolved = resolveBucketImageUrl(prod.image)
    if (resolved !== prod.image) {
      const { error: upErr } = await supabase
        .from("products")
        .update({ image: resolved })
        .eq("id", prod.id)
      if (upErr) throw upErr
      updatedProducts++
    }
  }

  const { data: orderItems } = await supabase
    .from("order_items")
    .select("id, product_image")
  let updatedOrderItems = 0
  for (const item of orderItems || []) {
    const resolved = resolveBucketImageUrl(item.product_image)
    if (resolved !== item.product_image) {
      await supabase
        .from("order_items")
        .update({ product_image: resolved })
        .eq("id", item.id)
      updatedOrderItems++
    }
  }

  console.log(
    `Done! Synced ${urlByFilename.size} files to Supabase Storage, healed ${updatedProducts} product rows and ${updatedOrderItems} order items.`,
  )
}

run().catch((err) => {
  console.error("Failed to sync product images to Supabase bucket:", err)
  process.exit(1)
})
