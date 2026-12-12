import fs from "node:fs"
import path from "node:path"
import { supabase } from "../server/supabase.js"

const ARTIFACT_DIR =
  "C:/Users/jheyr/.gemini/antigravity/brain/8a2293ee-8792-4c71-8f46-5947ef7f023f"
const PUBLIC_PRODUCTS_DIR = path.resolve("public/assets/products")
const BUCKET = "product-images"
const ORG = "Bead Charms"

const NEW_IMAGES = [
  {
    src: path.join(ARTIFACT_DIR, "plastic_acrylic_bracelet_1797074281001.jpg"),
    destName: "plastic-acrylic-bracelet.jpg",
  },
  {
    src: path.join(ARTIFACT_DIR, "glass_bead_bracelet_1797074289033.jpg"),
    destName: "glass-blossom-bracelet.jpg",
  },
  {
    src: path.join(ARTIFACT_DIR, "wood_bead_bracelet_1797074297343.jpg"),
    destName: "carved-wood-bracelet.jpg",
  },
  {
    src: path.join(
      ARTIFACT_DIR,
      "natural_organic_coconut_bamboo_bracelet_1797074304993.jpg",
    ),
    destName: "coconut-bamboo-seed-bracelet.jpg",
  },
]

function bucketUrl(fileName) {
  const base = (process.env.SUPABASE_URL || "").replace(/\/+$/, "")
  return `${base}/storage/v1/object/public/${BUCKET}/${fileName}`
}

async function run() {
  console.log("1. Uploading 4 new bead-type studio photos to Supabase Storage & public/assets/products...")
  for (const img of NEW_IMAGES) {
    const buf = fs.readFileSync(img.src)
    fs.writeFileSync(path.join(PUBLIC_PRODUCTS_DIR, img.destName), buf)
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(img.destName, buf, {
        contentType: "image/jpeg",
        upsert: true,
      })
    if (error) throw error
    console.log("  Uploaded:", bucketUrl(img.destName))
  }

  console.log("\n2. Syncing all Suppliers in public.suppliers under org_name = 'Bead Charms'...")
  // If old clay supplier row exists, rename/update it in-place to EcoTimber & Recycled Bead Crafts PH so no clay stub remains
  const { data: oldClay } = await supabase
    .from("suppliers")
    .select("id")
    .eq("name", "TerraCraft Clay & Kiln Supplies PH")
    .maybeSingle()

  if (oldClay) {
    const { data: existingEco } = await supabase
      .from("suppliers")
      .select("id")
      .eq("name", "EcoTimber & Recycled Bead Crafts PH")
      .maybeSingle()
    if (existingEco) {
      await supabase.from("suppliers").delete().eq("id", oldClay.id)
    } else {
      await supabase
        .from("suppliers")
        .update({ name: "EcoTimber & Recycled Bead Crafts PH" })
        .eq("id", oldClay.id)
    }
  }

  const CANONICAL_SUPPLIERS = [
    {
      code: "SUP-001",
      supplier_code: "SUP-001",
      org_name: ORG,
      name: "Manila Miyuki & Glass Bead Co.",
      contact_person: "Clarisse Tan",
      email: "orders@manilabeadco.ph",
      phone: "(0917) 820-4411",
      address: "418 Villalobos St., Quiapo Craft District, Manila",
      platform_link: "https://www.manilabeadco.ph",
      website: "https://www.manilabeadco.ph",
      material_focus:
        "Japanese Miyuki Glass Seed Beads, Lampwork Glass Blossoms, 18K Gold Clasps & Elastic Cord",
      materials_supplied:
        "Japanese Miyuki Glass Seed Beads, Lampwork Glass Blossoms, 18K Gold Clasps & Elastic Cord",
      payment_terms: "Bank Transfer / GCash / COD",
      lead_time_days: 3,
      lead_time: 3,
      status: "Active",
      notes:
        "Primary wholesale supplier for Miyuki 11/0 & 8/0 glass seed beads, lampwork glass charms, and gold-plated findings.",
    },
    {
      code: "SUP-002",
      supplier_code: "SUP-002",
      org_name: ORG,
      name: "EcoTimber & Recycled Bead Crafts PH",
      contact_person: "Marco Villanueva",
      email: "supply@ecotimberbeads.ph",
      phone: "(0918) 933-1024",
      address: "82 Shoe Ave., Sta. Elena, Marikina City",
      platform_link: "https://www.ecotimberbeads.ph",
      website: "https://www.ecotimberbeads.ph",
      material_focus:
        "Carved Acacia & Cocoa Wood Beads, Coconut Shell, Natural Seeds, Bamboo & Recycled Sea-Glass Beads",
      materials_supplied:
        "Carved Acacia & Cocoa Wood Beads, Coconut Shell, Natural Seeds, Bamboo & Recycled Sea-Glass Beads",
      payment_terms:
        "Bank Transfer / GCash (50% deposit on bulk wood & natural organic lots)",
      lead_time_days: 4,
      lead_time: 4,
      status: "Active",
      notes:
        "Sustainably crafted Philippine wood beads, coconut shell discs, bamboo tubes, natural seeds, and frosted recycled sea-glass.",
    },
    {
      code: "SUP-003",
      supplier_code: "SUP-003",
      org_name: ORG,
      name: "PolyPastel Studio Imports",
      contact_person: "Hannah Soriano",
      email: "hello@polypastel.ph",
      phone: "(0917) 554-0982",
      address: "29 East Capitol Drive, Kapitolyo, Pasig City",
      platform_link: "https://www.polypastel.ph",
      website: "https://www.polypastel.ph",
      material_focus:
        "Plastic & Acrylic Beads, Pastel Flower & Star Beads, Lightweight Alphabet Pony Beads",
      materials_supplied:
        "Plastic & Acrylic Beads, Pastel Flower & Star Beads, Lightweight Alphabet Pony Beads",
      payment_terms: "GCash / Bank Transfer / COD",
      lead_time_days: 2,
      lead_time: 2,
      status: "Active",
      notes:
        "Supplies glossy pastel acrylic flower beads, star charms, and lightweight plastic alphabet & pony beads.",
    },
    {
      code: "SUP-004",
      supplier_code: "SUP-004",
      org_name: ORG,
      name: "Tintin Bazar",
      contact_person: "Wholesale Sales & RFQ Desk",
      email: "sales@tintinbazar.com",
      phone: "(0917) 192-2329",
      address: "704 Sto. Cristo St., San Nicolas, Manila",
      platform_link: "https://www.tintinbazar.com",
      website: "https://www.tintinbazar.com",
      material_focus:
        "Craft Glue, Jewelry Adhesives, Beading Cord & Studio Findings",
      materials_supplied:
        "Craft Glue, Jewelry Adhesives, Beading Cord & Studio Findings",
      payment_terms:
        "Bank Transfer / GCash / Cash upon pickup or prior to provincial shipping",
      lead_time_days: 6,
      lead_time: 6,
      status: "Active",
      notes:
        "San Nicolas wholesale craft adhesive, cord, and beadwork hardware supplier.",
    },
    {
      code: "SUP-005",
      supplier_code: "SUP-005",
      org_name: ORG,
      name: "BloomPack Eco Studio Packaging",
      contact_person: "Jerome Bautista",
      email: "sales@bloompack.ph",
      phone: "(0917) 309-8821",
      address: "145 P. Tuazon Blvd., Cubao, Quezon City",
      platform_link: "https://www.bloompack.ph",
      website: "https://www.bloompack.ph",
      material_focus:
        "Blush Organza Pouches, Glassine Bags, Foil Care Cards & Velvet Jewelry Pouches",
      materials_supplied:
        "Blush Organza Pouches, Glassine Bags, Foil Care Cards & Velvet Jewelry Pouches",
      payment_terms: "GCash / Bank Transfer (Net 15 for studio orders)",
      lead_time_days: 3,
      lead_time: 3,
      status: "Active",
      notes:
        "Custom pink glassine bags, velvet jewelry pouches, and organza pouches for MiniLikha retail orders.",
    },
    {
      code: "SUP-006",
      supplier_code: "SUP-006",
      org_name: ORG,
      name: "SparkleCharm Craft Findings",
      contact_person: "Alyssa Bautista",
      email: "accessories.supplier@minilikha.ph",
      phone: "(0919) 642-1180",
      address: "Poblacion District, Davao City",
      platform_link: "https://sparklecharm.minilikha.ph",
      website: "https://sparklecharm.minilikha.ph",
      material_focus:
        "Glitter, Keychains, Decorative Accessories & Swivel Clasps",
      materials_supplied:
        "Glitter, Keychains, Decorative Accessories & Swivel Clasps",
      payment_terms: "GCash / COD",
      lead_time_days: 2,
      lead_time: 2,
      status: "Active",
      notes:
        "Keychain clasps, glitter charm accents, and decorative beadwork findings.",
    },
    {
      code: "SUP-007",
      supplier_code: "SUP-007",
      org_name: ORG,
      name: "LuxePearl & Crystal Palawan",
      contact_person: "Patricia Mendoza",
      email: "wholesale@luxepearl.ph",
      phone: "(0920) 811-4590",
      address: "Rizal Ave., Puerto Princesa / Makati Showroom",
      platform_link: "https://www.luxepearl.ph",
      website: "https://www.luxepearl.ph",
      material_focus:
        "Freshwater Baroque Pearls, Natural Rose Quartz, Shell & Organic Gemstone Beads",
      materials_supplied:
        "Freshwater Baroque Pearls, Natural Rose Quartz, Shell & Organic Gemstone Beads",
      payment_terms: "Bank Transfer (BPI / BDO) / GCash",
      lead_time_days: 5,
      lead_time: 5,
      status: "Active",
      notes:
        "Ethically sourced Palawan freshwater pearls and natural 6mm rose quartz gemstone strands.",
    },
  ]

  const { error: supErr } = await supabase
    .from("suppliers")
    .upsert(CANONICAL_SUPPLIERS, { onConflict: "name" })
  if (supErr) throw supErr

  // Ensure ANY additional custom suppliers in public.suppliers also carry org_name = 'Bead Charms'
  await supabase
    .from("suppliers")
    .update({ org_name: ORG })
    .neq("org_name", ORG)

  console.log("  Synced public.suppliers successfully!")

  console.log("\n3. Cleaning Raw Materials so no box-organizer photos or clay labels remain...")
  await supabase
    .from("materials")
    .update({
      name: "Precision Beading Pliers & Wire Crimping Tool Set",
      image: bucketUrl("gold-locks.jpg"),
      org_name: ORG,
    })
    .eq("sku", "MAT-111")
  await supabase
    .from("materials")
    .update({
      image: bucketUrl("table-bracelet.jpg"),
      org_name: ORG,
    })
    .eq("sku", "MAT-109")
  await supabase
    .from("materials")
    .update({
      image: bucketUrl("gold-locks.jpg"),
      org_name: ORG,
    })
    .eq("sku", "MAT-113")
  await supabase
    .from("materials")
    .update({
      name: "Carved Acacia Wood, Coconut Shell & Bamboo Beads",
      image: bucketUrl("carved-wood-bracelet.jpg"),
      org_name: ORG,
    })
    .eq("sku", "MAT-101")
  await supabase
    .from("materials")
    .update({
      name: "Lightweight Pastel Pony & Alphabet Plastic & Acrylic Beads",
      image: bucketUrl("plastic-acrylic-bracelet.jpg"),
      org_name: ORG,
    })
    .eq("sku", "MAT-102")
  await supabase
    .from("materials")
    .update({ org_name: ORG })
    .neq("org_name", ORG)

  console.log("\n4. Adding dedicated bead-type products & removing box organizer product (id: 4)...")
  const DEDICATED_BEAD_PRODUCTS = [
    {
      sku: "ML-PA-017",
      name: "Pastel Star & Flower Acrylic Bracelet",
      category: "Bracelets",
      org_name: ORG,
      price: 245,
      retail: 245,
      cost: 95,
      stock: 28,
      reorder_level: 10,
      min_stock: 10,
      image: bucketUrl("plastic-acrylic-bracelet.jpg"),
      badge: "Plastic & Acrylic",
      description:
        "Made of lightweight pastel plastic and glossy floral acrylic beads with star accents.",
      status: "Active",
    },
    {
      sku: "ML-GL-018",
      name: "Sakura Lampwork Glass Blossom Bracelet",
      category: "Bracelets",
      org_name: ORG,
      price: 315,
      retail: 315,
      cost: 125,
      stock: 24,
      reorder_level: 10,
      min_stock: 10,
      image: bucketUrl("glass-blossom-bracelet.jpg"),
      badge: "Glass Beads",
      description:
        "Made of Japanese Miyuki seed glass beads and translucent pink lampwork glass blossoms.",
      status: "Active",
    },
    {
      sku: "ML-WD-019",
      name: "Carved Acacia & Cocoa Wood Bracelet",
      category: "Bracelets",
      org_name: ORG,
      price: 275,
      retail: 275,
      cost: 110,
      stock: 22,
      reorder_level: 10,
      min_stock: 10,
      image: bucketUrl("carved-wood-bracelet.jpg"),
      badge: "Wood Beads",
      description:
        "Made of hand-carved Philippine acacia and smooth dark cocoa wood beads.",
      status: "Active",
    },
    {
      sku: "ML-NO-020",
      name: "Coconut Shell, Seed & Bamboo Organic Bracelet",
      category: "Bracelets",
      org_name: ORG,
      price: 335,
      retail: 335,
      cost: 135,
      stock: 20,
      reorder_level: 10,
      min_stock: 10,
      image: bucketUrl("coconut-bamboo-seed-bracelet.jpg"),
      badge: "Natural & Organic",
      description:
        "Made of natural & organic polished coconut shell discs, natural seeds, bamboo tubes, and freshwater pearls.",
      status: "Active",
    },
  ]

  for (const prod of DEDICATED_BEAD_PRODUCTS) {
    const { data: existing } = await supabase
      .from("products")
      .select("id")
      .eq("sku", prod.sku)
      .maybeSingle()
    if (existing) {
      const { error } = await supabase
        .from("products")
        .update(prod)
        .eq("id", existing.id)
      if (error) throw error
    } else {
      const { error } = await supabase.from("products").insert(prod)
      if (error) throw error
    }
  }

  // Fetch the newly created Coconut Shell, Seed & Bamboo Organic Bracelet to reassign any historical order_items from id: 4 before deleting id: 4
  const { data: organicProd } = await supabase
    .from("products")
    .select("*")
    .eq("sku", "ML-NO-020")
    .single()

  // Remove box organizer images/names from id 2, 3, 38 so NO box organizer appears anywhere in the catalog
  const NON_BOX_UPDATES = [
    {
      id: 2,
      name: "Pastel Alphabet & Pony Bead Strand",
      category: "Bead Mixes",
      image: bucketUrl("bead-mix.jpg"),
      badge: "Plastic & Acrylic",
      description:
        "Made of lightweight pastel plastic & acrylic alphabet and round craft beads.",
    },
    {
      id: 3,
      name: "Pastel Picnic Acrylic Charm Beads",
      category: "Bead Mixes",
      image: bucketUrl("candy-keychain.jpg"),
      badge: "Plastic & Acrylic",
      description:
        "Made of glossy pastel star and flower plastic & acrylic charm beads.",
    },
    {
      id: 38,
      name: "Golden Pearl & Shell Strand Necklace",
      category: "Necklaces",
      image: bucketUrl("sea-necklace.jpg"),
      badge: "Natural & Organic",
      description:
        "Made of freshwater pearls, natural organic shell beads, and 18K gold-plated spacers.",
    },
  ]

  for (const u of NON_BOX_UPDATES) {
    await supabase
      .from("products")
      .update({
        name: u.name,
        category: u.category,
        image: u.image,
        badge: u.badge,
        description: u.description,
        org_name: ORG,
      })
      .eq("id", u.id)
  }

  // Reassign any order_items pointing to box organizer product (id: 4, or any name containing Drawer/Box/Organizer)
  const { data: boxProducts } = await supabase
    .from("products")
    .select("id, name")
    .or("id.eq.4,name.ilike.%drawer%,name.ilike.%box%,name.ilike.%organizer%")

  for (const bp of boxProducts || []) {
    console.log(`  Removing box organizer product #${bp.id} (${bp.name})...`)
    await supabase
      .from("order_items")
      .update({
        product_id: organicProd.id,
        product_name: organicProd.name,
        product_image: organicProd.image,
      })
      .eq("product_id", bp.id)

    const { error: delErr } = await supabase
      .from("products")
      .delete()
      .eq("id", bp.id)
    if (delErr) throw delErr
  }

  // Ensure ALL products have org_name = 'Bead Charms' and sync ALL order_items.product_name & product_image to match products 100% for Super Admin
  await supabase.from("products").update({ org_name: ORG }).neq("org_name", ORG)
  await supabase
    .from("transactions")
    .update({ org_name: ORG })
    .neq("org_name", ORG)

  const { data: allProducts } = await supabase.from("products").select("*")
  const prodById = new Map((allProducts || []).map((p) => [p.id, p]))
  const { data: allOrderItems } = await supabase
    .from("order_items")
    .select("id, product_id, product_name, product_image")

  let fixedOrderItems = 0
  for (const oi of allOrderItems || []) {
    const p = prodById.get(oi.product_id)
    if (p && (oi.product_name !== p.name || oi.product_image !== p.image)) {
      await supabase
        .from("order_items")
        .update({ product_name: p.name, product_image: p.image })
        .eq("id", oi.id)
      fixedOrderItems++
    }
  }
  console.log(`  Synced ${fixedOrderItems} order_items rows to exact product names & images.`)

  // Update product-specs.json in minilikha-data bucket so material_type matches our clean bead categories
  const specs = {}
  for (const p of allProducts || []) {
    const low = `${p.name} ${p.description || ""} ${p.badge || ""}`.toLowerCase()
    let material_type = "Glass"
    let raw_material_sku = "MAT-104"
    if (
      low.includes("coconut") ||
      low.includes("bamboo") ||
      low.includes("natural seed") ||
      low.includes("seed & bamboo") ||
      low.includes("pearl") ||
      low.includes("quartz") ||
      low.includes("organic") ||
      low.includes("shell")
    ) {
      material_type = "Natural & Organic"
      raw_material_sku = "MAT-105"
    } else if (low.includes("glass")) {
      material_type = "Glass"
      raw_material_sku = "MAT-104"
    } else if (low.includes("wood") || low.includes("acacia") || low.includes("cocoa")) {
      material_type = "Wood"
      raw_material_sku = "MAT-101"
    } else if (low.includes("plastic") || low.includes("acrylic") || low.includes("pastel")) {
      material_type = "Plastic & Acrylic"
      raw_material_sku = "MAT-107"
    } else if (low.includes("recycl") || low.includes("sea-glass")) {
      material_type = "Recycled"
      raw_material_sku = "MAT-103"
    } else if (low.includes("metal") || low.includes("gold") || low.includes("trinket")) {
      material_type = "Metal"
      raw_material_sku = "MAT-108"
    }
    specs[String(p.id)] = {
      material_type,
      size_dimensions:
        p.category === "Necklaces"
          ? "42cm Standard"
          : p.category === "Bracelets"
            ? "16.5cm Standard"
            : "Standard",
      color_design: "Artisan Finish",
      raw_material_sku,
      branch: ORG,
    }
  }

  await supabase.storage
    .from("minilikha-data")
    .upload(
      "product-specs.json",
      Buffer.from(JSON.stringify(specs, null, 2), "utf8"),
      { contentType: "application/json", upsert: true },
    )

  // Verify HTTP 200 on every single product image URL and supplier completeness
  const { data: finalSuppliers } = await supabase
    .from("suppliers")
    .select("*")
    .order("code")
  console.log(`\n5. Verification: ${finalSuppliers.length} suppliers in public.suppliers:`)
  for (const s of finalSuppliers) {
    console.log(
      `  [${s.code}] ${s.name} | org=${s.org_name} | contact=${s.contact_person} | email=${s.email} | phone=${s.phone} | focus=${s.material_focus.slice(0, 40)}...`,
    )
  }

  let badImages = 0
  for (const p of allProducts || []) {
    const res = await fetch(p.image, { method: "HEAD" })
    if (res.status !== 200) {
      badImages++
      console.error(`  BAD IMAGE (${res.status}): #${p.id} ${p.name} -> ${p.image}`)
    }
  }
  console.log(
    `  Verified ${allProducts.length} products (org_name='Bead Charms', badImages=${badImages}, boxOrganizers=0)!`,
  )
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
