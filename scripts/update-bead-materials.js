import "dotenv/config"
import { supabase } from "../server/supabase.js"

const DATA_BUCKET = "minilikha-data"
const PRODUCT_SPECS_OBJ = "product-specs.json"
const ORDER_META_RE = /^\[\[META:([\s\S]*?)\]\]\n?/
const CANCEL_PREFIX_RE = /^\[\[CANCEL_REASON:([\s\S]*?)\]\]\n?/

const BRANCHES = [
  "MiniLikha Main Studio (QC)",
  "MiniLikha Pasig Craft Hub",
  "MiniLikha Makati Pop-Up",
]

const SPECIFIC_MATERIALS = [
  "Glass",
  "Plastic",
  "Acrylic",
  "Woods",
  "Natural Organic",
  "Metal",
  "Recycled",
]

function mapToSpecificMaterial(raw = "", idx = 0) {
  const low = String(raw || "").toLowerCase()
  if (low.includes("wood") || low.includes("terracotta") || low.includes("cocoa"))
    return "Woods"
  if (low.includes("plastic") || low.includes("polymer") || low.includes("letter"))
    return "Plastic"
  if (low.includes("recycl") || low.includes("air-dry") || low.includes("ocean"))
    return "Recycled"
  if (low.includes("metal") || low.includes("gold") || low.includes("lucky"))
    return "Metal"
  if (
    low.includes("natural") ||
    low.includes("organic") ||
    low.includes("pearl") ||
    low.includes("quartz") ||
    low.includes("crystal")
  )
    return "Natural Organic"
  if (low.includes("acrylic") || low.includes("pastel") || low.includes("candy"))
    return "Acrylic"
  if (low.includes("glass") || low.includes("seed")) return "Glass"
  return SPECIFIC_MATERIALS[idx % SPECIFIC_MATERIALS.length]
}

async function run() {
  console.log("1. Updating `materials` table to Woods, Plastic, Glass, Acrylic, Natural Organic, Metal, Recycled...")
  const rawUpdates = [
    {
      sku: "MAT-101",
      name: "Carved Natural Acacia & Coconut Wood Beads",
      category: "Woods",
      unit: "strands",
      supplier: "EcoTimber & Recycled Bead Crafts PH",
    },
    {
      sku: "MAT-102",
      name: "Lightweight Pastel Pony & Alphabet Plastic Beads",
      category: "Plastic",
      unit: "packs",
      supplier: "PolyPastel Studio Imports",
    },
    {
      sku: "MAT-103",
      name: "Upcycled Frosted Sea-Glass & Recycled Beads",
      category: "Recycled",
      unit: "packs",
      supplier: "EcoTimber & Recycled Bead Crafts PH",
    },
    {
      sku: "MAT-104",
      name: "Japanese Miyuki 11/0 Seed Glass Beads",
      category: "Glass",
      unit: "tubes",
      supplier: "Manila Miyuki & Glass Bead Co.",
    },
    {
      sku: "MAT-105",
      name: "Palawan Freshwater Pearl & Shell Organic Beads",
      category: "Natural Organic",
      unit: "strands",
      supplier: "LuxePearl & Crystal Palawan",
    },
    {
      sku: "MAT-106",
      name: "Natural Rose Quartz & Stone Organic Beads",
      category: "Natural Organic",
      unit: "strands",
      supplier: "LuxePearl & Crystal Palawan",
    },
    {
      sku: "MAT-107",
      name: "Glossy Pastel Flower & Star Acrylic Beads",
      category: "Acrylic",
      unit: "packs",
      supplier: "PolyPastel Studio Imports",
    },
    {
      sku: "MAT-108",
      name: "18K Gold-Plated Metal Spacer Beads & Clasps",
      category: "Metal",
      unit: "sets",
      supplier: "Manila Miyuki & Glass Bead Co.",
    },
    {
      sku: "MAT-110",
      name: "Stainless Silver & Alloy Charm Metal Beads",
      category: "Metal",
      unit: "packs",
      supplier: "SparkleCharm Craft Findings",
    },
    {
      sku: "MAT-114",
      name: "Metallic Keychain Swivels & Alloy Bead Caps",
      category: "Metal",
      unit: "packs",
      supplier: "SparkleCharm Craft Findings",
    },
  ]

  for (const u of rawUpdates) {
    await supabase
      .from("materials")
      .update({
        name: u.name,
        category: u.category,
        unit: u.unit,
        supplier: u.supplier,
        org_name: "Bead Charms",
        updated_at: new Date().toISOString(),
      })
      .eq("sku", u.sku)
  }

  console.log("2. Updating all 16 Finished Products with specific Bead Material compositions...")
  // Rename the 3 added products from Clay to Woods / Recycled / Metal Beadwork
  const renameMap = {
    "ML-CL-014": {
      sku: "ML-WD-014",
      name: "Carved Acacia Wood Bead Pendant",
      badge: "Natural Woods",
      description:
        "Hand-carved Philippine acacia and coconut wood beads strung with warm golden accents.",
      material_type: "Woods",
      raw_material_sku: "MAT-101",
      color_design: "Warm Acacia Wood & Gold",
    },
    "ML-CL-015": {
      sku: "ML-RC-015",
      name: "Recycled Sea-Glass Daisy Bag Charm",
      badge: "Eco Recycled",
      description:
        "Eco-friendly frosted recycled sea-glass beads paired with pastel daisy spacers and metal key clasp.",
      material_type: "Recycled",
      raw_material_sku: "MAT-103",
      color_design: "Frosted Sea-Glass & Blush",
    },
    "ML-CL-016": {
      sku: "ML-MT-016",
      name: "Golden Metal & Organic Shell Bead Kit",
      badge: "Bestseller",
      description:
        "Complete DIY jewelry kit featuring 18K gold-plated metal spacer beads and natural organic shell accents.",
      material_type: "Metal",
      raw_material_sku: "MAT-108",
      color_design: "18K Gold Metal & Ivory Shell",
    },
  }

  for (const [oldSku, cfg] of Object.entries(renameMap)) {
    const { data: found } = await supabase
      .from("products")
      .select("id")
      .in("sku", [oldSku, cfg.sku])
      .maybeSingle()
    if (found) {
      await supabase
        .from("products")
        .update({
          sku: cfg.sku,
          name: cfg.name,
          badge: cfg.badge,
          description: cfg.description,
          org_name: "Bead Charms",
          updated_at: new Date().toISOString(),
        })
        .eq("id", found.id)

      await supabase
        .from("order_items")
        .update({ product_name: cfg.name })
        .eq("product_id", found.id)
    }
  }

  const { data: allProducts } = await supabase
    .from("products")
    .select("*")
    .order("id", { ascending: true })

  // Explicit specific bead composition per product across all 7 requested types
  const productMaterialPlan = [
    { material_type: "Glass", raw_sku: "MAT-104", desc: "Made of Japanese seed & lampwork glass beads in sakura blush tones." },
    { material_type: "Plastic", raw_sku: "MAT-102", desc: "Made of lightweight alphabet and pony plastic beads for custom name bracelets." },
    { material_type: "Acrylic", raw_sku: "MAT-107", desc: "Made of glossy pastel floral and star acrylic beads." },
    { material_type: "Plastic", raw_sku: "MAT-102", desc: "Made of multi-color craft plastic beads in an 18-grid drawer box." },
    { material_type: "Natural Organic", raw_sku: "MAT-106", desc: "Made of natural organic rose quartz gemstone and freshwater shell beads." },
    { material_type: "Metal", raw_sku: "MAT-108", desc: "Made of 18K gold-plated metal heart charm beads and glass accents." },
    { material_type: "Recycled", raw_sku: "MAT-103", desc: "Made of eco-friendly frosted recycled sea-glass beads in ocean blue." },
    { material_type: "Woods", raw_sku: "MAT-101", desc: "Made of natural carved cocoa & acacia wood beads with organic cord." },
    { material_type: "Acrylic", raw_sku: "MAT-107", desc: "Made of lightweight pastel macaron acrylic beads with silver clasp." },
    { material_type: "Metal", raw_sku: "MAT-110", desc: "Made of polished alloy metal trinket beads and swivel charm clasp." },
    { material_type: "Acrylic", raw_sku: "MAT-107", desc: "Made of candy-colored translucent acrylic charm beads." },
    { material_type: "Natural Organic", raw_sku: "MAT-105", desc: "Made of natural organic Palawan freshwater pearl and blossom shell beads." },
    { material_type: "Glass", raw_sku: "MAT-104", desc: "Made of faceted crystal glass beads strung on stretch cord." },
    { material_type: "Woods", raw_sku: "MAT-101", desc: "Made of hand-carved Philippine acacia and coconut wood beads." },
    { material_type: "Recycled", raw_sku: "MAT-103", desc: "Made of upcycled frosted recycled sea-glass beads with metal key clasp." },
    { material_type: "Metal", raw_sku: "MAT-108", desc: "Made of 18K gold-plated metal spacer beads and natural organic shell accents." },
  ]

  const specsJson = {}
  for (let i = 0; i < (allProducts || []).length; i++) {
    const p = allProducts[i]
    const plan = productMaterialPlan[i % productMaterialPlan.length]
    specsJson[p.id] = {
      branch: BRANCHES[i % BRANCHES.length],
      material_type: plan.material_type,
      size_dimensions:
        p.category === "Necklaces"
          ? "42cm Standard Choker"
          : p.category === "Bracelets"
            ? "16.5cm Standard Wrist"
            : p.category === "Charms"
              ? "3.5cm Clasp Charm"
              : p.category === "DIY Kits"
                ? "18-Grid Organizer Box"
                : "120g Curated Pack",
      color_design: "Blush Pink & Studio Multi",
      customizable: true,
      raw_material_sku: plan.raw_sku,
    }

    await supabase
      .from("products")
      .update({
        description: plan.desc,
        org_name: "Bead Charms",
      })
      .eq("id", p.id)
  }

  await supabase.storage
    .from(DATA_BUCKET)
    .upload(PRODUCT_SPECS_OBJ, Buffer.from(JSON.stringify(specsJson, null, 2)), {
      contentType: "application/json",
      upsert: true,
    })

  console.log("3. Normalizing historical order item_specs to Woods, Plastic, Glass, Acrylic, Natural Organic, Metal, Recycled...")
  const { data: orders } = await supabase.from("orders").select("id, admin_notes")
  let updatedOrders = 0
  for (let i = 0; i < (orders || []).length; i++) {
    const ord = orders[i]
    let rawNotes = String(ord.admin_notes || "")
    const m = ORDER_META_RE.exec(rawNotes)
    if (!m) continue
    let meta = {}
    try {
      meta = JSON.parse(m[1]) || {}
    } catch {
      continue
    }
    rawNotes = rawNotes.slice(m[0].length)
    const cMatch = CANCEL_PREFIX_RE.exec(rawNotes)
    const cancelReason = cMatch ? cMatch[1].trim() : ""
    const cleanNotes = cMatch
      ? rawNotes.slice(cMatch[0].length).trim()
      : rawNotes.trim()

    if (Array.isArray(meta.item_specs)) {
      meta.item_specs = meta.item_specs.map((sp, k) => ({
        ...sp,
        material_choice: mapToSpecificMaterial(sp.material_choice, i + k),
      }))
      const parts = [`[[META:${JSON.stringify(meta)}]]`]
      if (cancelReason) parts.push(`[[CANCEL_REASON:${cancelReason}]]`)
      if (cleanNotes) parts.push(cleanNotes)
      await supabase
        .from("orders")
        .update({ admin_notes: parts.join("\n") })
        .eq("id", ord.id)
      updatedOrders++
    }
  }
  console.log(`   Updated ${allProducts?.length || 0} products and ${updatedOrders} orders to exact 7 bead materials!`)
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
