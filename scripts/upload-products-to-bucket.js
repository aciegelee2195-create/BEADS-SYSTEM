import "dotenv/config"
import fs from "node:fs/promises"
import path from "node:path"
import { supabase, isSupabaseConfigured } from "../server/supabase.js"
import {
  PRODUCT_BUCKET,
  ensureProductBucket,
  getContentTypeFromFilename,
  uploadBufferToProductBucket,
} from "../server/storage.js"

if (!isSupabaseConfigured || !supabase) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.")
  process.exit(1)
}

async function run() {
  await ensureProductBucket()
  console.log(`Bucket '${PRODUCT_BUCKET}' is ready and public.`)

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
    console.log(`Uploaded ${fileName} -> ${publicUrl}`)
  }

  // Update existing products in Supabase database to point to the bucket URLs
  const { data: products, error: fetchErr } = await supabase
    .from("products")
    .select("id, name, image")
  if (fetchErr) throw fetchErr

  let updatedProducts = 0
  for (const prod of products || []) {
    const img = String(prod.image || "")
    if (img.startsWith("/assets/products/")) {
      const fileName = path.basename(img)
      const bucketUrl = urlByFilename.get(fileName)
      if (bucketUrl) {
        const { error: upErr } = await supabase
          .from("products")
          .update({ image: bucketUrl })
          .eq("id", prod.id)
        if (upErr) throw upErr
        updatedProducts++
      }
    }
  }

  // Also update existing order_items snapshots that referenced /assets/products/...
  const { data: orderItems } = await supabase
    .from("order_items")
    .select("id, product_image")
  let updatedOrderItems = 0
  for (const item of orderItems || []) {
    const img = String(item.product_image || "")
    if (img.startsWith("/assets/products/")) {
      const fileName = path.basename(img)
      const bucketUrl = urlByFilename.get(fileName)
      if (bucketUrl) {
        await supabase
          .from("order_items")
          .update({ product_image: bucketUrl })
          .eq("id", item.id)
        updatedOrderItems++
      }
    }
  }

  console.log(
    `Done! Uploaded ${urlByFilename.size} files to '${PRODUCT_BUCKET}', updated ${updatedProducts} product rows and ${updatedOrderItems} order item snapshots.`,
  )
}

run().catch((err) => {
  console.error("Failed to upload product images to Supabase bucket:", err)
  process.exit(1)
})
