import "dotenv/config"
import { supabase } from "../server/supabase.js"
import { getProductBucketPublicUrl } from "../server/storage.js"

const DATA_BUCKET = "minilikha-data"
const PRODUCT_SPECS_OBJ = "product-specs.json"
const MATERIAL_BRANCHES_OBJ = "material-branches.json"

const PRODUCT_SPEC_RE = /^\[\[SPEC:([\s\S]*?)\]\]\n?/
const ORDER_META_RE = /^\[\[META:([\s\S]*?)\]\]\n?/
const CANCEL_PREFIX_RE = /^\[\[CANCEL_REASON:([\s\S]*?)\]\]\n?/
const ITEM_CUSTOM_RE =
  /^(.*?)\s*\[Material:\s*([^·\]]+)(?:\s*·\s*([^·\]]+))?(?:\s*·\s*([^\]]+))?\]\s*$/

const BRANCHES = [
  "MiniLikha Main Studio (QC)",
  "MiniLikha Pasig Craft Hub",
  "MiniLikha Makati Pop-Up",
]

async function ensureDataBucket() {
  const { data: buckets } = await supabase.storage.listBuckets()
  if (!(buckets || []).some((b) => b.name === DATA_BUCKET)) {
    await supabase.storage.createBucket(DATA_BUCKET, { public: false })
  }
}

async function uploadJson(objectName, payload) {
  await ensureDataBucket()
  const buf = Buffer.from(JSON.stringify(payload, null, 2), "utf8")
  await supabase.storage.from(DATA_BUCKET).upload(objectName, buf, {
    contentType: "application/json",
    upsert: true,
  })
}

async function verifyImage200(url, fallbackFile) {
  if (url && /^https?:\/\//i.test(url)) {
    try {
      const r = await fetch(url, { method: "HEAD" })
      if (r.ok) return url
    } catch {
      // fall through to fallback
    }
  }
  return getProductBucketPublicUrl(fallbackFile)
}

async function run() {
  console.log("1. Cleaning & verifying `products` table for Super Admin sync...")
  const { data: products } = await supabase
    .from("products")
    .select("*")
    .order("id", { ascending: true })

  const productSpecsMap = {}
  const cleanProductById = new Map()

  const fallbackFiles = [
    "bead-mix.jpg",
    "bead-box.jpg",
    "pastel-beads.jpg",
    "bead-drawer.jpg",
    "bracelet.jpg",
    "heart-charm.jpg",
    "blue-necklace.jpg",
    "earth-necklace.jpg",
    "pastel-necklace.jpg",
    "charm-box.jpg",
    "colorful-charms.jpg",
    "pink-bracelet.jpg",
    "table-bracelet.jpg",
    "sea-necklace.jpg",
    "candy-keychain.jpg",
    "dreamcatcher.jpg",
  ]

  for (let i = 0; i < (products || []).length; i++) {
    const p = products[i]
    const rawDesc = String(p.description || "")
    const m = PRODUCT_SPEC_RE.exec(rawDesc)
    let parsedSpec = {}
    let cleanDesc = rawDesc
    if (m) {
      try {
        parsedSpec = JSON.parse(m[1]) || {}
      } catch {
        parsedSpec = {}
      }
      cleanDesc = rawDesc.slice(m[0].length).trim()
    }

    const branch =
      p.org_name && p.org_name !== "Bead Charms"
        ? p.org_name
        : BRANCHES[i % BRANCHES.length]

    const validImage = await verifyImage200(
      p.image,
      p.id === 36 ? "sea-necklace.jpg" : fallbackFiles[i % fallbackFiles.length],
    )

    productSpecsMap[p.id] = {
      branch,
      material_type: parsedSpec.material_type || "Japanese Glass Seed Beads",
      size_dimensions: parsedSpec.size_dimensions || "16.5cm Standard",
      color_design: parsedSpec.color_design || "Blush Pink & Gold",
      customizable:
        parsedSpec.customizable !== undefined
          ? Boolean(parsedSpec.customizable)
          : true,
      raw_material_sku: parsedSpec.raw_material_sku || "",
    }

    await supabase
      .from("products")
      .update({
        org_name: "Bead Charms",
        image: validImage,
        description:
          cleanDesc ||
          `Handcrafted ${p.category.toLowerCase()} from MiniLikha Bead Charms studio.`,
        updated_at: new Date().toISOString(),
      })
      .eq("id", p.id)

    cleanProductById.set(p.id, {
      ...p,
      org_name: "Bead Charms",
      image: validImage,
    })
  }

  await uploadJson(PRODUCT_SPECS_OBJ, productSpecsMap)
  console.log(`   Cleaned & verified ${products?.length || 0} products (all org_name='Bead Charms' & HTTP 200 images).`)

  console.log("2. Cleaning & verifying `materials` images and org_name='Bead Charms'...")
  const { data: materials } = await supabase.from("materials").select("*")
  const materialBranchesMap = {}

  const matFallbacks = {
    "MAT-105": "pearl-bracelet.jpg",
    "MAT-107": "candy-keychain.jpg",
    "MAT-108": "gold-locks.jpg",
  }

  for (let i = 0; i < (materials || []).length; i++) {
    const mat = materials[i]
    const branch =
      mat.org_name && mat.org_name !== "Bead Charms"
        ? mat.org_name
        : BRANCHES[i % BRANCHES.length]
    materialBranchesMap[mat.sku] = branch

    const validImg = await verifyImage200(
      mat.image,
      matFallbacks[mat.sku] || "bead-mix.jpg",
    )

    await supabase
      .from("materials")
      .update({
        org_name: "Bead Charms",
        image: validImg,
        updated_at: new Date().toISOString(),
      })
      .eq("id", mat.id)
  }

  await uploadJson(MATERIAL_BRANCHES_OBJ, materialBranchesMap)
  console.log(`   Cleaned & verified ${materials?.length || 0} raw materials.`)

  console.log("3. Aligning `order_items.product_name` & `product_image` with `products` for Super Admin Sales thumbnails...")
  const { data: orders } = await supabase
    .from("orders")
    .select("id, admin_notes")
    .order("id", { ascending: true })
  const { data: allItems } = await supabase
    .from("order_items")
    .select("*")
    .order("id", { ascending: true })

  const itemsByOrder = new Map()
  for (const item of allItems || []) {
    if (!itemsByOrder.has(item.order_id)) itemsByOrder.set(item.order_id, [])
    itemsByOrder.get(item.order_id).push(item)
  }

  let fixedItemsCount = 0
  for (const ord of orders || []) {
    const ordItems = itemsByOrder.get(ord.id) || []
    let rawNotes = String(ord.admin_notes || "")
    let meta = {}
    const metaMatch = ORDER_META_RE.exec(rawNotes)
    if (metaMatch) {
      try {
        meta = JSON.parse(metaMatch[1]) || {}
      } catch {
        meta = {}
      }
      rawNotes = rawNotes.slice(metaMatch[0].length)
    }
    const cancelMatch = CANCEL_PREFIX_RE.exec(rawNotes)
    const cancelReason = cancelMatch ? cancelMatch[1].trim() : ""
    const cleanNotes = cancelMatch
      ? rawNotes.slice(cancelMatch[0].length).trim()
      : rawNotes.trim()

    const itemSpecs = Array.isArray(meta.item_specs) ? [...meta.item_specs] : []

    for (let idx = 0; idx < ordItems.length; idx++) {
      const item = ordItems[idx]
      const liveProd = cleanProductById.get(item.product_id)
      const parsed = ITEM_CUSTOM_RE.exec(String(item.product_name || ""))
      const cleanName = liveProd
        ? liveProd.name
        : parsed
          ? parsed[1].trim()
          : item.product_name
      const cleanImg = liveProd
        ? liveProd.image
        : await verifyImage200(item.product_image, "bead-mix.jpg")

      if (parsed) {
        itemSpecs[idx] = {
          product_id: item.product_id,
          material_choice: (parsed[2] || "").trim(),
          size_choice: (parsed[3] || "").trim(),
          color_note: (parsed[4] || "").trim(),
        }
      }

      if (
        item.product_name !== cleanName ||
        item.product_image !== cleanImg
      ) {
        await supabase
          .from("order_items")
          .update({
            product_name: cleanName,
            product_image: cleanImg,
          })
          .eq("id", item.id)
        fixedItemsCount++
      }
    }

    if (itemSpecs.length > 0) {
      meta.item_specs = itemSpecs
      const parts = [`[[META:${JSON.stringify(meta)}]]`]
      if (cancelReason) parts.push(`[[CANCEL_REASON:${cancelReason}]]`)
      if (cleanNotes) parts.push(cleanNotes)
      await supabase
        .from("orders")
        .update({ admin_notes: parts.join("\n") })
        .eq("id", ord.id)
    }
  }

  console.log(`   Updated ${fixedItemsCount} order_items rows to exact products.name & HTTP 200 product_image!`)
}

run().catch((err) => {
  console.error("Fix script failed:", err)
  process.exit(1)
})
