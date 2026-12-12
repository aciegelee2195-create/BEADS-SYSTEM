import "dotenv/config"
import { supabase } from "../server/supabase.js"
import { hashPassword } from "../server/auth.js"
import { getProductBucketPublicUrl } from "../server/storage.js"

const BRANCHES = [
  "MiniLikha Main Studio (QC)",
  "MiniLikha Pasig Craft Hub",
  "MiniLikha Makati Pop-Up",
]

const VAT_RATE = 0.12

function composeSpec(cleanDesc, spec) {
  return `[[SPEC:${JSON.stringify(spec)}]]\n${cleanDesc}`
}

function composeOrderMetaNotes(cleanNotes, cancelReason, meta) {
  const parts = [`[[META:${JSON.stringify(meta)}]]`]
  if (cancelReason) parts.push(`[[CANCEL_REASON:${cancelReason}]]`)
  if (cleanNotes) parts.push(cleanNotes)
  return parts.join("\n")
}

async function run() {
  console.log("1. Updating Owner Admin & seeding Staff accounts...")
  await supabase
    .from("staff")
    .update({
      phone: "09171234567",
      city: "Quezon City",
      province: "Metro Manila",
    })
    .eq("email", "angel.lou.castro@minilikha.com")

  const staffToSeed = [
    {
      name: "Maria Clara Santos",
      email: "staff@minilikha.com",
      password_hash: hashPassword("staff123"),
      role: "staff",
      phone: "09174445566",
      street: "18 Kapitolyo Rd",
      barangay: "Brgy. Kapitolyo",
      city: "Pasig",
      province: "Metro Manila",
      postal_code: "1603",
      avatar: "/assets/settings-avatar.jpg",
      status: "Active",
    },
    {
      name: "Bea Villanueva",
      email: "crafter@minilikha.com",
      password_hash: hashPassword("staff123"),
      role: "staff",
      phone: "09185556677",
      street: "102 Maginhawa St",
      barangay: "Teachers Village",
      city: "Quezon City",
      province: "Metro Manila",
      postal_code: "1101",
      avatar: "/assets/settings-avatar.jpg",
      status: "Active",
    },
  ]

  for (const s of staffToSeed) {
    const { data: existing } = await supabase
      .from("staff")
      .select("id")
      .eq("email", s.email)
      .maybeSingle()
    if (!existing) {
      await supabase.from("staff").insert(s)
    }
  }

  console.log("2. Seeding Customers directory (2023–2026 cohorts)...")
  const extraCustomers = [
    {
      name: "Camille Mendoza",
      email: "camille.mendoza@minilikha.com",
      phone: "09172223344",
      street: "88 Katipunan Ave",
      barangay: "Loyola Heights",
      city: "Quezon City",
      province: "Metro Manila",
      postal_code: "1108",
      landmark: "Near Ateneo Gate 2",
      id_type: "National ID",
      id_number: "PHN-2023-8841",
      created_at: "2023-02-14T09:30:00.000Z",
    },
    {
      name: "Isabella Cruz",
      email: "isabella.cruz@minilikha.com",
      phone: "09183334455",
      street: "24 Emerald Ave",
      barangay: "San Antonio",
      city: "Pasig",
      province: "Metro Manila",
      postal_code: "1605",
      landmark: "Ortigas Center Tower",
      id_type: "Driver's License",
      id_number: "N02-23-441920",
      created_at: "2023-05-19T14:15:00.000Z",
    },
    {
      name: "Gabriela Navarro",
      email: "gabriela.navarro@minilikha.com",
      phone: "09194445566",
      street: "12 Leviste St",
      barangay: "Salcedo Village",
      city: "Makati",
      province: "Metro Manila",
      postal_code: "1227",
      landmark: "Beside Salcedo Park",
      id_type: "Passport",
      id_number: "P8920114A",
      created_at: "2023-09-08T11:20:00.000Z",
    },
    {
      name: "Hannah Bautista",
      email: "hannah.bautista@minilikha.com",
      phone: "09205556677",
      street: "56 Aguirre Ave",
      barangay: "BF Homes",
      city: "Parañaque",
      province: "Metro Manila",
      postal_code: "1720",
      landmark: "Across Conti's",
      id_type: "National ID",
      id_number: "PHN-2024-1192",
      created_at: "2024-01-22T10:05:00.000Z",
    },
    {
      name: "Patricia Aquino",
      email: "patricia.aquino@minilikha.com",
      phone: "09176667788",
      street: "31 Paseo de Sta. Rosa",
      barangay: "Don Jose",
      city: "Sta. Rosa",
      province: "Laguna",
      postal_code: "4026",
      landmark: "Near Nuvali Solenad",
      id_type: "Student / School ID",
      id_number: "UST-2024-0938",
      created_at: "2024-06-11T16:40:00.000Z",
    },
    {
      name: "Chloe Villanueva",
      email: "chloe.v@minilikha.com",
      phone: "09187778899",
      street: "19 Bonifacio High Street",
      barangay: "Fort Bonifacio",
      city: "Taguig",
      province: "Metro Manila",
      postal_code: "1634",
      landmark: "One Bonifacio Lobby",
      id_type: "National ID",
      id_number: "PHN-2025-5501",
      created_at: "2025-02-03T13:00:00.000Z",
    },
    {
      name: "Bianca Del Rosario",
      email: "bianca.dr@minilikha.com",
      phone: "09179990011",
      street: "74 Tomas Morato Ave",
      barangay: "Sacred Heart",
      city: "Quezon City",
      province: "Metro Manila",
      postal_code: "1103",
      landmark: "Near Scout Castor",
      id_type: "Driver's License",
      id_number: "N01-25-774102",
      created_at: "2025-08-17T15:25:00.000Z",
    },
    {
      name: "Katrina Soriano",
      email: "katrina.soriano@minilikha.com",
      phone: "09218889900",
      street: "40 Rockwell Drive",
      barangay: "Poblacion",
      city: "Makati",
      province: "Metro Manila",
      postal_code: "1210",
      landmark: "Power Plant Mall North",
      id_type: "Passport",
      id_number: "P9941205B",
      created_at: "2026-01-19T09:10:00.000Z",
    },
  ]

  for (const c of extraCustomers) {
    const { data: ex } = await supabase
      .from("customers")
      .select("id")
      .eq("email", c.email)
      .maybeSingle()
    if (!ex) {
      await supabase.from("customers").insert({
        ...c,
        password_hash: hashPassword("customer123"),
        role: "customer",
        avatar: "/assets/settings-avatar.jpg",
        status: "Active",
      })
    }
  }

  const { data: allCustomers } = await supabase
    .from("customers")
    .select("*")
    .order("id", { ascending: true })

  console.log(`   Customers ready: ${allCustomers?.length || 0}`)

  console.log("3. Seeding Raw Materials (`materials` table) & Suppliers...")
  const rawMaterialsSeed = [
    {
      sku: "MAT-101",
      org_name: BRANCHES[0],
      name: "Artisan Terracotta Clay Block (Kiln/Air Grade)",
      category: "Terracotta Clay",
      stock: 4,
      reorder: 10,
      unit: "kg blocks",
      supplier: "TerraCraft Clay & Kiln Supplies PH",
      status: "Low Stock",
      audited: "Dec 10, 2026 · Cost ₱165.00",
      image: getProductBucketPublicUrl("charm-box.jpg"),
    },
    {
      sku: "MAT-102",
      org_name: BRANCHES[1],
      name: "Pastel Polymer Clay Conditioning Bars",
      category: "Polymer Clay",
      stock: 34,
      reorder: 10,
      unit: "packs",
      supplier: "PolyPastel Studio Imports",
      status: "Sufficient",
      audited: "Dec 10, 2026 · Cost ₱140.00",
      image: getProductBucketPublicUrl("pastel-beads.jpg"),
    },
    {
      sku: "MAT-103",
      org_name: BRANCHES[0],
      name: "Matte Pastel Air-Dry Sculpting Clay",
      category: "Air-Dry Clay",
      stock: 6,
      reorder: 10,
      unit: "packs",
      supplier: "TerraCraft Clay & Kiln Supplies PH",
      status: "Low Stock",
      audited: "Dec 10, 2026 · Cost ₱130.00",
      image: getProductBucketPublicUrl("bead-mix.jpg"),
    },
    {
      sku: "MAT-104",
      org_name: BRANCHES[0],
      name: "Japanese Miyuki 11/0 Glass Seed Beads",
      category: "Glass Beads",
      stock: 58,
      reorder: 15,
      unit: "tubes",
      supplier: "Manila Miyuki & Glass Bead Co.",
      status: "Sufficient",
      audited: "Dec 10, 2026 · Cost ₱110.00",
      image: getProductBucketPublicUrl("bead-mix.jpg"),
    },
    {
      sku: "MAT-105",
      org_name: BRANCHES[2],
      name: "Palawan Freshwater Baroque Pearl Strands",
      category: "Pearls",
      stock: 22,
      reorder: 10,
      unit: "strands",
      supplier: "LuxePearl & Crystal Palawan",
      status: "Sufficient",
      audited: "Dec 10, 2026 · Cost ₱290.00",
      image: getProductBucketPublicUrl("pearl-choker.jpg"),
    },
    {
      sku: "MAT-106",
      org_name: BRANCHES[2],
      name: "Natural Rose Quartz 6mm Gemstone Beads",
      category: "Crystals",
      stock: 5,
      reorder: 10,
      unit: "strands",
      supplier: "LuxePearl & Crystal Palawan",
      status: "Low Stock",
      audited: "Dec 10, 2026 · Cost ₱310.00",
      image: getProductBucketPublicUrl("pink-bracelet.jpg"),
    },
    {
      sku: "MAT-107",
      org_name: BRANCHES[1],
      name: "Pastel Acrylic Flower & Letter Beads",
      category: "Acrylic Beads",
      stock: 46,
      reorder: 12,
      unit: "packs",
      supplier: "PolyPastel Studio Imports",
      status: "Sufficient",
      audited: "Dec 10, 2026 · Cost ₱85.00",
      image: getProductBucketPublicUrl("letter-kit.jpg"),
    },
    {
      sku: "MAT-108",
      org_name: BRANCHES[0],
      name: "18K Gold-Plated Lobster Clasps & Crimp Findings",
      category: "Hardware & Findings",
      stock: 72,
      reorder: 20,
      unit: "sets",
      supplier: "Manila Miyuki & Glass Bead Co.",
      status: "Sufficient",
      audited: "Dec 10, 2026 · Cost ₱95.00",
      image: getProductBucketPublicUrl("sunburst-necklace.jpg"),
    },
    {
      sku: "MAT-109",
      org_name: BRANCHES[1],
      name: "Crystal Stretch Elastic Beading Cord (0.8mm)",
      category: "Cords & Wire",
      stock: 38,
      reorder: 10,
      unit: "spools",
      supplier: "Manila Miyuki & Glass Bead Co.",
      status: "Sufficient",
      audited: "Dec 10, 2026 · Cost ₱55.00",
      image: getProductBucketPublicUrl("bead-drawer.jpg"),
    },
    {
      sku: "MAT-110",
      org_name: BRANCHES[0],
      name: "Satin Acrylic Clay Glaze & UV Resin Sealer",
      category: "Paints & Sealers",
      stock: 19,
      reorder: 10,
      unit: "bottles",
      supplier: "TerraCraft Clay & Kiln Supplies PH",
      status: "Sufficient",
      audited: "Dec 10, 2026 · Cost ₱175.00",
      image: getProductBucketPublicUrl("charm-box.jpg"),
    },
    {
      sku: "MAT-111",
      org_name: BRANCHES[1],
      name: "Precision Clay Sculpting & Beading Pliers Kit",
      category: "Studio Tools",
      stock: 15,
      reorder: 10,
      unit: "kits",
      supplier: "PolyPastel Studio Imports",
      status: "Sufficient",
      audited: "Dec 10, 2026 · Cost ₱240.00",
      image: getProductBucketPublicUrl("bead-drawer.jpg"),
    },
    {
      sku: "MAT-112",
      org_name: BRANCHES[2],
      name: "Blush Pink Organza Pouches & Foil Care Cards",
      category: "Packaging",
      stock: 88,
      reorder: 25,
      unit: "packs",
      supplier: "BloomPack Eco Studio Packaging",
      status: "Sufficient",
      audited: "Dec 10, 2026 · Cost ₱65.00",
      image: getProductBucketPublicUrl("pink-bracelet.jpg"),
    },
  ]

  // Remove old placeholder material MAT-2013
  await supabase.from("materials").delete().eq("sku", "MAT-2013")

  for (const mat of rawMaterialsSeed) {
    const { data: existingMat } = await supabase
      .from("materials")
      .select("id")
      .eq("sku", mat.sku)
      .maybeSingle()
    if (existingMat) {
      await supabase.from("materials").update(mat).eq("id", existingMat.id)
    } else {
      await supabase.from("materials").insert(mat)
    }
  }

  console.log("4. Enriching Finished Products with Clay/Bead Specs & Branches...")
  const { data: existingProds } = await supabase
    .from("products")
    .select("*")
    .order("id", { ascending: true })

  const prodEnrichments = [
    {
      org_name: BRANCHES[0],
      material_type: "Japanese Glass Seed Beads",
      size_dimensions: "120g Curated Pack (4mm–8mm)",
      color_design: "Sakura Blush & Cream",
      raw_material_sku: "MAT-104",
    },
    {
      org_name: BRANCHES[1],
      material_type: "Pastel Acrylic & Resin Beads",
      size_dimensions: "24-Grid Alphabet Box",
      color_design: "Cherry Pop Multi-Pastel",
      raw_material_sku: "MAT-107",
    },
    {
      org_name: BRANCHES[1],
      material_type: "Pastel Acrylic & Resin Beads",
      size_dimensions: "150g Picnic Mix",
      color_design: "Buttercream, Mint & Lilac",
      raw_material_sku: "MAT-107",
    },
    {
      org_name: BRANCHES[0],
      material_type: "Polymer Clay (Hand-Sculpted)",
      size_dimensions: "18-Grid Drawer Organizer",
      color_design: "Rainbow Sorbet Clay & Resin",
      raw_material_sku: "MAT-102",
      stock_override: 5,
      reorder_override: 10,
    },
    {
      org_name: BRANCHES[2],
      material_type: "Rose Quartz & Natural Crystal",
      size_dimensions: "16.5cm Standard Wrist",
      color_design: "Rose Quartz & 18K Gold Clasp",
      raw_material_sku: "MAT-106",
    },
    {
      org_name: BRANCHES[2],
      material_type: "Freshwater Pearl",
      size_dimensions: "40cm Collar Choker",
      color_design: "Lustrous Ivory Pearl & Gold",
      raw_material_sku: "MAT-105",
      stock_override: 6,
      reorder_override: 10,
    },
    {
      org_name: BRANCHES[0],
      material_type: "Japanese Glass Seed Beads",
      size_dimensions: "42cm Layered Chain",
      color_design: "Sunburst Amber & Blush Pink",
      raw_material_sku: "MAT-104",
    },
    {
      org_name: BRANCHES[1],
      material_type: "Polymer Clay (Hand-Sculpted)",
      size_dimensions: "3.5cm Swivel Clasp Charm",
      color_design: "Strawberry Milk Clay",
      raw_material_sku: "MAT-102",
    },
    {
      org_name: BRANCHES[2],
      material_type: "Freshwater Pearl",
      size_dimensions: "16.5cm Beaded Cuff",
      color_design: "Cloud Nine Pearl & Blush",
      raw_material_sku: "MAT-105",
    },
    {
      org_name: BRANCHES[0],
      material_type: "Terracotta Clay (Artisan Fired)",
      size_dimensions: "4cm Hand-Carved Charm",
      color_design: "Warm Terracotta & Gold Leaf",
      raw_material_sku: "MAT-101",
    },
    {
      org_name: BRANCHES[1],
      material_type: "Air-Dry Clay (Matte Pastel)",
      size_dimensions: "18-Piece Starter Kit",
      color_design: "Pastel Macaron Palette",
      raw_material_sku: "MAT-103",
    },
    {
      org_name: BRANCHES[2],
      material_type: "Rose Quartz & Natural Crystal",
      size_dimensions: "42cm Pendant Necklace",
      color_design: "Blush Crystal & Pearl Drop",
      raw_material_sku: "MAT-106",
    },
    {
      org_name: BRANCHES[0],
      material_type: "Polymer Clay (Hand-Sculpted)",
      size_dimensions: "16.5cm Charm Bracelet",
      color_design: "Petal Pink & Daisy White",
      raw_material_sku: "MAT-102",
    },
  ]

  for (let i = 0; i < (existingProds || []).length; i++) {
    const p = existingProds[i]
    const cfg = prodEnrichments[i % prodEnrichments.length]
    const cleanDesc = String(p.description || "")
      .replace(/^\[\[SPEC:[\s\S]*?\]\]\n?/, "")
      .trim() ||
      `Handcrafted ${p.category.toLowerCase()} made with ${cfg.material_type.toLowerCase()}. Customizable bead & clay material options available.`
    const price = Number(p.price || 185)
    const cost = +(price * 0.44).toFixed(2)
    const nextStock =
      cfg.stock_override !== undefined ? cfg.stock_override : Number(p.stock)
    const nextReorder = Math.max(
      10,
      cfg.reorder_override !== undefined
        ? cfg.reorder_override
        : Number(p.reorder_level || 10),
    )

    await supabase
      .from("products")
      .update({
        org_name: cfg.org_name,
        cost,
        retail: price,
        stock: nextStock,
        reorder_level: nextReorder,
        min_stock: nextReorder,
        description: composeSpec(cleanDesc, {
          material_type: cfg.material_type,
          size_dimensions: cfg.size_dimensions,
          color_design: cfg.color_design,
          customizable: true,
          raw_material_sku: cfg.raw_material_sku,
        }),
      })
      .eq("id", p.id)
  }

  // Add 3 dedicated Clay & Pearl Artisan Products if not yet present
  const newClayProducts = [
    {
      sku: "ML-CL-014",
      name: "Terracotta Blossom Clay Pendant",
      category: "Necklaces",
      org_name: BRANCHES[0],
      price: 340,
      retail: 340,
      cost: 145,
      stock: 4,
      reorder_level: 10,
      min_stock: 10,
      image: getProductBucketPublicUrl("sunburst-necklace.jpg"),
      badge: "Artisan Clay",
      status: "Active",
      description: composeSpec(
        "Hand-sculpted artisan terracotta clay floral pendant strung on glass seed beads with an 18K gold-plated clasp.",
        {
          material_type: "Terracotta Clay (Artisan Fired)",
          size_dimensions: "42cm Pendant + 3cm Medallion",
          color_design: "Warm Terracotta & Blush Gold",
          customizable: true,
          raw_material_sku: "MAT-101",
        },
      ),
    },
    {
      sku: "ML-CL-015",
      name: "Polymer Clay Daisy Bag Charm",
      category: "Charms",
      org_name: BRANCHES[1],
      price: 235,
      retail: 235,
      cost: 98,
      stock: 24,
      reorder_level: 10,
      min_stock: 10,
      image: getProductBucketPublicUrl("charm-box.jpg"),
      badge: "Customizable",
      status: "Active",
      description: composeSpec(
        "Playful pastel polymer clay daisy charm paired with freshwater pearl accents and gold key clasp.",
        {
          material_type: "Polymer Clay (Hand-Sculpted)",
          size_dimensions: "4.5cm Key & Bag Charm",
          color_design: "Pastel Daisy Pink & Ivory",
          customizable: true,
          raw_material_sku: "MAT-102",
        },
      ),
    },
    {
      sku: "ML-CL-016",
      name: "Air-Dry Clay Trinket Dish & Bead Kit",
      category: "DIY Kits",
      org_name: BRANCHES[2],
      price: 495,
      retail: 495,
      cost: 215,
      stock: 16,
      reorder_level: 10,
      min_stock: 10,
      image: getProductBucketPublicUrl("bead-drawer.jpg"),
      badge: "Bestseller",
      status: "Active",
      description: composeSpec(
        "Complete DIY air-dry pastel clay trinket dish & bead inlay craft kit with satin glaze and sculpting tools.",
        {
          material_type: "Air-Dry Clay (Matte Pastel)",
          size_dimensions: "11cm Dish + 80g Bead Pack",
          color_design: "Blush Rose, Cream & Lilac",
          customizable: true,
          raw_material_sku: "MAT-103",
        },
      ),
    },
  ]

  for (const np of newClayProducts) {
    const { data: ex } = await supabase
      .from("products")
      .select("id")
      .eq("sku", np.sku)
      .maybeSingle()
    if (!ex) {
      await supabase.from("products").insert(np)
    }
  }

  const { data: allProducts } = await supabase
    .from("products")
    .select("*")
    .order("id", { ascending: true })

  console.log(`   Products ready: ${allProducts?.length || 0}`)

  console.log("5. Seeding 2023–2026 Historical Successful Transactions (with 12% VAT & Custom Materials)...")
  // First check if historical 2023-2025 orders already exist
  const { data: existingOrders } = await supabase
    .from("orders")
    .select("id, order_number, placed_at, subtotal, shipping_fee, total, admin_notes, order_status")

  const has2023 = (existingOrders || []).some(
    (o) => new Date(o.placed_at).getFullYear() === 2023,
  )

  // Ensure existing orders have clean 12% VAT metadata
  for (const eo of existingOrders || []) {
    if (!String(eo.admin_notes || "").includes("[[META:")) {
      const sub = Number(eo.subtotal || 0)
      const ship = Number(eo.shipping_fee || 0)
      const vat = +(sub * VAT_RATE).toFixed(2)
      const tot = +(sub + vat + ship).toFixed(2)
      const cancelMatch = /^\[\[CANCEL_REASON:([\s\S]*?)\]\]\n?/.exec(
        String(eo.admin_notes || ""),
      )
      const cancelReason = cancelMatch ? cancelMatch[1].trim() : ""
      const cleanNotes = cancelMatch
        ? String(eo.admin_notes || "").slice(cancelMatch[0].length).trim()
        : String(eo.admin_notes || "").trim()

      await supabase
        .from("orders")
        .update({
          total: tot,
          admin_notes: composeOrderMetaNotes(cleanNotes, cancelReason, {
            vat_rate: 12,
            vat_amount: vat,
            org_name: BRANCHES[eo.id % BRANCHES.length],
          }),
        })
        .eq("id", eo.id)
    }
  }

  if (!has2023 && allCustomers?.length && allProducts?.length) {
    const customChoices = [
      { mat: "Japanese Glass Seed Beads", delta: 0, size: "16.5cm Standard", color: "Sakura Blush" },
      { mat: "Polymer Clay (Hand-Sculpted)", delta: 25, size: "16.5cm Standard", color: "Pastel Daisy" },
      { mat: "Terracotta Clay (Artisan Fired)", delta: 30, size: "42cm Standard", color: "Warm Terracotta" },
      { mat: "Air-Dry Clay (Matte Pastel)", delta: 20, size: "Standard Kit", color: "Lavender Cream" },
      { mat: "Freshwater Pearl", delta: 65, size: "40cm Choker", color: "Ivory Gold" },
      { mat: "Rose Quartz & Natural Crystal", delta: 80, size: "16.5cm Standard", color: "Blush Crystal" },
      { mat: "Pastel Acrylic & Resin Beads", delta: 0, size: "Standard Pack", color: "Cherry Pastel" },
    ]
    const paymentMethods = ["GCash", "Bank transfer", "Cash on delivery"]
    const banks = ["BDO", "BPI", "UnionBank", "Metrobank"]
    const couriers = [
      { name: "SPX Express", fee: 85, prefix: "SPXPH" },
      { name: "J&T Express", fee: 95, prefix: "JT-" },
      { name: "LBC Express", fee: 120, prefix: "LBC-" },
      { name: "Store pickup", fee: 0, prefix: "ML-PICKUP-" },
    ]

    // 60 historical dates spanning 2023, 2024, 2025, and 2026
    const schedule = [
      // 2023 (14 successful transactions)
      "2023-01-18T10:15:00Z", "2023-02-12T14:20:00Z", "2023-03-09T11:05:00Z",
      "2023-04-21T16:30:00Z", "2023-05-14T09:45:00Z", "2023-06-25T13:10:00Z",
      "2023-07-19T15:50:00Z", "2023-08-11T10:40:00Z", "2023-09-16T17:05:00Z",
      "2023-10-08T12:25:00Z", "2023-10-29T14:55:00Z", "2023-11-18T11:30:00Z",
      "2023-12-06T16:15:00Z", "2023-12-21T18:00:00Z",
      // 2024 (15 successful transactions)
      "2024-01-15T09:20:00Z", "2024-02-11T13:45:00Z", "2024-03-05T15:10:00Z",
      "2024-03-27T11:40:00Z", "2024-04-19T16:00:00Z", "2024-05-12T10:30:00Z",
      "2024-06-18T14:20:00Z", "2024-07-09T12:15:00Z", "2024-08-14T17:30:00Z",
      "2024-09-07T11:50:00Z", "2024-09-28T15:05:00Z", "2024-10-20T13:35:00Z",
      "2024-11-11T09:55:00Z", "2024-12-03T16:40:00Z", "2024-12-19T14:10:00Z",
      // 2025 (17 successful transactions)
      "2025-01-12T10:00:00Z", "2025-02-08T14:35:00Z", "2025-02-24T16:20:00Z",
      "2025-03-15T11:10:00Z", "2025-04-06T13:50:00Z", "2025-05-03T09:40:00Z",
      "2025-05-25T15:25:00Z", "2025-06-17T12:05:00Z", "2025-07-13T17:15:00Z",
      "2025-08-09T10:50:00Z", "2025-08-30T14:45:00Z", "2025-09-21T11:30:00Z",
      "2025-10-11T16:10:00Z", "2025-11-02T13:20:00Z", "2025-11-22T15:40:00Z",
      "2025-12-09T10:25:00Z", "2025-12-23T17:50:00Z",
      // 2026 (14 transactions: 12 Completed + 2 Shipped/Processing)
      "2026-01-14T11:15:00Z", "2026-02-10T15:30:00Z", "2026-03-08T10:45:00Z",
      "2026-04-12T14:00:00Z", "2026-05-09T16:20:00Z", "2026-06-15T12:40:00Z",
      "2026-07-19T09:50:00Z", "2026-08-16T13:15:00Z", "2026-09-12T17:05:00Z",
      "2026-10-05T11:35:00Z", "2026-10-26T15:55:00Z", "2026-11-14T14:25:00Z",
      "2026-11-28T10:10:00Z", "2026-12-07T16:45:00Z",
    ]

    let seededCount = 0
    for (let idx = 0; idx < schedule.length; idx++) {
      const isoDate = schedule[idx]
      const year = isoDate.slice(0, 4)
      const cust = allCustomers[idx % allCustomers.length]
      const branch = BRANCHES[idx % BRANCHES.length]
      const courier = couriers[idx % couriers.length]
      const payMethod = paymentMethods[idx % paymentMethods.length]
      const bank = payMethod === "Bank transfer" ? banks[idx % banks.length] : ""

      const itemCount = (idx % 3) + 1
      const chosenItems = []
      let subtotal = 0

      for (let k = 0; k < itemCount; k++) {
        const prod = allProducts[(idx * 2 + k) % allProducts.length]
        const custom = customChoices[(idx + k) % customChoices.length]
        const qty = ((idx + k) % 2) + 1
        const unitPrice = +(Number(prod.price) + custom.delta).toFixed(2)
        const lineTotal = +(unitPrice * qty).toFixed(2)
        subtotal = +(subtotal + lineTotal).toFixed(2)
        chosenItems.push({
          product_id: prod.id,
          product_name: `${prod.name} [Material: ${custom.mat} · ${custom.size} · ${custom.color}]`,
          product_image: prod.image,
          unit_price: unitPrice,
          quantity: qty,
          line_total: lineTotal,
          category: prod.category,
        })
      }

      const vatAmount = +(subtotal * VAT_RATE).toFixed(2)
      const shippingFee = subtotal >= 1000 ? 0 : courier.fee
      const total = +(subtotal + vatAmount + shippingFee).toFixed(2)

      const orderNumber = `ML-${year.slice(2)}${String(idx + 101).padStart(3, "0")}-${String(200 + idx)}`
      const trkDigits = `${year}${String(idx + 11).padStart(4, "0")}88`
      const trackingNumber =
        courier.name === "J&T Express"
          ? `JT-${trkDigits}PH`
          : `${courier.prefix}${trkDigits}`

      const isRecentActive = idx >= schedule.length - 2
      const orderStatus = isRecentActive
        ? idx === schedule.length - 1
          ? "Shipped"
          : "Completed"
        : "Completed"
      const paymentStatus = "Paid"
      const paymentRef =
        payMethod === "GCash"
          ? `GC-${year}${810020 + idx}`
          : payMethod === "Bank transfer"
            ? `${bank}-${year}-${44010 + idx}`
            : ""

      const addr =
        courier.name === "Store pickup"
          ? `Pickup at ${branch}`
          : [cust.street, cust.barangay, cust.city, cust.province, cust.postal_code]
              .filter(Boolean)
              .join(", ") || "Pasig City, Metro Manila"

      const storedNotes = composeOrderMetaNotes(
        `Verified ${year} studio transaction (${branch}).`,
        "",
        {
          vat_rate: 12,
          vat_amount: vatAmount,
          org_name: branch,
        },
      )

      const { data: insertedOrder, error: ordErr } = await supabase
        .from("orders")
        .insert({
          order_number: orderNumber,
          user_id: cust.id,
          customer_name: cust.name,
          customer_email: cust.email,
          customer_phone: cust.phone || "09171234567",
          shipping_method: courier.name,
          shipping_address: addr,
          account_address: addr,
          delivery_notes: cust.landmark || "",
          customer_id_info:
            cust.id_type && cust.id_number
              ? `${cust.id_type}: ${cust.id_number}`
              : "",
          payment_method: payMethod,
          bank_name: bank,
          payment_reference: paymentRef,
          payment_proof: "",
          payment_status: paymentStatus,
          order_status: orderStatus,
          tracking_number: trackingNumber,
          admin_notes: storedNotes,
          subtotal,
          shipping_fee: shippingFee,
          total,
          placed_at: isoDate,
          updated_at: isoDate,
        })
        .select("*")
        .single()

      if (ordErr) {
        console.error("Order seed error:", ordErr.message)
        continue
      }

      await supabase.from("order_items").insert(
        chosenItems.map((ci) => ({
          order_id: insertedOrder.id,
          product_id: ci.product_id,
          product_name: ci.product_name,
          product_image: ci.product_image,
          unit_price: ci.unit_price,
          quantity: ci.quantity,
          line_total: ci.line_total,
        })),
      )

      // Mirror into `transactions` table as well
      await supabase.from("transactions").insert({
        invoice_no: orderNumber,
        org_name: branch,
        customer_name: cust.name,
        product_summary: chosenItems
          .map((i) => `${i.quantity}x ${i.product_name}`)
          .join(", ")
          .slice(0, 240),
        division: chosenItems[0].category,
        tx_date: isoDate.slice(0, 10),
        items_count: chosenItems.reduce((s, i) => s + i.quantity, 0),
        subtotal,
        tax_rate: 12,
        tax_amount: vatAmount,
        amount: total,
        payment_method: payMethod,
        status: orderStatus,
        created_at: isoDate,
        updated_at: isoDate,
      })

      seededCount++
    }
    console.log(`   Seeded ${seededCount} historical 2023–2026 orders & transactions!`)
  } else {
    console.log("   2023–2026 historical transactions already present.")
  }

  // Final verification counts by year
  const { data: verifyOrders } = await supabase
    .from("orders")
    .select("placed_at, order_status, total")
  const byYear = {}
  for (const o of verifyOrders || []) {
    if (o.order_status === "Cancelled") continue
    const y = new Date(o.placed_at).getFullYear()
    byYear[y] = byYear[y] || { count: 0, revenue: 0 }
    byYear[y].count++
    byYear[y].revenue = +(byYear[y].revenue + Number(o.total)).toFixed(2)
  }
  console.log("Active Revenue & Successful Orders by Year (2023-2026):", byYear)
}

run().catch((err) => {
  console.error("Seed script failed:", err)
  process.exit(1)
})
