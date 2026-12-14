import { isCompletedSale } from "../src/sales.js"
import "dotenv/config"
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import express from "express"
import cors from "cors"
import { supabase, isSupabaseConfigured } from "./supabase.js"
import { hashPassword, signToken, verifyPassword, verifyToken } from "./auth.js"
import { DELIVERY_STAGES, getDeliveryProgress, withDeliveryProgress, orderStatusForDelivery } from "./delivery.js"
import { createTransactionSync, expectedOrderStatus } from "./transaction-sync.js"
import { findLinkedMaterial } from "./material-match.js"
import { calculateOrderPricing } from "../src/pricing.js"
import {
  ensureProductBucket,
  getProductBucketPublicUrl,
  listProductBucketImages,
  resolveBucketImageUrl,
  uploadDataUrlToProductBucket,
  verifyStoredProductImage,
} from "./storage.js"

if (!isSupabaseConfigured || !supabase) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env. Please configure .env first.",
  )
  process.exit(1)
}

const app = express()
const PORT = Number(process.env.PORT || 3001)
const transactionSync = createTransactionSync(supabase)

app.use(cors())
app.use(express.json({ limit: "12mb" }))
// Announce successful database writes so every open admin/customer view refreshes.
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store")
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
    /^\/(products|materials|suppliers|orders|admin\/users|auth\/profile|auth\/register)(\/|$)/.test(req.path)) {
    res.on("finish", () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        broadcastLiveStock({ id: `evt-${crypto.randomUUID()}`, type: "restocked", message: "Studio records updated.", productIds: [], timestamp: new Date().toISOString() })
      }
    })
  }
  next()
})

ensureProductBucket().catch((err) => {
  console.warn("Product storage bucket check warning:", err.message)
})

export const STUDIO_BRANCHES = ["Bead Charms"]

const VAT_RATE = 0.12

const SHIPPING_FEES = {
  "Store pickup": 0,
  "SPX Express": 85,
  "J&T Express": 95,
  "LBC Express": 120,
}

const MATERIAL_PRICE_DELTAS = {
  Glass: 0,
  "Plastic & Acrylic": 0,
  Acrylic: 0,
  Plastic: 0,
  Wood: 15,
  Woods: 15,
  Recycled: 20,
  Metal: 45,
  "Natural & Organic": 65,
  "Natural Organic": 65,
}

function normalizeMaterialLabel(raw = "") {
  const s = String(raw || "").trim()
  if (!s) return ""
  if (s === "Woods") return "Wood"
  if (s === "Natural Organic") return "Natural & Organic"
  if (s === "Acrylic" || s === "Plastic") return "Plastic & Acrylic"
  if (s in MATERIAL_PRICE_DELTAS) return s
  const low = s.toLowerCase()
  if (low.includes("recycl") || low.includes("sea-glass")) return "Recycled"
  if (low.includes("glass")) return "Glass"
  if (
    low.includes("coconut") ||
    low.includes("bamboo") ||
    low.includes("natural seed") ||
    low.includes("seed & bamboo")
  )
    return "Natural & Organic"
  if (low.includes("wood") || low.includes("cocoa") || low.includes("acacia"))
    return "Wood"
  if (
    low.includes("plastic") ||
    low.includes("acrylic") ||
    low.includes("pastel") ||
    low.includes("letter") ||
    low.includes("resin")
  )
    return "Plastic & Acrylic"
  if (low.includes("recycl") || low.includes("sea-glass")) return "Recycled"
  if (low.includes("metal") || low.includes("gold") || low.includes("alloy"))
    return "Metal"
  if (
    low.includes("natural") ||
    low.includes("organic") ||
    low.includes("pearl") ||
    low.includes("shell") ||
    low.includes("quartz") ||
    low.includes("crystal")
  )
    return "Natural & Organic"
  return "Glass"
}

function normalizeOrgName() {
  return "Bead Charms"
}

// ============================================================================
// Suppliers Store (`public.suppliers` PostgreSQL Table + Storage Fallback)
// ============================================================================
const DATA_BUCKET = "minilikha-data"
const SUPPLIERS_OBJECT = "suppliers-v3.json"
const PRODUCT_SPECS_OBJECT = "product-specs.json"
const MATERIAL_BRANCHES_OBJECT = "material-branches.json"
let suppliersCache = null
let productSpecsCache = {}
let materialBranchesCache = {}
let dataBucketEnsured = false
let suppliersTableReady = false

const DEFAULT_SUPPLIERS = [
  {
    id: "11111111-1111-4111-8111-111111111001",
    code: "SUP-001",
    name: "Manila Miyuki & Glass Bead Co.",
    contact_person: "Clarisse Tan",
    email: "orders@manilabeadco.ph",
    phone: "(0917) 820-4411",
    address: "418 Villalobos St., Quiapo Craft District, Manila",
    platform_link: "https://www.manilabeadco.ph",
    material_focus:
      "Japanese Glass Seed Beads, 18K Gold Lobster Clasps, Elastic Cord",
    materials_supplied:
      "Japanese Glass Seed Beads, 18K Gold Lobster Clasps, Elastic Cord",
    payment_terms: "Bank Transfer / GCash / COD",
    org_name: "MiniLikha Main Studio (QC)",
    lead_time_days: 3,
    status: "Active",
    notes:
      "Primary wholesale supplier for Miyuki 11/0 & 8/0 glass seed beads and gold-plated findings.",
    created_at: "2023-01-15T08:00:00.000Z",
    updated_at: "2026-12-12T06:16:00.000Z",
  },
  {
    id: "11111111-1111-4111-8111-111111111002",
    code: "SUP-002",
    name: "EcoTimber & Recycled Bead Crafts PH",
    contact_person: "Marco Villanueva",
    email: "supply@ecotimberbeads.ph",
    phone: "(0918) 933-1024",
    address: "82 Shoe Ave., Sta. Elena, Marikina City",
    platform_link: "https://www.ecotimberbeads.ph",
    material_focus:
      "Woods (Carved Acacia & Coconut Beads), Recycled Sea-Glass & Upcycled Beads",
    materials_supplied:
      "Woods (Carved Acacia & Coconut Beads), Recycled Sea-Glass & Upcycled Beads",
    payment_terms: "Bank Transfer / GCash (50% deposit on bulk wood & recycled lots)",
    org_name: "MiniLikha Main Studio (QC)",
    lead_time_days: 4,
    status: "Active",
    notes:
      "Sustainably carved Philippine wood beads and frosted recycled sea-glass beads.",
    created_at: "2023-02-10T08:00:00.000Z",
    updated_at: "2026-12-12T06:35:00.000Z",
  },
  {
    id: "11111111-1111-4111-8111-111111111003",
    code: "SUP-003",
    name: "PolyPastel Studio Imports",
    contact_person: "Hannah Soriano",
    email: "hello@polypastel.ph",
    phone: "(0917) 554-0982",
    address: "29 East Capitol Drive, Kapitolyo, Pasig City",
    platform_link: "https://www.polypastel.ph",
    material_focus:
      "Acrylic Flower Beads, Lightweight Plastic Alphabet & Pony Beads",
    materials_supplied:
      "Acrylic Flower Beads, Lightweight Plastic Alphabet & Pony Beads",
    payment_terms: "GCash / Bank Transfer / COD",
    org_name: "MiniLikha Pasig Craft Hub",
    lead_time_days: 2,
    status: "Active",
    notes:
      "Supplies glossy acrylic flower beads and lightweight plastic pony & letter beads.",
    created_at: "2023-04-05T08:00:00.000Z",
    updated_at: "2026-12-12T06:35:00.000Z",
  },
  {
    id: "11111111-1111-4111-8111-111111111004",
    code: "SUP-004",
    name: "Tintin Bazar",
    contact_person: "Wholesale Sales & RFQ Desk",
    email: "sales@tintinbazar.com",
    phone: "(0917) 192-2329",
    address: "704 Sto. Cristo St., San Nicolas, Manila",
    platform_link: "https://www.tintinbazar.com",
    material_focus:
      "Craft Glue, Jewelry Adhesives, Beading Cord & Studio Findings",
    materials_supplied:
      "Craft Glue, Jewelry Adhesives, Beading Cord & Studio Findings",
    payment_terms:
      "Bank Transfer / GCash / Cash upon pickup or prior to provincial shipping",
    org_name: "MiniLikha Main Studio (QC)",
    lead_time_days: 6,
    status: "Active",
    notes:
      "San Nicolas wholesale craft adhesive, cord, and beadwork hardware supplier.",
    created_at: "2023-05-18T08:00:00.000Z",
    updated_at: "2026-12-12T06:16:00.000Z",
  },
  {
    id: "11111111-1111-4111-8111-111111111005",
    code: "SUP-005",
    name: "BloomPack Eco Studio Packaging",
    contact_person: "Jerome Bautista",
    email: "sales@bloompack.ph",
    phone: "(0917) 309-8821",
    address: "145 P. Tuazon Blvd., Cubao, Quezon City",
    platform_link: "https://www.bloompack.ph",
    material_focus:
      "Blush Organza Pouches, Glassine Bags, Foil Care Cards & Velvet Boxes",
    materials_supplied:
      "Blush Organza Pouches, Glassine Bags, Foil Care Cards & Velvet Boxes",
    payment_terms: "GCash / Bank Transfer (Net 15 for studio orders)",
    org_name: "MiniLikha Makati Pop-Up",
    lead_time_days: 3,
    status: "Active",
    notes:
      "Custom pink glassine, velvet gift boxes, and organza pouches for MiniLikha retail orders.",
    created_at: "2024-01-12T08:00:00.000Z",
    updated_at: "2026-12-12T06:16:00.000Z",
  },
  {
    id: "ee01aa5c-0d5b-47e4-a621-733643b457a8",
    code: "SUP-006",
    name: "SparkleCharm Craft Findings",
    contact_person: "Alyssa Bautista",
    email: "accessories.supplier@minilikha.ph",
    phone: "(0919) 642-1180",
    address: "Poblacion District, Davao City",
    platform_link: "https://sparklecharm.minilikha.ph",
    material_focus:
      "Glitter, Keychains, Decorative Accessories & Swivel Clasps",
    materials_supplied:
      "Glitter, Keychains, Decorative Accessories & Swivel Clasps",
    payment_terms: "GCash / COD",
    org_name: "MiniLikha Pasig Craft Hub",
    lead_time_days: 2,
    status: "Active",
    notes:
      "Keychain clasps, glitter resin charms, and decorative beadwork findings.",
    created_at: "2024-03-09T08:00:00.000Z",
    updated_at: "2026-12-12T06:16:00.000Z",
  },
  {
    id: "11111111-1111-4111-8111-111111111007",
    code: "SUP-007",
    name: "LuxePearl & Crystal Palawan",
    contact_person: "Patricia Mendoza",
    email: "wholesale@luxepearl.ph",
    phone: "(0920) 811-4590",
    address: "Rizal Ave., Puerto Princesa / Makati Showroom",
    platform_link: "https://www.luxepearl.ph",
    material_focus:
      "Freshwater Baroque Pearls, Natural Rose Quartz & Crystal Gemstone Beads",
    materials_supplied:
      "Freshwater Baroque Pearls, Natural Rose Quartz & Crystal Gemstone Beads",
    payment_terms: "Bank Transfer (BPI / BDO) / GCash",
    org_name: "MiniLikha Makati Pop-Up",
    lead_time_days: 5,
    status: "Active",
    notes:
      "Ethically sourced Palawan freshwater pearls and natural 6mm rose quartz gemstone strands.",
    created_at: "2023-06-20T08:00:00.000Z",
    updated_at: "2026-12-12T06:16:00.000Z",
  },
]

function normalizeSupplierRow(row) {
  const focus = String(
    row.material_focus || row.materials_supplied || "",
  ).trim()
  return {
    id: String(row.id),
    code: String(row.code || row.supplier_code || "").trim(),
    name: String(row.name || "").trim(),
    contact_person: String(row.contact_person || "").trim(),
    email: String(row.email || "").trim(),
    phone: String(row.phone || "").trim(),
    address: String(row.address || "").trim(),
    platform_link: String(row.platform_link || row.website || "").trim(),
    material_focus: focus,
    materials_supplied: focus,
    payment_terms: String(
      row.payment_terms || "GCash / Bank Transfer / COD",
    ).trim(),
    org_name: normalizeOrgName(row.org_name),
    lead_time_days: Math.max(
      1,
      Number(row.lead_time_days ?? row.lead_time ?? 3),
    ),
    status: row.status === "On Hold" ? "On Hold" : "Active",
    notes: String(row.notes || "").trim(),
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || row.created_at || new Date().toISOString(),
  }
}

async function isSuppliersTableReady() {
  if (suppliersTableReady) return true
  const { error } = await supabase.from("suppliers").select("id").limit(1)
  if (!error) {
    suppliersTableReady = true
    return true
  }
  return false
}

async function ensureDataBucket() {
  if (dataBucketEnsured) return
  const { data: buckets } = await supabase.storage.listBuckets()
  const exists = (buckets || []).some((b) => b.name === DATA_BUCKET)
  if (!exists) {
    await supabase.storage.createBucket(DATA_BUCKET, { public: false })
  }
  dataBucketEnsured = true
}

async function loadSuppliers() {
  if (await isSuppliersTableReady()) {
    const { data, error } = await supabase
      .from("suppliers")
      .select("*")
      .order("code", { ascending: true })
    if (error) throw error
    return (data || []).map(normalizeSupplierRow)
  }

  if (suppliersCache) return suppliersCache
  try {
    await ensureDataBucket()
    const { data, error } = await supabase.storage
      .from(DATA_BUCKET)
      .download(SUPPLIERS_OBJECT)
    if (!error && data) {
      const text = await data.text()
      const parsed = JSON.parse(text)
      if (Array.isArray(parsed) && parsed.length > 0) {
        suppliersCache = parsed.map(normalizeSupplierRow)
        return suppliersCache
      }
    }
  } catch {
    // initialize default suppliers below
  }
  suppliersCache = DEFAULT_SUPPLIERS.map(normalizeSupplierRow)
  await saveSuppliers(suppliersCache)
  return suppliersCache
}

async function saveSuppliers(list) {
  const nextSuppliers = list.map(normalizeSupplierRow)
    await ensureDataBucket()
    const buf = Buffer.from(JSON.stringify(nextSuppliers, null, 2), "utf8")
    const { error } = await supabase.storage.from(DATA_BUCKET).upload(SUPPLIERS_OBJECT, buf, {
      contentType: "application/json",
      upsert: true,
    })
    if (error) throw error
    suppliersCache = nextSuppliers
}

async function loadMetadataMaps() {
  try {
    await ensureDataBucket()
    const [pRes, mRes] = await Promise.all([
      supabase.storage.from(DATA_BUCKET).download(PRODUCT_SPECS_OBJECT),
      supabase.storage.from(DATA_BUCKET).download(MATERIAL_BRANCHES_OBJECT),
    ])
    if (!pRes.error && pRes.data) {
      productSpecsCache = JSON.parse(await pRes.data.text()) || {}
    }
    if (!mRes.error && mRes.data) {
      materialBranchesCache = JSON.parse(await mRes.data.text()) || {}
    }
  } catch {
    // defaults applied dynamically
  }
}

async function saveProductSpecsMap() {
    await ensureDataBucket()
    const buf = Buffer.from(JSON.stringify(productSpecsCache, null, 2), "utf8")
    const { error } = await supabase.storage.from(DATA_BUCKET).upload(PRODUCT_SPECS_OBJECT, buf, {
      contentType: "application/json",
      upsert: true,
    })
    if (error) throw error
}

async function saveMaterialBranchesMap() {
    await ensureDataBucket()
    const buf = Buffer.from(
      JSON.stringify(materialBranchesCache, null, 2),
      "utf8",
    )
    const { error } = await supabase.storage
      .from(DATA_BUCKET)
      .upload(MATERIAL_BRANCHES_OBJECT, buf, {
        contentType: "application/json",
        upsert: true,
      })
    if (error) throw error
}

loadMetadataMaps()

// ============================================================================
// Live Stock Monitoring Hub (Active Customer Bags + Real-Time SSE Stream)
// ============================================================================
const ACTIVE_CART_TTL_MS = 5 * 60 * 1000
const activeCarts = new Map()
const stockEvents = []
const sseClients = new Set()

function pruneStaleCarts() {
  const cutoff = Date.now() - ACTIVE_CART_TTL_MS
  for (const [sid, entry] of activeCarts.entries()) {
    if (entry.updatedAt < cutoff) {
      activeCarts.delete(sid)
    }
  }
}

function summarizeActiveCarts() {
  pruneStaleCarts()
  const byProduct = new Map()
  for (const entry of activeCarts.values()) {
    for (const [rawId, rawQty] of Object.entries(entry.items || {})) {
      const pid = Number(rawId)
      const qty = Math.max(0, Math.floor(Number(rawQty) || 0))
      if (!pid || qty <= 0) continue
      if (!byProduct.has(pid)) {
        byProduct.set(pid, { qty: 0, buyers: new Set() })
      }
      const agg = byProduct.get(pid)
      agg.qty += qty
      agg.buyers.add(
        entry.stage === "checkout"
          ? `${entry.buyerName} (checking out)`
          : entry.buyerName,
      )
    }
  }
  return byProduct
}

function broadcastLiveStock(event) {
  if (event) {
    stockEvents.unshift(event)
    if (stockEvents.length > 15) stockEvents.length = 15
  }
  const payload = JSON.stringify({
    type: "stock_update",
    event: event || null,
    timestamp: new Date().toISOString(),
  })
  for (const client of sseClients) {
    try {
      client.write(`data: ${payload}\n\n`)
    } catch {
      sseClients.delete(client)
    }
  }
}

function generateTrackingNumber(shippingMethod) {
  const stamp = Date.now().toString().slice(-8)
  const rand = Math.floor(10 + Math.random() * 90)
  switch (shippingMethod) {
    case "SPX Express":
      return `SPXPH${stamp}${rand}`
    case "J&T Express":
      return `JT-${stamp}${rand}PH`
    case "LBC Express":
      return `LBC-${stamp}-${rand}`
    case "Store pickup":
      return `ML-PICKUP-${stamp.slice(-6)}${rand}`
    default:
      return `ML-TRK-${stamp}${rand}`
  }
}

// ============================================================================
// Structured Metadata Encoders (Zero-DDL Compatibility with Live Supabase)
// ============================================================================
const PRODUCT_SPEC_RE = /^\[\[SPEC:([\s\S]*?)\]\]\n?/
const ORDER_META_RE = /^\[\[META:([\s\S]*?)\]\]\n?/
const CANCEL_PREFIX_RE = /^\[\[CANCEL_REASON:([\s\S]*?)\]\]\n?/

function inferDefaultMaterial(category = "", name = "") {
  return normalizeMaterialLabel(`${category} ${name}`) || "Glass"
}

function inferDefaultSize(category = "") {
  switch (category) {
    case "Necklaces":
      return "42cm Standard Choker"
    case "Bracelets":
      return "16.5cm Standard Wrist"
    case "Charms":
      return "3.5cm Clasp Charm"
    default:
      return "120g Curated Pack"
  }
}

function extractProductSpec(row) {
  const rawDesc = String(row?.description || "")
  const match = PRODUCT_SPEC_RE.exec(rawDesc)
  let parsed = {}
  let cleanDesc = rawDesc
  if (match) {
    try {
      parsed = JSON.parse(match[1]) || {}
    } catch {
      parsed = {}
    }
    cleanDesc = rawDesc.slice(match[0].length).trim()
  }
  const stored = productSpecsCache[row?.id] || {}
  return {
    branch: "Bead Charms",
    description: cleanDesc,
    material_type: normalizeMaterialLabel(
      stored.material_type ||
        parsed.material_type ||
        inferDefaultMaterial(row?.category, `${row?.name} ${cleanDesc}`),
    ),
    size_dimensions:
      stored.size_dimensions ||
      parsed.size_dimensions ||
      inferDefaultSize(row?.category),
    color_design:
      stored.color_design || parsed.color_design || "Artisan Finish",
    customizable:
      stored.customizable !== undefined
        ? Boolean(stored.customizable)
        : parsed.customizable !== undefined
          ? Boolean(parsed.customizable)
          : true,
    raw_material_sku: stored.raw_material_sku || parsed.raw_material_sku || "",
  }
}

function composeProductDescription(cleanDesc, spec = {}) {
  const meta = {
    material_type: String(spec.material_type || "Japanese Glass Seed Beads").trim(),
    size_dimensions: String(spec.size_dimensions || "16.5cm Standard").trim(),
    color_design: String(spec.color_design || "Blush Pink & Gold").trim(),
    customizable:
      spec.customizable !== undefined ? Boolean(spec.customizable) : true,
    raw_material_sku: String(spec.raw_material_sku || "").trim(),
  }
  const desc = String(cleanDesc || "").trim()
  return desc
    ? `[[SPEC:${JSON.stringify(meta)}]]\n${desc}`
    : `[[SPEC:${JSON.stringify(meta)}]]`
}

function extractCancelAndNotes(row) {
  let rawNotes = String(row?.admin_notes || "")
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
  const embeddedReason = cancelMatch ? cancelMatch[1].trim() : ""
  const cleanNotes = cancelMatch
    ? rawNotes.slice(cancelMatch[0].length).trim()
    : rawNotes.trim()
  const cancelReason = String(
    row?.cancel_reason || embeddedReason || meta?.cancel_reason || "",
  ).trim()

  return {
    cancel_reason: cancelReason,
    admin_notes: cleanNotes,
    meta,
    is_cancelled_meta: Boolean(meta?.cancelled || cancelReason),
  }
}

function composeStoredAdminNotes(cleanNotes, cancelReason, meta = null) {
  const parts = []
  if (meta && typeof meta === "object" && Object.keys(meta).length > 0) {
    parts.push(`[[META:${JSON.stringify(meta)}]]`)
  }
  const reason = String(cancelReason || "").trim()
  if (reason) {
    parts.push(`[[CANCEL_REASON:${reason}]]`)
  }
  const notes = String(cleanNotes || "").trim()
  if (notes) {
    parts.push(notes)
  }
  return parts.join("\n")
}

function parseMaterialAuditedCost(auditedStr) {
  const raw = String(auditedStr || "")
  const match = /₱\s*([0-9]+(?:\.[0-9]+)?)/.exec(raw)
  const unit_cost = match ? Number(match[1]) : 95
  const cleanAudited = raw.replace(/\s*·\s*Cost\s*₱[0-9.]+/i, "").trim()
  return {
    unit_cost,
    audited: cleanAudited || new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
  }
}

function composeMaterialAudited(dateLabel, unitCost) {
  const label =
    String(dateLabel || "").trim() ||
    new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  const cost = Math.max(0, Number(unitCost) || 0)
  return `${label} · Cost ₱${cost.toFixed(2)}`
}

function normalizeMaterial(m) {
  const stock = Number(m.stock || 0)
  const reorder = Math.max(10, Number(m.reorder || 10))
  const { unit_cost, audited } = parseMaterialAuditedCost(m.audited)
  const computedStatus =
    stock <= 0 ? "Out of Stock" : stock <= reorder ? "Low Stock" : "Sufficient"
  return {
    ...m,
    org_name: "Bead Charms",
    stock,
    reorder,
    unit_cost,
    audited,
    status: computedStatus,
    supplier: String(m.supplier || "Manila Miyuki & Glass Bead Co.").trim(),
    image: m.image
      ? resolveBucketImageUrl(m.image)
      : getProductBucketPublicUrl("bead-mix.jpg"),
  }
}

function sanitizeUser(row) {
  if (!row) return null
  const { password_hash, ...safe } = row
  return safe
}

// Auto-detects when `customers` and `staff` tables have replaced `users`
let splitAccountTablesReady = false

async function isSplitAccountsReady() {
  if (splitAccountTablesReady) return true
  const { error } = await supabase.from("customers").select("email").limit(1)
  if (!error) {
    splitAccountTablesReady = true
    return true
  }
  return false
}

async function findAccountByEmail(normalizedEmail) {
  if (await isSplitAccountsReady()) {
    const { data: staffRow } = await supabase
      .from("staff")
      .select("*")
      .eq("email", normalizedEmail)
      .maybeSingle()
    if (staffRow) {
      return {
        user: { ...staffRow, role: staffRow.role || "staff" },
        table: "staff",
      }
    }
    const { data: custRow } = await supabase
      .from("customers")
      .select("*")
      .eq("email", normalizedEmail)
      .maybeSingle()
    if (custRow) {
      return {
        user: { ...custRow, role: "customer" },
        table: "customers",
      }
    }
    return { user: null, table: null }
  }

  const { data: user } = await supabase
    .from("users")
    .select("*")
    .eq("email", normalizedEmail)
    .maybeSingle()
  return { user: user || null, table: "users" }
}

function normalizeProduct(p, cartSummary = summarizeActiveCarts()) {
  const active = cartSummary.get(Number(p.id))
  const spec = extractProductSpec(p)
  const price = Number(p.price || 0)
  const cost = Number(p.cost || 0) || +(price * 0.44).toFixed(2)
  const reorder = Math.max(10, Number(p.reorder_level || p.min_stock || 10))
  return {
    ...p,
    org_name: spec.branch,
    image: resolveBucketImageUrl(p.image),
    price,
    cost,
    stock: Number(p.stock || 0),
    reorder_level: reorder,
    min_stock: Math.max(10, Number(p.min_stock || reorder)),
    description: spec.description,
    material_type: spec.material_type,
    size_dimensions: spec.size_dimensions,
    color_design: spec.color_design,
    customizable: spec.customizable,
    raw_material_sku: spec.raw_material_sku,
    in_carts: active ? active.qty : 0,
    active_buyers: active ? Array.from(active.buyers) : [],
  }
}

const ITEM_CUSTOM_RE = /^(.*?)\s*\[Material:\s*([^·\]]+)(?:\s*·\s*([^·\]]+))?(?:\s*·\s*([^\]]+))?\]\s*$/

function parseOrderItemCustomization(rawName) {
  const str = String(rawName || "")
  const m = ITEM_CUSTOM_RE.exec(str)
  if (!m) {
    return {
      product_name: str,
      material_choice: "",
      size_choice: "",
      color_note: "",
    }
  }
  return {
    product_name: str,
    material_choice: (m[2] || "").trim(),
    size_choice: (m[3] || "").trim(),
    color_note: (m[4] || "").trim(),
  }
}

function normalizeOrderStatusValue(rawStatus, cancelInfo = null) {
  if (cancelInfo?.is_cancelled_meta || cancelInfo?.cancel_reason || cancelInfo?.cancelled) {
    return "Cancelled"
  }
  const s = String(rawStatus || "").trim().toLowerCase()
  if (s === "processing") return "Processing"
  if (s === "shipped") return "Shipped"
  if (s === "completed") return "Completed"
  if (s === "cancelled" || s === "canceled") return "Cancelled"
  return "Pending"
}

function normalizeOrder(o, items = []) {
  const { cancel_reason, admin_notes, meta, is_cancelled_meta } =
    extractCancelAndNotes(o)
  const normalizedStatus = normalizeOrderStatusValue(o.order_status, {
    cancel_reason,
    is_cancelled_meta,
  })
  const order_status = normalizedStatus === "Cancelled" ? "Cancelled" : expectedOrderStatus(o)
  const subtotal = Number(o.subtotal || 0)
  const shipping_fee = Number(o.shipping_fee || 0)
  const total = Number(o.total || 0)
  const vat_rate = Number(meta?.vat_rate ?? 12)
  let vat_amount =
    meta?.vat_amount !== undefined ? Number(meta.vat_amount) : undefined
  if (vat_amount === undefined || Number.isNaN(vat_amount)) {
    const diff = +(total - subtotal - shipping_fee).toFixed(2)
    vat_amount =
      diff > 0
        ? diff
        : +((subtotal * VAT_RATE) / (1 + VAT_RATE)).toFixed(2)
  }
  const itemSpecs = Array.isArray(meta?.item_specs) ? meta.item_specs : []

  return {
    ...o,
    order_status,
    delivery_progress: getDeliveryProgress({ ...o, order_status }, meta),
    delivery_updated_at: meta.delivery_updated_at || o.updated_at || o.placed_at,
    delivery_history: Array.isArray(meta.delivery_history) ? meta.delivery_history : [],
    org_name: normalizeOrgName(meta?.org_name || STUDIO_BRANCHES[0]),
    cancel_reason,
    admin_notes,
    subtotal,
    vat_rate,
    vat_amount,
    discount_amount: Number(meta?.discount_amount || 0),
    shipping_area: meta?.shipping_area || "",
    shipping_fee,
    total,
    items: items.map((i, idx) => {
      const parsed = parseOrderItemCustomization(i.product_name)
      const metaSpec =
        itemSpecs[idx] ||
        itemSpecs.find((s) => Number(s?.product_id) === Number(i.product_id)) ||
        {}
      const cleanBaseName = parsed.material_choice
        ? String(i.product_name).replace(ITEM_CUSTOM_RE, "$1").trim()
        : i.product_name
      return {
        ...i,
        product_name: cleanBaseName,
        material_choice: normalizeMaterialLabel(
          metaSpec.material_choice || parsed.material_choice || "",
        ),
        size_choice: metaSpec.size_choice || parsed.size_choice || "",
        color_note: metaSpec.color_note || parsed.color_note || "",
        product_image: resolveBucketImageUrl(i.product_image),
        unit_price: Number(i.unit_price),
        quantity: Number(i.quantity),
        line_total: Number(i.line_total),
      }
    }),
  }
}

async function attachOrderItems(orderRows) {
  if (!orderRows.length) return []
  const orderIds = orderRows.map((o) => o.id)
  const { data: items, error } = await supabase
    .from("order_items")
    .select("*")
    .in("order_id", orderIds)
    .order("id", { ascending: true })
  if (error) throw error

  const byOrder = new Map()
  for (const item of items || []) {
    if (!byOrder.has(item.order_id)) byOrder.set(item.order_id, [])
    byOrder.get(item.order_id).push(item)
  }
  return orderRows.map((o) => normalizeOrder(o, byOrder.get(o.id) || []))
}

let ordersCancelReasonColReady = null

async function hasOrdersCancelReasonColumn() {
  if (ordersCancelReasonColReady !== null) return ordersCancelReasonColReady
  const { error } = await supabase
    .from("orders")
    .select("cancel_reason")
    .limit(1)
  ordersCancelReasonColReady = !error
  return ordersCancelReasonColReady
}

async function syncOrderStatusToTransactions(orderNumber) {
  try {
    await transactionSync.syncOrder(orderNumber)
  } catch (err) {
    // The order is already durable. The periodic reconciliation retries the mirror.
    console.error(`[transaction-sync] Pending retry for ${orderNumber}:`, err?.message || err)
  }
}

// Helper: Match & adjust raw material stock when finished items are ordered, cancelled, or crafted
async function adjustLinkedRawMaterialStock(materialHint, skuHint, orgName, deltaUnits) {
  try {
    const { data: allMats } = await supabase.from("materials").select("*")
    if (!allMats || allMats.length === 0) return null

    const target = findLinkedMaterial(allMats, skuHint)
    if (!target) return null

    const nextStock = Math.max(0, Number(target.stock || 0) + Number(deltaUnits))
    const reorder = Math.max(10, Number(target.reorder || 10))
    const nextStatus =
      nextStock <= 0
        ? "Out of Stock"
        : nextStock <= reorder
          ? "Low Stock"
          : "Sufficient"

    const { data: updated } = await supabase
      .from("materials")
      .update({
        stock: nextStock,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", target.id)
      .select("*")
      .maybeSingle()

    return updated ? normalizeMaterial(updated) : null
  } catch {
    return null
  }
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || ""
  const token = header.startsWith("Bearer ") ? header.slice(7) : ""
  const payload = verifyToken(token)
  if (!payload) {
    return res.status(401).json({ error: "Please sign in to continue." })
  }

  const splitReady = await isSplitAccountsReady()
  const targetTable = splitReady
    ? payload.table === "staff" || payload.table === "customers"
      ? payload.table
      : payload.role === "customer"
        ? "customers"
        : "staff"
    : "users"

  const { data: user, error } = await supabase
    .from(targetTable)
    .select("*")
    .eq("id", payload.userId)
    .maybeSingle()

  if (error || !user || user.status !== "Active") {
    return res.status(401).json({ error: "Account not found or inactive." })
  }

  req.user = {
    ...user,
    role: user.role || (targetTable === "customers" ? "customer" : "staff"),
  }
  req.accountTable = targetTable
  next()
}

function requireAdmin(req, res, next) {
  if (!req.user || (req.user.role !== "admin" && req.user.role !== "staff")) {
    return res.status(403).json({ error: "Admin or staff access required." })
  }
  next()
}

function requireOwnerAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({
      error: "Restricted action: Only the Studio Head / Admin account has permission.",
    })
  }
  next()
}

// Health check
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "minilikha-api", database: "supabase" })
})

// Live Stock: Server-Sent Events real-time stream
app.get("/api/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream")
  res.setHeader("Cache-Control", "no-cache, no-transform")
  res.setHeader("Connection", "keep-alive")
  res.setHeader("X-Accel-Buffering", "no")
  if (typeof res.flushHeaders === "function") res.flushHeaders()

  res.write(
    `data: ${JSON.stringify({ type: "connected", events: stockEvents })}\n\n`,
  )
  sseClients.add(res)

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`)
    } catch {
      clearInterval(heartbeat)
      sseClients.delete(res)
    }
  }, 18000)

  req.on("close", () => {
    clearInterval(heartbeat)
    sseClients.delete(res)
  })
})

// Live Stock: Recent transaction events only (exclude any cart/buying events)
app.get("/api/stock/events", (_req, res) => {
  pruneStaleCarts()
  res.json({ events: stockEvents.filter((e) => e.type !== "buying") })
})

// Live Stock: Customer active shopping bag / checkout sync
app.post("/api/stock/cart-sync", async (req, res) => {
  try {
    const {
      sessionId,
      buyerName = "Customer",
      stage = "bag",
      items = {},
    } = req.body || {}
    if (!sessionId || typeof sessionId !== "string") {
      return res.status(400).json({ error: "sessionId is required." })
    }

    const cleanItems = {}
    const productIds = []
    for (const [k, v] of Object.entries(items || {})) {
      const pid = Number(k)
      const qty = Math.max(0, Math.floor(Number(v) || 0))
      if (pid > 0 && qty > 0) {
        cleanItems[pid] = qty
        productIds.push(pid)
      }
    }

    const prev = activeCarts.get(sessionId)
    const prevJson = JSON.stringify(prev?.items || {})
    const nextJson = JSON.stringify(cleanItems)
    const prevStage = prev?.stage || "idle"

    if (productIds.length === 0) {
      activeCarts.delete(sessionId)
      if (prev && Object.keys(prev.items || {}).length > 0) {
        broadcastLiveStock(null)
      }
      return res.json({ ok: true })
    }

    activeCarts.set(sessionId, {
      buyerName: String(buyerName || "Customer").trim().slice(0, 50),
      stage: stage === "checkout" ? "checkout" : "bag",
      items: cleanItems,
      updatedAt: Date.now(),
    })

    if (prevJson !== nextJson || prevStage !== stage) {
      broadcastLiveStock(null)
    }

    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message || "Cart sync failed." })
  }
})

// Auth: Register customer
app.post("/api/auth/register", async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      phone = "",
      street = "",
      barangay = "",
      city = "",
      province = "",
      postal_code = "",
      landmark = "",
      id_type = "",
      id_number = "",
    } = req.body || {}
    if (!name?.trim() || !email?.trim() || !password || password.length < 4) {
      return res.status(400).json({
        error: "Name, valid email, and password (min 4 chars) are required.",
      })
    }
    const normalizedEmail = email.trim().toLowerCase()
    const { user: existing } = await findAccountByEmail(normalizedEmail)
    if (existing) {
      return res
        .status(409)
        .json({ error: "An account with this email already exists." })
    }

    const targetTable = (await isSplitAccountsReady()) ? "customers" : "users"
    const { data: user, error } = await supabase
      .from(targetTable)
      .insert({
        name: name.trim(),
        email: normalizedEmail,
        password_hash: hashPassword(password),
        role: "customer",
        phone: phone.trim(),
        street: street.trim(),
        barangay: barangay.trim(),
        city: city.trim(),
        province: province.trim(),
        postal_code: postal_code.trim(),
        landmark: landmark.trim(),
        id_type: id_type.trim(),
        id_number: id_number.trim(),
        avatar: "/assets/settings-avatar.jpg",
        status: "Active",
      })
      .select("*")
      .single()

    if (error) throw error
    const token = signToken({
      userId: user.id,
      role: "customer",
      table: targetTable,
    })
    res
      .status(201)
      .json({ token, user: sanitizeUser({ ...user, role: "customer" }) })
  } catch (err) {
    res.status(500).json({ error: err.message || "Registration failed." })
  }
})

// Auth: Login
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password, scope } = req.body || {}
    if (!email?.trim() || !password) {
      return res.status(400).json({ error: "Email and password are required." })
    }
    const { user, table } = await findAccountByEmail(email.trim().toLowerCase())

    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Invalid email or password." })
    }
    if (user.status !== "Active") {
      return res.status(403).json({ error: "This account is currently inactive." })
    }
    if (scope === "customer" && user.role !== "customer") {
      return res.status(403).json({ error: "This is an admin or staff account. Sign in at /admin, or create a separate customer account to shop." })
    }
    if (scope === "admin" && user.role === "customer") {
      return res.status(403).json({ error: "This is a customer account. Sign in on the Customer Shop (/)." })
    }
    const token = signToken({ userId: user.id, role: user.role, table })
    res.json({ token, user: sanitizeUser(user) })
  } catch (err) {
    res.status(500).json({ error: err.message || "Login failed." })
  }
})

// Auth: Forgot / Reset Password Flow (Verifies email + registered full name or phone digits)
app.post("/api/auth/reset-password", async (req, res) => {
  try {
    const {
      email,
      verification = "",
      newPassword = "",
      scope = "",
    } = req.body || {}
    if (!email?.trim() || !verification?.trim() || !newPassword) {
      return res.status(400).json({
        error:
          "Email, account verification (registered full name or last 4 phone digits), and new password are required.",
      })
    }
    if (String(newPassword).length < 6) {
      return res
        .status(400)
        .json({ error: "New password must be at least 6 characters." })
    }

    const normalizedEmail = email.trim().toLowerCase()
    const { user, table } = await findAccountByEmail(normalizedEmail)
    if (!user || !table) {
      return res
        .status(404)
        .json({ error: "No registered account found for that email address." })
    }

    if (scope === "customer" && user.role !== "customer") {
      return res.status(403).json({
        error: "Admin and staff passwords must be recovered on the /admin portal.",
      })
    }
    if (scope === "admin" && user.role === "customer") {
      return res.status(403).json({
        error: "Customer passwords must be recovered on the Customer Shop (/).",
      })
    }

    const verClean = String(verification).trim().toLowerCase()
    const verDigits = verClean.replace(/\D/g, "")
    const userDigits = String(user.phone || "").replace(/\D/g, "")
    const userName = String(user.name || "").trim().toLowerCase()

    const phoneMatches =
      userDigits.length >= 4 &&
      verDigits.length >= 4 &&
      userDigits.endsWith(verDigits.slice(-4))
    const nameMatches = userName && userName === verClean

    if (!phoneMatches && !nameMatches) {
      return res.status(400).json({
        error:
          "Verification did not match. Enter your exact registered Full Name or the last 4 digits of your registered phone number.",
      })
    }

    const { error } = await supabase
      .from(table)
      .update({ password_hash: hashPassword(String(newPassword)) })
      .eq("id", user.id)
    if (error) throw error

    res.json({
      message: "Password reset successful! You can now sign in with your new password.",
    })
  } catch (err) {
    res.status(500).json({ error: err.message || "Password reset failed." })
  }
})

// Auth: Current user
app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) })
})

// Auth: Update profile
app.put("/api/auth/profile", requireAuth, async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      street,
      barangay,
      city,
      province,
      postal_code,
      landmark,
      id_type,
      id_number,
      avatarDataUrl,
      avatarFileName,
      currentPassword,
      newPassword,
    } = req.body || {}

    const extra = {}

    if (email !== undefined) {
      const nextEmail = String(email).trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        return res.status(400).json({ error: "Please enter a valid email address." })
      }
      if (nextEmail !== req.user.email) {
        const { user: taken } = await findAccountByEmail(nextEmail)
        if (taken) {
          return res
            .status(409)
            .json({ error: "That email is already used by another account." })
        }
        extra.email = nextEmail
      }
    }

    if (newPassword) {
      if (!currentPassword || !verifyPassword(currentPassword, req.user.password_hash)) {
        return res.status(400).json({ error: "Current password is incorrect." })
      }
      if (String(newPassword).length < 6) {
        return res
          .status(400)
          .json({ error: "New password must be at least 6 characters." })
      }
      extra.password_hash = hashPassword(String(newPassword))
    }

    if (avatarDataUrl && String(avatarDataUrl).startsWith("data:image/")) {
      extra.avatar = await uploadDataUrlToProductBucket(
        avatarDataUrl,
        avatarFileName || `avatar-${req.user.id}`,
        "avatars",
      )
    }

    const targetTable = req.accountTable || "users"
    const updatePayload = {
      ...extra,
      name: name?.trim() || req.user.name,
      phone: phone?.trim() ?? req.user.phone,
      street: street?.trim() ?? req.user.street,
      barangay: barangay?.trim() ?? req.user.barangay,
      city: city?.trim() ?? req.user.city,
      province: province?.trim() ?? req.user.province,
      postal_code: postal_code?.trim() ?? req.user.postal_code,
      landmark: landmark?.trim() ?? req.user.landmark,
    }
    if (targetTable !== "staff") {
      updatePayload.id_type = id_type?.trim() ?? req.user.id_type
      updatePayload.id_number = id_number?.trim() ?? req.user.id_number
    }

    const { data: updated, error } = await supabase
      .from(targetTable)
      .update(updatePayload)
      .eq("id", req.user.id)
      .select("*")
      .single()

    if (error) throw error
    res.json({ user: sanitizeUser(updated) })
  } catch (err) {
    res.status(500).json({ error: err.message || "Profile update failed." })
  }
})

// ============================================================================
// Products (Finished Beadwork & Clay Crafts)
// ============================================================================
function isBeadMix(category) {
  return String(category || "").trim().toLowerCase() === "bead mixes"
}

app.get("/api/products", async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("id", { ascending: true })
    if (error) throw error
    const cartSummary = summarizeActiveCarts()
    res.json({
      products: (data || []).filter((p) => !isBeadMix(p.category)).map((p) => normalizeProduct(p, cartSummary)),
    })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load products." })
  }
})

app.get("/api/products/bucket-images", async (_req, res) => {
  try {
    const images = await listProductBucketImages()
    res.json({ images })
  } catch (err) {
    res
      .status(500)
      .json({ error: err.message || "Failed to retrieve bucket images." })
  }
})

app.post(
  "/api/products/upload-image",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const { dataUrl, fileName = "product.jpg" } = req.body || {}
      if (!dataUrl) {
        return res.status(400).json({ error: "Image file data is required." })
      }
      const url = await uploadDataUrlToProductBucket(dataUrl, fileName)
      res.json({ url })
    } catch (err) {
      res
        .status(500)
        .json({ error: err.message || "Failed to upload product image." })
    }
  },
)

app.post("/api/products", requireAuth, requireAdmin, async (req, res) => {
  try {
    const {
      sku,
      name,
      category,
      org_name = STUDIO_BRANCHES[0],
      price,
      cost,
      stock = 15,
      reorder_level = 10,
      image = "",
      imageDataUrl = "",
      imageFileName = "",
      badge = "",
      description = "",
      material_type = "",
      size_dimensions = "",
      color_design = "",
      customizable = true,
      raw_material_sku = "",
    } = req.body || {}
    if (!name?.trim() || !category?.trim() || Number(price) <= 0) {
      return res.status(400).json({
        error: "Product name, category, and positive price are required.",
      })
    }
    if (isBeadMix(category)) return res.status(400).json({ error: "Bead mixes are raw materials, not finished products." })
    const finalSku = sku?.trim() || `ML-${Date.now().toString().slice(-6)}`
    const numericStock = Math.max(0, Number(stock) || 0)
    const numericPrice = Number(price)
    const numericCost =
      cost !== undefined && Number(cost) >= 0
        ? Number(cost)
        : +(numericPrice * 0.45).toFixed(2)
    const numericReorder = Math.max(10, Number(reorder_level) || 10)
    const status = numericStock === 0 ? "Out of Stock" : "Active"

    let finalImageUrl = String(image || "").trim()
    if (imageDataUrl && String(imageDataUrl).startsWith("data:image/")) {
      finalImageUrl = await uploadDataUrlToProductBucket(
        imageDataUrl,
        imageFileName || name,
      )
    } else if (finalImageUrl.startsWith("data:image/")) {
      finalImageUrl = await uploadDataUrlToProductBucket(
        finalImageUrl,
        imageFileName || name,
      )
    } else if (!finalImageUrl) {
      finalImageUrl = getProductBucketPublicUrl("bead-mix.jpg")
    } else {
      finalImageUrl = resolveBucketImageUrl(finalImageUrl)
      await verifyStoredProductImage(finalImageUrl)
    }

    const cleanDescription =
      String(description || "").trim() ||
      `Handcrafted ${category.trim().toLowerCase()} from MiniLikha Bead Charms studio.`

    const { data: product, error } = await supabase
      .from("products")
      .insert({
        sku: finalSku,
        name: name.trim(),
        category: category.trim(),
        org_name: "Bead Charms",
        price: numericPrice,
        retail: numericPrice,
        cost: numericCost,
        stock: numericStock,
        reorder_level: numericReorder,
        min_stock: numericReorder,
        image: finalImageUrl,
        badge: badge.trim(),
        description: cleanDescription,
        status,
      })
      .select("*")
      .single()

    if (error) return res.status(400).json({ error: error.message })
    const { data: savedProduct, error: savedError } = await supabase.from("products").select("image").eq("id", product.id).single()
    if (savedError || savedProduct?.image !== finalImageUrl) {
      return res.status(500).json({ error: "Product was created, but its picture could not be verified. Edit the product to retry." })
    }

    productSpecsCache[product.id] = {
      branch: normalizeOrgName(org_name),
      material_type:
        material_type || inferDefaultMaterial(category.trim(), name.trim()),
      size_dimensions: size_dimensions || inferDefaultSize(category.trim()),
      color_design: color_design || "Blush Pink & Pastel Multi",
      customizable: Boolean(customizable),
      raw_material_sku: String(raw_material_sku || "").trim(),
    }
    await saveProductSpecsMap()

    const normalized = normalizeProduct(product)
    broadcastLiveStock({
      id: `evt-${Date.now()}-new`,
      type: "restocked",
      message: `${req.user.role === "admin" ? "Admin" : "Staff"} added product: ${normalized.name} (${normalized.stock} in stock · ${normalized.org_name})`,
      productIds: [normalized.id],
      timestamp: new Date().toISOString(),
    })
    res.status(201).json({ product: normalized })
  } catch (err) {
    res.status(500).json({ error: err.message || "Could not create product." })
  }
})

app.put("/api/products/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id)
    const { data: existing } = await supabase
      .from("products")
      .select("*")
      .eq("id", id)
      .maybeSingle()
    if (!existing) return res.status(404).json({ error: "Product not found." })

    const existingSpec = extractProductSpec(existing)
    const {
      sku,
      name,
      category,
      org_name,
      price,
      cost,
      stock,
      reorder_level,
      image,
      imageDataUrl,
      imageFileName,
      badge,
      description,
      material_type,
      size_dimensions,
      color_design,
      customizable,
      raw_material_sku,
      status,
    } = req.body || {}

    if (isBeadMix(category ?? existing.category)) return res.status(400).json({ error: "Bead mixes are raw materials, not finished products." })

    const nextStock =
      stock !== undefined ? Math.max(0, Number(stock)) : Number(existing.stock)
    const nextStatus = status || (nextStock === 0 ? "Out of Stock" : "Active")
    const nextPrice =
      price !== undefined ? Number(price) : Number(existing.price)
    const nextCost =
      cost !== undefined
        ? Number(cost)
        : Number(existing.cost || +(nextPrice * 0.45).toFixed(2))
    const nextReorder = Math.max(
      10,
      reorder_level !== undefined
        ? Number(reorder_level)
        : Number(existing.reorder_level || 10),
    )

    let nextImage = image?.trim() || existing.image
    if (imageDataUrl && String(imageDataUrl).startsWith("data:image/")) {
      nextImage = await uploadDataUrlToProductBucket(
        imageDataUrl,
        imageFileName || name || existing.name,
      )
    } else if (String(nextImage).startsWith("data:image/")) {
      nextImage = await uploadDataUrlToProductBucket(
        nextImage,
        imageFileName || name || existing.name,
      )
    } else {
      nextImage = resolveBucketImageUrl(nextImage)
    }

    const cleanDescription = String(
      description !== undefined ? description : existingSpec.description,
    ).trim()

    productSpecsCache[id] = {
      branch:
        org_name !== undefined ? normalizeOrgName(org_name) : existingSpec.branch,
      material_type:
        material_type !== undefined
          ? material_type
          : existingSpec.material_type,
      size_dimensions:
        size_dimensions !== undefined
          ? size_dimensions
          : existingSpec.size_dimensions,
      color_design:
        color_design !== undefined ? color_design : existingSpec.color_design,
      customizable:
        customizable !== undefined ? customizable : existingSpec.customizable,
      raw_material_sku:
        raw_material_sku !== undefined
          ? raw_material_sku
          : existingSpec.raw_material_sku,
    }
    await saveProductSpecsMap()

    const { data: product, error } = await supabase
      .from("products")
      .update({
        sku: sku?.trim() || existing.sku,
        name: name?.trim() || existing.name,
        category: category?.trim() || existing.category,
        org_name: "Bead Charms",
        price: nextPrice,
        retail: nextPrice,
        cost: nextCost,
        stock: nextStock,
        reorder_level: nextReorder,
        min_stock: nextReorder,
        image: nextImage,
        badge: badge !== undefined ? badge.trim() : existing.badge,
        description: cleanDescription,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single()

    if (error) throw error
    if (product.image !== nextImage) throw new Error("Product was updated, but its picture could not be verified. Please try editing it again.")
    const normalized = normalizeProduct(product)
    const stockDelta = Number(product.stock) - Number(existing.stock)
    broadcastLiveStock(
      stockDelta !== 0
        ? {
            id: `evt-${Date.now()}-upd`,
            type: "restocked",
            message: `${req.user.name} updated ${normalized.name} stock: ${existing.stock} → ${normalized.stock} (${stockDelta > 0 ? `+${stockDelta}` : stockDelta})`,
            productIds: [normalized.id],
            deltas: { [normalized.id]: stockDelta },
            timestamp: new Date().toISOString(),
          }
        : null,
    )
    res.json({ product: normalized })
  } catch (err) {
    res.status(500).json({ error: err.message || "Could not update product." })
  }
})

// Craft / Produce Finished Product Batch (Deducts Raw Material & Increments Finished Product)
app.post(
  "/api/products/:id/craft",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const id = Number(req.params.id)
      const quantity = Math.max(1, Math.floor(Number(req.body?.quantity) || 1))
      const materialUnitsUsed = Math.max(
        1,
        Math.floor(Number(req.body?.materialUnitsUsed) || quantity),
      )
      const materialId = String(req.body?.materialId || "").trim()

      const { data: existing, error: readError } = await supabase
        .from("products")
        .select("*")
        .eq("id", id)
        .maybeSingle()
      if (!existing) {
        if (readError) throw readError
        return res.status(404).json({ error: "Finished product not found." })
      }
      const spec = extractProductSpec(existing)

      let targetMat = null
      if (materialId) {
        const { data: m } = await supabase
          .from("materials")
          .select("*")
          .eq("id", materialId)
          .maybeSingle()
        targetMat = m
      } else if (spec.raw_material_sku) {
        const { data: m } = await supabase
          .from("materials")
          .select("*")
          .eq("sku", spec.raw_material_sku)
          .maybeSingle()
        targetMat = m
      }

      if (targetMat && Number(targetMat.stock) < materialUnitsUsed) {
        return res.status(400).json({
          error: `Insufficient raw material "${targetMat.name}" (${targetMat.stock} ${targetMat.unit} left, need ${materialUnitsUsed}). Please restock from ${targetMat.supplier || "supplier"} first.`,
        })
      }

      let updatedMaterial = null
      if (targetMat) {
        const nextMatStock = Math.max(
          0,
          Number(targetMat.stock) - materialUnitsUsed,
        )
        const nextMatStatus =
          nextMatStock <= 0
            ? "Out of Stock"
            : nextMatStock <= Math.max(10, Number(targetMat.reorder || 10))
              ? "Low Stock"
              : "Sufficient"
        const { data: mUpd } = await supabase
          .from("materials")
          .update({
            stock: nextMatStock,
            status: nextMatStatus,
            updated_at: new Date().toISOString(),
          })
          .eq("id", targetMat.id)
          .select("*")
          .single()
        updatedMaterial = normalizeMaterial(mUpd)
      } else {
        updatedMaterial = await adjustLinkedRawMaterialStock(
          spec.material_type,
          spec.raw_material_sku,
          existing.org_name,
          -materialUnitsUsed,
        )
      }

      const nextProdStock = Number(existing.stock) + quantity
      const { data: updatedProd, error: prodErr } = await supabase
        .from("products")
        .update({
          stock: nextProdStock,
          status: "Active",
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select("*")
        .single()
      if (prodErr) throw prodErr

      const normalizedProd = normalizeProduct(updatedProd)
      const matNote = updatedMaterial
        ? ` (used ${materialUnitsUsed} ${updatedMaterial.unit} of ${updatedMaterial.name})`
        : ""
      broadcastLiveStock({
        id: `evt-${Date.now()}-craft`,
        type: "restocked",
        message: `Crafted +${quantity} ${normalizedProd.name}${matNote} → ${normalizedProd.stock} in stock`,
        productIds: [normalizedProd.id],
        deltas: { [normalizedProd.id]: quantity },
        timestamp: new Date().toISOString(),
      })

      res.json({
        product: normalizedProd,
        material: updatedMaterial,
        message: `Crafted +${quantity} ${normalizedProd.name}${matNote}`,
      })
    } catch (err) {
      res.status(500).json({ error: err.message || "Production run failed." })
    }
  },
)

// Owner Admin ONLY: Delete product
app.delete(
  "/api/products/:id",
  requireAuth,
  requireOwnerAdmin,
  async (req, res) => {
    try {
      const id = Number(req.params.id)
      const { data: existing, error: readError } = await supabase
        .from("products")
        .select("id")
        .eq("id", id)
        .maybeSingle()
      if (readError) throw readError
      if (!existing) return res.status(404).json({ error: "Product not found." })

      const { count, error: countError } = await supabase
        .from("order_items")
        .select("*", { count: "exact", head: true })
        .eq("product_id", id)
      if (countError) throw countError

      if ((count || 0) > 0) {
        const { error } = await supabase
          .from("products")
          .update({ status: "Draft", stock: 0 })
          .eq("id", id)
        if (error) throw error
        return res.json({
          archived: true,
          message: "Product has historical orders and was archived safely.",
        })
      }

      const { error } = await supabase.from("products").delete().eq("id", id)
      if (error) throw error
      res.json({ deleted: true })
    } catch (err) {
      res.status(500).json({ error: err.message || "Could not delete product." })
    }
  },
)

// ============================================================================
// Raw Materials & Supplies (`materials` table in Supabase)
// ============================================================================
app.get("/api/materials", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("materials")
      .select("*")
      .order("created_at", { ascending: true })
    if (error) throw error
    res.json({ materials: (data || []).map(normalizeMaterial) })
  } catch (err) {
    res
      .status(500)
      .json({ error: err.message || "Failed to load raw materials." })
  }
})

app.post("/api/materials", requireAuth, requireAdmin, async (req, res) => {
  try {
    const {
      sku,
      name,
      category = "Glass Beads",
      org_name = STUDIO_BRANCHES[0],
      stock = 20,
      reorder = 10,
      unit = "packs",
      unit_cost = 120,
      supplier = "Manila Miyuki & Glass Bead Co.",
      image = "",
      imageDataUrl = "",
      imageFileName = "",
    } = req.body || {}

    if (!name?.trim()) {
      return res.status(400).json({ error: "Raw material name is required." })
    }

    const numericStock = Math.max(0, Math.floor(Number(stock) || 0))
    const numericReorder = Math.max(10, Math.floor(Number(reorder) || 10))
    const status =
      numericStock <= 0
        ? "Out of Stock"
        : numericStock <= numericReorder
          ? "Low Stock"
          : "Sufficient"

    const finalMatSku = sku?.trim() || `MAT-${crypto.randomUUID().toUpperCase()}`
    const { data: duplicate, error: duplicateError } = await supabase.from("materials").select("id").eq("sku", finalMatSku).maybeSingle()
    if (duplicateError) throw duplicateError
    if (duplicate) return res.status(409).json({ error: `SKU ${finalMatSku} is already in use. Enter a different SKU.` })
    const imageUrl = imageDataUrl
      ? await uploadDataUrlToProductBucket(imageDataUrl, imageFileName || name, "materials")
      : image ? resolveBucketImageUrl(image) : getProductBucketPublicUrl("bead-mix.jpg")
    materialBranchesCache[finalMatSku] = normalizeOrgName(org_name)
    await saveMaterialBranchesMap()

    const { data: created, error } = await supabase
      .from("materials")
      .insert({
        sku: finalMatSku,
        org_name: "Bead Charms",
        name: name.trim(),
        category: category.trim(),
        stock: numericStock,
        reorder: numericReorder,
        unit: unit.trim() || "packs",
        supplier: supplier.trim(),
        status,
        audited: composeMaterialAudited("", unit_cost),
        image: imageUrl,
      })
      .select("*")
      .single()

    if (error?.code === "23505") return res.status(409).json({ error: `SKU ${finalMatSku} is already in use. Enter a different SKU.` })
    if (error) throw error
    if (created.image !== imageUrl) throw new Error("The material was created, but its picture could not be verified. Please edit it to retry.")
    if (supplier?.trim() && (await isSuppliersTableReady())) {
      const { data: existSup } = await supabase
        .from("suppliers")
        .select("id")
        .eq("name", supplier.trim())
        .maybeSingle()
      if (!existSup) {
        const list = await loadSuppliers()
        const autoCode = `SUP-${String(list.length + 1).padStart(3, "0")}`
        await supabase.from("suppliers").insert({
          code: autoCode,
          supplier_code: autoCode,
          org_name: "Bead Charms",
          name: supplier.trim(),
          material_focus: category.trim(),
          materials_supplied: category.trim(),
          payment_terms: "GCash / Bank Transfer / COD",
          lead_time_days: 3,
          lead_time: 3,
          status: "Active",
        })
      }
    }
    res.status(201).json({ material: normalizeMaterial(created) })
  } catch (err) {
    res
      .status(500)
      .json({ error: err.message || "Failed to create raw material." })
  }
})

app.put("/api/materials/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = req.params.id
    const { data: existing } = await supabase
      .from("materials")
      .select("*")
      .eq("id", id)
      .maybeSingle()
    if (!existing) {
      return res.status(404).json({ error: "Raw material not found." })
    }

    const prevParsed = parseMaterialAuditedCost(existing.audited)
    const nextStock =
      req.body?.stock !== undefined
        ? Math.max(0, Math.floor(Number(req.body.stock) || 0))
        : Number(existing.stock)
    const nextReorder =
      req.body?.reorder !== undefined
        ? Math.max(10, Math.floor(Number(req.body.reorder) || 10))
        : Math.max(10, Number(existing.reorder || 10))
    const nextCost =
      req.body?.unit_cost !== undefined
        ? Number(req.body.unit_cost)
        : prevParsed.unit_cost
    const nextStatus =
      nextStock <= 0
        ? "Out of Stock"
        : nextStock <= nextReorder
          ? "Low Stock"
          : "Sufficient"

    const nextMatSku = req.body?.sku?.trim() || existing.sku
    const nextImage = req.body?.imageDataUrl
      ? await uploadDataUrlToProductBucket(req.body.imageDataUrl, req.body.imageFileName || req.body.name || existing.name, "materials")
      : existing.image
    if (req.body?.org_name !== undefined) {
      materialBranchesCache[nextMatSku] = normalizeOrgName(req.body.org_name)
      await saveMaterialBranchesMap()
    }

    const { data: updated, error } = await supabase
      .from("materials")
      .update({
        sku: nextMatSku,
        name: req.body?.name?.trim() || existing.name,
        category: req.body?.category?.trim() || existing.category,
        org_name: "Bead Charms",
        stock: nextStock,
        reorder: nextReorder,
        unit: req.body?.unit?.trim() || existing.unit,
        supplier:
          req.body?.supplier !== undefined
            ? req.body.supplier.trim()
            : existing.supplier,
        status: nextStatus,
        audited: composeMaterialAudited("", nextCost),
        image: nextImage,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single()

    if (error?.code === "23505") return res.status(409).json({ error: `SKU ${nextMatSku} is already in use. Enter a different SKU.` })
    if (error) throw error
    if (updated.image !== nextImage) throw new Error("The material was updated, but its picture could not be verified.")
    res.json({ material: normalizeMaterial(updated) })
  } catch (err) {
    res
      .status(500)
      .json({ error: err.message || "Failed to update raw material." })
  }
})

app.delete(
  "/api/materials/:id",
  requireAuth,
  requireOwnerAdmin,
  async (req, res) => {
    try {
      const { error } = await supabase
        .from("materials")
        .delete()
        .eq("id", req.params.id)
      if (error) throw error
      res.json({ deleted: true })
    } catch (err) {
      res
        .status(500)
        .json({ error: err.message || "Failed to delete raw material." })
    }
  },
)

// ============================================================================
// Suppliers Directory (`/api/suppliers`, backed by `public.suppliers` + `materials.supplier`)
// ============================================================================
app.get("/api/suppliers", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [suppliers, { data: materials }] = await Promise.all([
      loadSuppliers(),
      supabase.from("materials").select("supplier"),
    ])
    const countMap = new Map()
    for (const m of materials || []) {
      const s = String(m.supplier || "").trim()
      if (s) countMap.set(s, (countMap.get(s) || 0) + 1)
    }
    const enriched = suppliers.map((sup) => ({
      ...normalizeSupplierRow(sup),
      linked_materials_count: countMap.get(sup.name) || 0,
    }))
    res.json({ suppliers: enriched })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load suppliers." })
  }
})

app.post("/api/suppliers", requireAuth, requireAdmin, async (req, res) => {
  try {
    const {
      code,
      name,
      contact_person = "",
      email = "",
      phone = "",
      address = "",
      platform_link = "",
      material_focus = "",
      materials_supplied = "",
      payment_terms = "GCash / Bank Transfer / COD",
      org_name = STUDIO_BRANCHES[0],
      lead_time_days = 3,
      status = "Active",
      notes = "",
    } = req.body || {}
    if (!name?.trim()) {
      return res.status(400).json({ error: "Supplier name is required." })
    }
    const focus = String(material_focus || materials_supplied || "").trim()
    const list = await loadSuppliers()
    const finalCode =
      code?.trim() || `SUP-${String(list.length + 1).padStart(3, "0")}`
    const numericLead = Math.max(1, Number(lead_time_days) || 3)
    const cleanStatus = status === "On Hold" ? "On Hold" : "Active"

    if (await isSuppliersTableReady()) {
      const { data: dbCreated, error } = await supabase
        .from("suppliers")
        .insert({
          code: finalCode,
          supplier_code: finalCode,
          org_name: normalizeOrgName(org_name),
          name: name.trim(),
          contact_person: contact_person.trim(),
          email: email.trim(),
          phone: phone.trim(),
          address: address.trim(),
          platform_link: platform_link.trim(),
          website: platform_link.trim(),
          material_focus: focus,
          materials_supplied: focus,
          payment_terms: payment_terms.trim(),
          lead_time_days: numericLead,
          lead_time: numericLead,
          status: cleanStatus,
          notes: notes.trim(),
        })
        .select("*")
        .single()
      if (error) throw error
      return res.status(201).json({
        supplier: {
          ...normalizeSupplierRow(dbCreated),
          linked_materials_count: 0,
        },
      })
    }

    const created = normalizeSupplierRow({
      id: crypto.randomUUID(),
      code: finalCode,
      name: name.trim(),
      contact_person: contact_person.trim(),
      email: email.trim(),
      phone: phone.trim(),
      address: address.trim(),
      platform_link: platform_link.trim(),
      material_focus: focus,
      materials_supplied: focus,
      payment_terms: payment_terms.trim(),
      org_name: normalizeOrgName(org_name),
      lead_time_days: numericLead,
      status: cleanStatus,
      notes: notes.trim(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    await saveSuppliers([...list, created])
    res.status(201).json({ supplier: { ...created, linked_materials_count: 0 } })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to add supplier." })
  }
})

app.put("/api/suppliers/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const focusInput =
      req.body?.material_focus !== undefined
        ? req.body.material_focus
        : req.body?.materials_supplied

    if (await isSuppliersTableReady()) {
      const { data: prev } = await supabase
        .from("suppliers")
        .select("*")
        .eq("id", req.params.id)
        .maybeSingle()
      if (!prev) {
        return res.status(404).json({ error: "Supplier not found." })
      }
      const nextName = req.body?.name?.trim() || prev.name
      const nextCode = req.body?.code?.trim() || prev.code
      const nextLink =
        req.body?.platform_link !== undefined
          ? req.body.platform_link.trim()
          : prev.platform_link
      const nextFocus =
        focusInput !== undefined
          ? String(focusInput).trim()
          : prev.material_focus || prev.materials_supplied
      const nextLead =
        req.body?.lead_time_days !== undefined
          ? Math.max(1, Number(req.body.lead_time_days) || 3)
          : Number(prev.lead_time_days || 3)

      const { data: dbUpdated, error } = await supabase
        .from("suppliers")
        .update({
          code: nextCode,
          supplier_code: nextCode,
          name: nextName,
          contact_person:
            req.body?.contact_person !== undefined
              ? req.body.contact_person.trim()
              : prev.contact_person,
          email:
            req.body?.email !== undefined ? req.body.email.trim() : prev.email,
          phone:
            req.body?.phone !== undefined ? req.body.phone.trim() : prev.phone,
          address:
            req.body?.address !== undefined
              ? req.body.address.trim()
              : prev.address,
          platform_link: nextLink,
          website: nextLink,
          material_focus: nextFocus,
          materials_supplied: nextFocus,
          payment_terms:
            req.body?.payment_terms !== undefined
              ? req.body.payment_terms.trim()
              : prev.payment_terms,
          org_name:
            req.body?.org_name !== undefined
              ? normalizeOrgName(req.body.org_name)
              : normalizeOrgName(prev.org_name),
          lead_time_days: nextLead,
          lead_time: nextLead,
          status: req.body?.status === "On Hold" ? "On Hold" : "Active",
          notes:
            req.body?.notes !== undefined ? req.body.notes.trim() : prev.notes,
          updated_at: new Date().toISOString(),
        })
        .eq("id", req.params.id)
        .select("*")
        .single()
      if (error) throw error

      if (nextName !== prev.name) {
        await supabase
          .from("materials")
          .update({ supplier: nextName })
          .eq("supplier", prev.name)
      }
      return res.json({ supplier: normalizeSupplierRow(dbUpdated) })
    }

    const list = await loadSuppliers()
    const idx = list.findIndex((s) => s.id === req.params.id)
    if (idx === -1) {
      return res.status(404).json({ error: "Supplier not found." })
    }
    const prev = list[idx]
    const nextName = req.body?.name?.trim() || prev.name
    const nextFocus =
      focusInput !== undefined
        ? String(focusInput).trim()
        : prev.material_focus || prev.materials_supplied
    const updated = normalizeSupplierRow({
      ...prev,
      code: req.body?.code?.trim() || prev.code,
      name: nextName,
      contact_person:
        req.body?.contact_person !== undefined
          ? req.body.contact_person.trim()
          : prev.contact_person,
      email:
        req.body?.email !== undefined ? req.body.email.trim() : prev.email,
      phone:
        req.body?.phone !== undefined ? req.body.phone.trim() : prev.phone,
      address:
        req.body?.address !== undefined
          ? req.body.address.trim()
          : prev.address,
      platform_link:
        req.body?.platform_link !== undefined
          ? req.body.platform_link.trim()
          : prev.platform_link,
      material_focus: nextFocus,
      materials_supplied: nextFocus,
      payment_terms:
        req.body?.payment_terms !== undefined
          ? req.body.payment_terms.trim()
          : prev.payment_terms,
      org_name:
        req.body?.org_name !== undefined
          ? normalizeOrgName(req.body.org_name)
          : normalizeOrgName(prev.org_name),
      lead_time_days:
        req.body?.lead_time_days !== undefined
          ? Math.max(1, Number(req.body.lead_time_days) || 3)
          : prev.lead_time_days,
      status: req.body?.status === "On Hold" ? "On Hold" : "Active",
      notes:
        req.body?.notes !== undefined ? req.body.notes.trim() : prev.notes,
      updated_at: new Date().toISOString(),
    })
    const nextList = [...list]
    nextList[idx] = updated
    await saveSuppliers(nextList)

    if (nextName !== prev.name) {
      await supabase
        .from("materials")
        .update({ supplier: nextName })
        .eq("supplier", prev.name)
    }

    res.json({ supplier: updated })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to update supplier." })
  }
})

app.delete(
  "/api/suppliers/:id",
  requireAuth,
  requireOwnerAdmin,
  async (req, res) => {
    try {
      if (await isSuppliersTableReady()) {
        const { error } = await supabase
          .from("suppliers")
          .delete()
          .eq("id", req.params.id)
        if (error) throw error
        return res.json({ deleted: true })
      }

      const list = await loadSuppliers()
      const next = list.filter((s) => s.id !== req.params.id)
      if (next.length === list.length) {
        return res.status(404).json({ error: "Supplier not found." })
      }
      await saveSuppliers(next)
      res.json({ deleted: true })
    } catch (err) {
      res
        .status(500)
        .json({ error: err.message || "Failed to delete supplier." })
    }
  },
)

// ============================================================================
// Orders & Sales Workflow (Customizable Bead Materials + 12% VAT + Branch Sync)
// ============================================================================
app.post("/api/orders", requireAuth, async (req, res) => {
  try {
    const {
      items,
      sessionId = "",
      org_name = "",
      customer_name,
      customer_phone,
      shipping_method,
      shipping_address,
      shipping_area,
      delivery_notes = "",
      payment_method,
      bank_name = "",
      payment_reference = "",
      payment_proof = "",
      save_address = true,
    } = req.body || {}

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Your bag is empty." })
    }
    if (!customer_name?.trim() || !customer_phone?.trim()) {
      return res
        .status(400)
        .json({ error: "Customer name and phone number are required." })
    }
    if (!(shipping_method in SHIPPING_FEES) || shipping_method === "Store pickup") {
      return res.status(400).json({ error: "Invalid shipping method." })
    }
    if (!["Luzon", "Visayas", "Mindanao"].includes(shipping_area)) return res.status(400).json({ error: "Select Luzon, Visayas or Mindanao for the delivery address." })
    if (!["GCash", "Cash on delivery", "Bank transfer"].includes(payment_method)) {
      return res.status(400).json({ error: "Invalid payment method." })
    }
    if (payment_method === "Bank transfer" && !bank_name?.trim()) {
      return res
        .status(400)
        .json({ error: "Please select a bank for Bank transfer." })
    }

    const productIds = [...new Set(items.map((e) => Number(e.productId)))]
    const { data: dbProducts, error: prodErr } = await supabase
      .from("products")
      .select("*")
      .in("id", productIds)
    if (prodErr) throw prodErr

    const productMap = new Map((dbProducts || []).map((p) => [p.id, p]))
    const qtyByProduct = new Map()
    for (const entry of items) {
      const pid = Number(entry.productId)
      const q = Math.max(1, Math.floor(Number(entry.quantity) || 0))
      qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + q)
    }
    for (const [pid, totalQty] of qtyByProduct.entries()) {
      const product = productMap.get(pid)
      if (!product) {
        return res.status(404).json({ error: `Product #${pid} not found.` })
      }
      if (isBeadMix(product.category)) return res.status(400).json({ error: `${product.name} is no longer available as a finished product.` })
      if (Number(product.stock) < totalQty) {
        return res.status(400).json({
          error: `Not enough stock for ${product.name} (${product.stock} left).`,
        })
      }
    }

    const resolvedItems = []
    let subtotal = 0

    for (const entry of items) {
      const product = productMap.get(Number(entry.productId))
      const spec = extractProductSpec(product)
      const qty = Math.max(1, Math.floor(Number(entry.quantity) || 0))
      const materialChoice = String(entry.material_choice || "").trim()
      const sizeChoice = String(entry.size_choice || "").trim()
      const colorNote = String(entry.color_note || "").trim()
      const materialDelta =
        materialChoice in MATERIAL_PRICE_DELTAS
          ? MATERIAL_PRICE_DELTAS[materialChoice]
          : 0

      const unitPrice = +(Number(product.price) + materialDelta).toFixed(2)
      const lineTotal = +(unitPrice * qty).toFixed(2)
      subtotal = +(subtotal + lineTotal).toFixed(2)

      const customParts = [materialChoice, sizeChoice, colorNote].filter(Boolean)
      const displayName = customParts.length
        ? `${product.name} [Material: ${customParts.join(" · ")}]`
        : product.name

      resolvedItems.push({
        product,
        spec,
        quantity: qty,
        unitPrice,
        lineTotal,
        cleanProductName: product.name,
        cleanProductImage: resolveBucketImageUrl(product.image),
        displayName,
        materialChoice: materialChoice || spec.material_type,
        sizeChoice: sizeChoice || spec.size_dimensions,
        colorNote: colorNote || spec.color_design,
      })
    }

    const orderOrg = normalizeOrgName(
      org_name || resolvedItems[0]?.spec?.branch || STUDIO_BRANCHES[0],
    )
    const pricing = calculateOrderPricing(subtotal, shipping_area)
    const vatAmount = pricing.vat
    const shippingFee = pricing.shipping
    const total = pricing.total

    const paymentStatus =
      payment_method === "Cash on delivery"
        ? "Awaiting COD"
        : "Pending Verification"
    const orderNumber = `ML-${Math.floor(1050 + Math.random() * 8900)}-${Date.now().toString().slice(-3)}`
    const trackingNumber = generateTrackingNumber(shipping_method)

    const accountAddressParts = [
      req.user.street,
      req.user.barangay,
      req.user.city,
      req.user.province,
      req.user.postal_code,
    ].filter(Boolean)
    const accountAddress = accountAddressParts.length
      ? accountAddressParts.join(", ")
      : shipping_address?.trim() || "No saved account address"
    const customerIdInfo =
      req.user.id_type && req.user.id_number
        ? `${req.user.id_type}: ${req.user.id_number}`
        : ""

    const storedNotes = composeStoredAdminNotes("", "", {
      delivery_progress: "Order Placed",
      delivery_updated_at: new Date().toISOString(),
      delivery_history: [{ stage: "Order Placed", timestamp: new Date().toISOString() }],
      vat_rate: 0,
      vat_amount: vatAmount,
      discount_amount: pricing.discount,
      shipping_area,
      org_name: orderOrg,
      item_specs: resolvedItems.map((it) => ({
        product_id: it.product.id,
        material_choice: it.materialChoice,
        size_choice: it.sizeChoice,
        color_note: it.colorNote,
      })),
    })

    const { data: createdOrder, error: orderErr } = await supabase
      .from("orders")
      .insert({
        order_number: orderNumber,
        user_id: req.user.id,
        customer_name: customer_name.trim(),
        customer_email: req.user.email,
        customer_phone: customer_phone.trim(),
        shipping_method,
        shipping_address:
          shipping_address?.trim() || `Pickup at ${orderOrg}`,
        account_address: accountAddress,
        delivery_notes: delivery_notes.trim(),
        customer_id_info: customerIdInfo,
        payment_method,
        bank_name: payment_method === "Bank transfer" ? bank_name.trim() : "",
        payment_reference: payment_reference.trim(),
        payment_proof: payment_proof || "",
        payment_status: paymentStatus,
        order_status: "Pending",
        tracking_number: trackingNumber,
        admin_notes: storedNotes,
        subtotal,
        shipping_fee: shippingFee,
        total,
      })
      .select("*")
      .single()

    if (orderErr) throw orderErr

    // Store EXACT product.name & public HTTP-200 product_image so Super Admin resolves thumbnails!
    const orderItemsPayload = resolvedItems.map((item) => ({
      order_id: createdOrder.id,
      product_id: item.product.id,
      product_name: item.cleanProductName,
      product_image: item.cleanProductImage,
      unit_price: item.unitPrice,
      quantity: item.quantity,
      line_total: item.lineTotal,
    }))

    const { error: itemsErr } = await supabase
      .from("order_items")
      .insert(orderItemsPayload)
    if (itemsErr) throw itemsErr

    // Deduct finished product stock AND linked raw material stock
    for (const [pid, totalQty] of qtyByProduct.entries()) {
      const prod = productMap.get(pid)
      const nextStock = Math.max(0, Number(prod.stock) - totalQty)
      await supabase
        .from("products")
        .update({
          stock: nextStock,
          status: nextStock <= 0 ? "Out of Stock" : "Active",
        })
        .eq("id", pid)
    }
    for (const item of resolvedItems) {
      await adjustLinkedRawMaterialStock(
        item.materialChoice,
        item.spec.raw_material_sku,
        orderOrg,
        -item.quantity,
      )
    }

    await syncOrderStatusToTransactions(orderNumber)

    if (save_address && shipping_method !== "Store pickup" && req.body.address_parts) {
      const {
        street = "",
        barangay = "",
        city = "",
        province = "",
        postalCode = "",
        landmark = "",
      } = req.body.address_parts
      const addrTable =
        req.accountTable || ((await isSplitAccountsReady()) ? "customers" : "users")
      await supabase
        .from(addrTable)
        .update({
          phone: customer_phone.trim(),
          street,
          barangay,
          city,
          province,
          postal_code: postalCode,
          landmark,
        })
        .eq("id", req.user.id)
    }

    if (sessionId) {
      activeCarts.delete(String(sessionId))
    }

    const deltas = {}
    for (const [pid, totalQty] of qtyByProduct.entries()) {
      deltas[pid] = -totalQty
    }
    const boughtSummary = resolvedItems
      .map((item) => `${item.quantity}× ${item.displayName}`)
      .join(", ")

    broadcastLiveStock({
      id: `evt-${Date.now()}-buy`,
      type: "purchased",
      message: `Order ${orderNumber} (${orderOrg}) by ${customer_name.trim()}: ${boughtSummary} · Total ₱${total.toFixed(2)} (incl. 12% VAT ₱${vatAmount.toFixed(2)})`,
      productIds: [...qtyByProduct.keys()],
      deltas,
      timestamp: new Date().toISOString(),
    })

    const [orderWithItems] = await attachOrderItems([createdOrder])
    res.status(201).json({ order: orderWithItems })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to place order." })
  }
})

// Orders: Logged-in customer cancels their own order with a reason
app.post("/api/orders/:id/cancel", requireAuth, async (req, res) => {
  try {
    const orderId = Number(req.params.id)
    const reason = String(req.body?.reason || "").trim()
    if (!reason) {
      return res.status(400).json({
        error: "Please provide a reason for cancelling your order.",
      })
    }

    const { data: existing } = await supabase
      .from("orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle()

    const reqEmail = String(req.user.email || "").trim().toLowerCase()
    const orderEmail = String(existing?.customer_email || "")
      .trim()
      .toLowerCase()
    const ownsOrder =
      existing &&
      (Number(existing.user_id) === Number(req.user.id) ||
        (reqEmail && orderEmail && reqEmail === orderEmail))

    if (!ownsOrder) {
      return res.status(404).json({ error: "Order not found." })
    }
    const {
      admin_notes: cleanExistingNotes,
      meta,
      cancel_reason: existingCancelReason,
      is_cancelled_meta,
    } = extractCancelAndNotes(existing)
    const currentStatus = normalizeOrderStatusValue(existing.order_status, {
      cancel_reason: existingCancelReason,
      is_cancelled_meta,
    })
    if (currentStatus === "Cancelled") {
      return res.status(400).json({ error: "This order is already cancelled." })
    }
    if (!["Pending", "Processing"].includes(currentStatus)) {
      return res.status(400).json({
        error: `Orders that are already ${currentStatus} cannot be cancelled.`,
      })
    }

    const orderOrg = normalizeOrgName(meta?.org_name || STUDIO_BRANCHES[0])

    // Restore finished product stock AND raw material stock
    const { data: items } = await supabase
      .from("order_items")
      .select("*")
      .eq("order_id", orderId)
    const cancelDeltas = {}
    for (const item of items || []) {
      cancelDeltas[item.product_id] =
        (cancelDeltas[item.product_id] || 0) + Number(item.quantity)
      const { data: prod } = await supabase
        .from("products")
        .select("*")
        .eq("id", item.product_id)
        .maybeSingle()
      if (prod) {
        await supabase
          .from("products")
          .update({
            stock: Number(prod.stock) + Number(item.quantity),
            status: "Active",
          })
          .eq("id", item.product_id)
      }
      const parsed = parseOrderItemCustomization(item.product_name)
      const spec = prod ? extractProductSpec(prod) : {}
      await adjustLinkedRawMaterialStock(
        parsed.material_choice || spec.material_type,
        spec.raw_material_sku,
        orderOrg,
        Number(item.quantity),
      )
    }

    const nextMeta = withDeliveryProgress({
      ...(meta && typeof meta === "object" ? meta : {}),
      cancelled: true,
      cancel_reason: reason,
      cancelled_at: new Date().toISOString(),
    }, "Cancelled")
    const storedNotes = composeStoredAdminNotes(
      cleanExistingNotes,
      reason,
      nextMeta,
    )
    const nextPaymentStatus =
      existing.payment_status === "Paid" ? "Refunded" : existing.payment_status

    const orderUpdatePayload = {
      order_status: "Cancelled",
      payment_status: nextPaymentStatus,
      admin_notes: storedNotes,
      updated_at: new Date().toISOString(),
    }
    if (await hasOrdersCancelReasonColumn()) {
      orderUpdatePayload.cancel_reason = reason
    }

    const { data: updated, error } = await supabase
      .from("orders")
      .update(orderUpdatePayload)
      .eq("id", orderId)
      .select("*")
      .single()

    if (error) throw error
    await syncOrderStatusToTransactions(
      existing.order_number,
      "Cancelled",
      reason,
    )

    broadcastLiveStock({
      id: `evt-${Date.now()}-cancel`,
      type: "cancelled",
      message: `Order ${existing.order_number} cancelled by ${existing.customer_name} — finished & raw material stock restored (${reason})`,
      productIds: Object.keys(cancelDeltas).map(Number),
      deltas: cancelDeltas,
      timestamp: new Date().toISOString(),
    })
    const [orderWithItems] = await attachOrderItems([updated])
    res.json({ order: orderWithItems })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to cancel order." })
  }
})

app.get("/api/orders/my", requireAuth, async (req, res) => {
  try {
    const reqEmail = String(req.user.email || "").trim().toLowerCase()
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .order("placed_at", { ascending: false })
    if (error) throw error
    const myRows = (data || []).filter((o) => {
      const oEmail = String(o.customer_email || "").trim().toLowerCase()
      return (
        Number(o.user_id) === Number(req.user.id) ||
        (reqEmail && oEmail && reqEmail === oEmail)
      )
    })
    res.json({ orders: await attachOrderItems(myRows) })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to fetch orders." })
  }
})

app.get("/api/orders", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .order("placed_at", { ascending: false })
    if (error) throw error
    res.json({ orders: await attachOrderItems(data || []) })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to fetch orders." })
  }
})

app.patch("/api/orders/:id/delivery", requireAuth, requireAdmin, async (req, res) => {
  try {
    const stage = req.body?.delivery_progress
    if (!DELIVERY_STAGES.includes(stage) || stage === "Cancelled") {
      return res.status(400).json({ error: "Choose a valid delivery stage. Cancel orders using the order cancellation action." })
    }
    const { data: existing, error: readError } = await supabase.from("orders").select("*").eq("id", Number(req.params.id)).maybeSingle()
    if (readError) throw readError
    if (!existing) return res.status(404).json({ error: "Order not found." })
    const { meta, admin_notes, cancel_reason, is_cancelled_meta } = extractCancelAndNotes(existing)
    const status = normalizeOrderStatusValue(existing.order_status, { is_cancelled_meta, cancel_reason })
    if (["Cancelled", "Completed"].includes(status)) return res.status(400).json({ error: "This order is closed and its delivery progress cannot be changed." })
    const pickup = existing.shipping_method === "Store pickup"
    if ((pickup && ["Picked Up by Courier", "In Transit", "Out for Delivery", "Delivered"].includes(stage)) || (!pickup && stage === "Collected")) {
      return res.status(400).json({ error: "That stage does not match the order's delivery method." })
    }
    const nextMeta = withDeliveryProgress(meta, stage)
    const nextStatus = orderStatusForDelivery(status, stage)
    let query = supabase.from("orders").update({
      order_status: nextStatus,
      admin_notes: composeStoredAdminNotes(admin_notes, cancel_reason, nextMeta),
      updated_at: new Date().toISOString(),
    }).eq("id", existing.id).eq("order_status", existing.order_status)
    query = existing.admin_notes === null ? query.is("admin_notes", null) : query.eq("admin_notes", existing.admin_notes)
    const { data: updated, error } = await query.select("*").maybeSingle()
    if (error) throw error
    if (!updated) return res.status(409).json({ error: "This order was updated elsewhere. Refresh and try again." })
    if (normalizeOrderStatusValue(updated.order_status) !== nextStatus) throw new Error("The database did not save the delivery status. Refresh and try again.")
    await syncOrderStatusToTransactions(updated.order_number)
    const { data: confirmed, error: confirmError } = await supabase.from("orders").select("*").eq("id", updated.id).single()
    if (confirmError) throw confirmError
    if (normalizeOrderStatusValue(confirmed.order_status) !== nextStatus || extractCancelAndNotes(confirmed).meta.delivery_progress !== stage) {
      return res.status(409).json({ error: "The saved order was changed by another update. Refresh and try again." })
    }
    broadcastLiveStock({ id: `evt-${Date.now()}-delivery`, type: "purchased", message: `Delivery progress updated for ${updated.order_number}: ${stage}`, productIds: [], timestamp: new Date().toISOString() })
    const [order] = await attachOrderItems([confirmed])
    res.json({ order })
  } catch (err) {
    res.status(500).json({ error: err.message || "Could not save delivery progress." })
  }
})

app.patch("/api/orders/:id/status", requireAuth, requireAdmin, async (req, res) => {
  try {
    const orderId = Number(req.params.id)
    const { data: existing } = await supabase
      .from("orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle()
    if (!existing) return res.status(404).json({ error: "Order not found." })
    const {
      cancel_reason: existingCancelReason,
      admin_notes: existingCleanNotes,
      meta,
      is_cancelled_meta,
    } = extractCancelAndNotes(existing)
    const existingNormalizedStatus = normalizeOrderStatusValue(
      existing.order_status,
      {
        cancel_reason: existingCancelReason,
        is_cancelled_meta,
      },
    )
    if (existingNormalizedStatus === "Cancelled") {
      return res.status(400).json({
        error: "Cancelled transactions are locked and cannot be edited.",
      })
    }

    const { order_status, payment_status, tracking_number, admin_notes } =
      req.body || {}
    const validOrderStatuses = [
      "Pending",
      "Processing",
      "Shipped",
      "Completed",
      "Cancelled",
    ]
    const validPaymentStatuses = [
      "Pending Verification",
      "Awaiting COD",
      "Paid",
      "Refunded",
    ]

    const nextOrderStatus = validOrderStatuses.includes(order_status)
      ? order_status
      : existingNormalizedStatus
    if (existingNormalizedStatus === "Completed" && nextOrderStatus !== "Completed") {
      return res.status(400).json({ error: "Completed orders cannot be reopened." })
    }
    const nextPaymentStatus = validPaymentStatuses.includes(payment_status)
      ? payment_status
      : existing.payment_status

    const orderOrg = normalizeOrgName(meta?.org_name || STUDIO_BRANCHES[0])

    // Restore stock if transitioning into Cancelled from a non-cancelled status
    if (
      existingNormalizedStatus !== "Cancelled" &&
      nextOrderStatus === "Cancelled"
    ) {
      const { data: items } = await supabase
        .from("order_items")
        .select("*")
        .eq("order_id", orderId)
      for (const item of items || []) {
        const { data: prod } = await supabase
          .from("products")
          .select("*")
          .eq("id", item.product_id)
          .maybeSingle()
        if (prod) {
          await supabase
            .from("products")
            .update({
              stock: Number(prod.stock) + Number(item.quantity),
              status: "Active",
            })
            .eq("id", item.product_id)
        }
        const parsed = parseOrderItemCustomization(item.product_name)
        const spec = prod ? extractProductSpec(prod) : {}
        await adjustLinkedRawMaterialStock(
          parsed.material_choice || spec.material_type,
          spec.raw_material_sku,
          orderOrg,
          Number(item.quantity),
        )
      }
    }

    const nextCleanNotes =
      admin_notes !== undefined
        ? String(admin_notes).trim()
        : existingCleanNotes
    let nextMeta =
      nextOrderStatus === "Cancelled"
        ? {
            ...(meta && typeof meta === "object" ? meta : {}),
            cancelled: true,
            cancel_reason: existingCancelReason || "Cancelled by Studio Admin",
            cancelled_at: new Date().toISOString(),
          }
        : meta
    if (nextOrderStatus !== existingNormalizedStatus) {
      const stage = nextOrderStatus === "Cancelled" ? "Cancelled"
        : nextOrderStatus === "Completed" ? (existing.shipping_method === "Store pickup" ? "Collected" : "Delivered")
        : nextOrderStatus === "Shipped" ? "In Transit"
        : nextOrderStatus === "Processing" ? "Preparing Parcel" : "Order Placed"
      nextMeta = withDeliveryProgress(nextMeta, stage)
    }
    const finalCancelReason =
      nextOrderStatus === "Cancelled"
        ? existingCancelReason || "Cancelled by Studio Admin"
        : existingCancelReason
    const finalStoredNotes = composeStoredAdminNotes(
      nextCleanNotes,
      finalCancelReason,
      nextMeta,
    )

    const orderPatchPayload = {
      order_status: nextOrderStatus,
      payment_status: nextPaymentStatus,
      tracking_number:
        tracking_number !== undefined
          ? String(tracking_number).trim()
          : existing.tracking_number,
      admin_notes: finalStoredNotes,
      updated_at: new Date().toISOString(),
    }
    if (nextOrderStatus === "Cancelled" && (await hasOrdersCancelReasonColumn())) {
      orderPatchPayload.cancel_reason = finalCancelReason
    }

    let statusQuery = supabase
      .from("orders")
      .update(orderPatchPayload)
      .eq("id", orderId)
      .eq("order_status", existing.order_status)
    statusQuery = existing.admin_notes === null ? statusQuery.is("admin_notes", null) : statusQuery.eq("admin_notes", existing.admin_notes)
    const { data: updated, error } = await statusQuery.select("*").maybeSingle()

    if (error) throw error
    if (!updated) return res.status(409).json({ error: "This order changed in another session. Refresh before saving again." })
    await syncOrderStatusToTransactions(
      existing.order_number,
      nextOrderStatus,
      finalCancelReason,
    )
    const { data: confirmed, error: confirmError } = await supabase.from("orders").select("*").eq("id", orderId).single()
    if (confirmError) throw confirmError
    if (normalizeOrderStatusValue(confirmed.order_status, extractCancelAndNotes(confirmed)) !== nextOrderStatus) {
      return res.status(409).json({ error: "The order changed while saving. Refresh to see its latest status." })
    }

    broadcastLiveStock({
      id: `evt-${Date.now()}-status`,
      type: nextOrderStatus === "Cancelled" ? "cancelled" : "purchased",
      message: `Order ${updated.order_number} (${updated.customer_name}) updated to ${nextOrderStatus} · Payment: ${nextPaymentStatus}`,
      productIds: [],
      timestamp: new Date().toISOString(),
    })
    const [orderWithItems] = await attachOrderItems([confirmed])
    res.json({ order: orderWithItems })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to update order." })
  }
})

// ============================================================================
// Admin & Staff Dashboard Fact-Table Aggregations (With Organization Filtering)
// ============================================================================
app.get("/api/admin/dashboard", requireAuth, requireAdmin, async (req, res) => {
  try {
    const selectedOrg = String(req.query?.org || "").trim()
    const filterByOrg = Boolean(selectedOrg && selectedOrg !== "All")

    const splitReady = await isSplitAccountsReady()
    const customerCountQuery = splitReady
      ? supabase.from("customers").select("*", { count: "exact", head: true })
      : supabase
          .from("users")
          .select("*", { count: "exact", head: true })
          .eq("role", "customer")

    const [
      { data: rawOrders },
      { data: rawProducts },
      { data: rawMaterials },
      { count: totalCustomers },
    ] = await Promise.all([
      supabase
        .from("orders")
        .select("*")
        .order("placed_at", { ascending: false }),
      supabase.from("products").select("*").order("stock", { ascending: true }),
      supabase.from("materials").select("*").order("stock", { ascending: true }),
      customerCountQuery,
    ])

    const cartSummary = summarizeActiveCarts()
    const normalizedOrders = (rawOrders || []).map((o) => normalizeOrder(o, []))
    const normalizedProducts = (rawProducts || [])
      .filter((p) => p.status !== "Draft" && !isBeadMix(p.category))
      .map((p) => normalizeProduct(p, cartSummary))
    const normalizedMaterials = (rawMaterials || []).map(normalizeMaterial)

    // Discover all branches dynamically + canonical branches
    const branchSet = new Set(STUDIO_BRANCHES)
    for (const p of normalizedProducts) branchSet.add(p.org_name)
    for (const m of normalizedMaterials) branchSet.add(m.org_name)
    for (const o of normalizedOrders) branchSet.add(o.org_name)
    const branches = Array.from(branchSet)

    const branchSummaries = branches.map((orgName) => {
      const bOrders = normalizedOrders.filter(
        (o) => o.org_name === orgName && isCompletedSale(o),
      )
      const bProds = normalizedProducts.filter((p) => p.org_name === orgName)
      const bMats = normalizedMaterials.filter((m) => m.org_name === orgName)
      return {
        org_name: orgName,
        revenue: +bOrders.reduce((s, o) => s + o.total, 0).toFixed(2),
        vat: +bOrders.reduce((s, o) => s + o.vat_amount, 0).toFixed(2),
        orders: bOrders.length,
        products: bProds.length,
        lowStock: bProds.filter((p) => p.stock <= p.reorder_level).length,
        rawMaterials: bMats.length,
      }
    })

    const scopedOrders = filterByOrg
      ? normalizedOrders.filter((o) => o.org_name === selectedOrg)
      : normalizedOrders
    const scopedProducts = filterByOrg
      ? normalizedProducts.filter((p) => p.org_name === selectedOrg)
      : normalizedProducts
    const scopedMaterials = filterByOrg
      ? normalizedMaterials.filter((m) => m.org_name === selectedOrg)
      : normalizedMaterials

    const activeSalesOrders = scopedOrders.filter(isCompletedSale)
    const totalSales = +activeSalesOrders
      .reduce((sum, o) => sum + o.total, 0)
      .toFixed(2)
    const totalSubtotal = +activeSalesOrders
      .reduce((sum, o) => sum + o.subtotal, 0)
      .toFixed(2)
    const totalVat = +activeSalesOrders
      .reduce((sum, o) => sum + o.vat_amount, 0)
      .toFixed(2)

    const totalOrders = scopedOrders.length
    const pendingOrders = scopedOrders.filter((o) =>
      ["Pending", "Processing"].includes(o.order_status),
    ).length
    const pendingVerification = scopedOrders.filter(
      (o) =>
        o.order_status !== "Cancelled" &&
        o.payment_status === "Pending Verification",
    ).length
    const completedOrders = scopedOrders.filter(
      (o) => o.order_status === "Completed",
    ).length
    const cancelledOrders = scopedOrders.filter(
      (o) => o.order_status === "Cancelled",
    ).length

    // Multi-year 2023-2026 fact series
    const years = ["2023", "2024", "2025", "2026"]
    const yearlyMap = new Map(
      years.map((y) => [y, { year: y, revenue: 0, vat: 0, orders: 0 }]),
    )
    for (const o of activeSalesOrders) {
      const y = String(new Date(o.placed_at).getFullYear())
      if (!yearlyMap.has(y)) {
        yearlyMap.set(y, { year: y, revenue: 0, vat: 0, orders: 0 })
      }
      const bucket = yearlyMap.get(y)
      bucket.revenue = +(bucket.revenue + o.total).toFixed(2)
      bucket.vat = +(bucket.vat + o.vat_amount).toFixed(2)
      bucket.orders += 1
    }
    const yearlySales = Array.from(yearlyMap.values()).sort((a, b) =>
      a.year.localeCompare(b.year),
    )

    const lowStockProducts = scopedProducts.filter(
      (p) => p.stock <= p.reorder_level,
    )
    const lowStockMaterials = scopedMaterials.filter(
      (m) => m.stock <= m.reorder,
    )

    const recentRawIds = scopedOrders.slice(0, 8).map((o) => o.id)
    const recentRawRows = (rawOrders || []).filter((r) =>
      recentRawIds.includes(r.id),
    )
    const recentOrders = await attachOrderItems(recentRawRows)

    const distinctScopedCustomers = filterByOrg
      ? new Set(scopedOrders.map((o) => o.user_id)).size
      : totalCustomers || 0

    res.json({
      metrics: {
        totalSales,
        totalSubtotal,
        totalVat,
        totalOrders,
        pendingOrders,
        pendingVerification,
        completedOrders,
        cancelledOrders,
        totalCustomers: distinctScopedCustomers,
        totalProducts: scopedProducts.length,
        totalRawMaterials: scopedMaterials.length,
        lowStockCount: lowStockProducts.length,
        lowRawMaterialsCount: lowStockMaterials.length,
      },
      branches,
      branchSummaries,
      yearlySales,
      lowStockProducts,
      lowStockMaterials,
      recentOrders,
    })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load dashboard." })
  }
})

// Admin: Customers directory (`customers` table) with real order & branch aggregates
app.get("/api/admin/customers", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const splitReady = await isSplitAccountsReady()
    const customersQuery = splitReady
      ? supabase
          .from("customers")
          .select(
            "id, name, email, phone, street, barangay, city, province, postal_code, landmark, id_type, id_number, status, created_at",
          )
          .order("id", { ascending: false })
      : supabase
          .from("users")
          .select(
            "id, name, email, phone, street, barangay, city, province, postal_code, landmark, id_type, id_number, status, created_at",
          )
          .eq("role", "customer")
          .order("id", { ascending: false })

    const [{ data: users, error: uErr }, { data: orders, error: oErr }] =
      await Promise.all([
        customersQuery,
        supabase
          .from("orders")
          .select("user_id, total, order_status, placed_at, admin_notes"),
      ])

    if (uErr) throw uErr
    if (oErr) throw oErr

    const statsByUser = new Map()
    for (const o of orders || []) {
      const { meta, cancel_reason, is_cancelled_meta } = extractCancelAndNotes(o)
      const org = normalizeOrgName(meta?.org_name || STUDIO_BRANCHES[0])
      const resolvedStatus = normalizeOrderStatusValue(o.order_status, {
        cancel_reason,
        is_cancelled_meta,
      })
      const s = statsByUser.get(o.user_id) || {
        order_count: 0,
        total_spent: 0,
        last_order_at: null,
        orgCounts: {},
      }
      s.order_count += 1
      if (resolvedStatus !== "Cancelled") s.total_spent += Number(o.total)
      if (!s.last_order_at || o.placed_at > s.last_order_at) {
        s.last_order_at = o.placed_at
      }
      s.orgCounts[org] = (s.orgCounts[org] || 0) + 1
      statsByUser.set(o.user_id, s)
    }

    const customers = (users || [])
      .map((u) => {
        const s = statsByUser.get(u.id) || {
          order_count: 0,
          total_spent: 0,
          last_order_at: null,
          orgCounts: {},
        }
        const topOrg =
          Object.entries(s.orgCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ||
          STUDIO_BRANCHES[0]
        return {
          ...u,
          order_count: s.order_count,
          total_spent: +s.total_spent.toFixed(2),
          last_order_at: s.last_order_at,
          primary_org: topOrg,
        }
      })
      .sort((a, b) => b.total_spent - a.total_spent || b.id - a.id)

    res.json({ customers })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load customers." })
  }
})

// Admin: Staff & Admin list (`staff` table)
app.get("/api/admin/users", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const splitReady = await isSplitAccountsReady()
    const query = splitReady
      ? supabase
          .from("staff")
          .select("id, name, email, phone, street, barangay, city, province, postal_code, role, status, avatar, created_at")
          .order("id", { ascending: true })
      : supabase
          .from("users")
          .select("id, name, email, phone, street, barangay, city, province, postal_code, role, status, avatar, created_at")
          .in("role", ["admin", "staff"])
          .order("id", { ascending: true })

    const { data, error } = await query
    if (error) throw error
    res.json({ users: data || [] })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load staff." })
  }
})

// Owner Admin ONLY: Invite / create Staff member (`staff` table)
app.post(
  "/api/admin/users",
  requireAuth,
  requireOwnerAdmin,
  async (req, res) => {
    try {
      const { name, email, password = "staff123", phone = "", street = "", barangay = "", city = "", province = "", postal_code = "" } = req.body || {}
      if (!name?.trim() || !email?.trim()) {
        return res.status(400).json({ error: "Name and email are required." })
      }
      if (String(password).length < 6) return res.status(400).json({ error: "Password must be at least 6 characters." })
      const normalizedEmail = email.trim().toLowerCase()
      const { user: existing } = await findAccountByEmail(normalizedEmail)
      if (existing) {
        return res.status(409).json({ error: "Email already exists." })
      }

      const targetTable = (await isSplitAccountsReady()) ? "staff" : "users"
      const { data: created, error } = await supabase
        .from(targetTable)
        .insert({
          name: name.trim(),
          email: normalizedEmail,
          phone: String(phone).trim(),
          street: String(street).trim(),
          barangay: String(barangay).trim(),
          city: String(city).trim(),
          province: String(province).trim(),
          postal_code: String(postal_code).trim(),
          password_hash: hashPassword(password),
          role: "staff",
          avatar: "/assets/settings-avatar.jpg",
          status: "Active",
        })
        .select("id, name, email, phone, street, barangay, city, province, postal_code, role, status, avatar, created_at")
        .single()

      if (error?.code === "23505") return res.status(409).json({ error: "Email already exists." })
      if (error) throw error
      res.status(201).json({ user: created })
    } catch (err) {
      res
        .status(500)
        .json({ error: err.message || "Failed to create staff member." })
    }
  },
)

app.patch("/api/admin/users/:id", requireAuth, requireOwnerAdmin, async (req, res) => {
  try {
    const table = (await isSplitAccountsReady()) ? "staff" : "users"
    const { data: existing, error: readError } = await supabase.from(table).select("id, role").eq("id", req.params.id).maybeSingle()
    if (readError) throw readError
    if (!existing) return res.status(404).json({ error: "Staff member not found." })
    if (existing.role !== "staff") return res.status(403).json({ error: "Owner admin accounts cannot be changed here." })
    const name = String(req.body?.name || "").trim()
    const email = String(req.body?.email || "").trim().toLowerCase()
    const status = req.body?.status
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["Active", "Inactive"].includes(status)) return res.status(400).json({ error: "Enter a name, valid email and status." })
    const account = await findAccountByEmail(email)
    if (account.user && (account.table !== table || String(account.user.id) !== String(existing.id))) return res.status(409).json({ error: "Email already exists." })
    const contact = Object.fromEntries(["phone", "street", "barangay", "city", "province", "postal_code"].filter((field) => req.body?.[field] !== undefined).map((field) => [field, String(req.body[field] || "").trim()]))
    const { data, error } = await supabase.from(table).update({ name, email, status, ...contact }).eq("id", existing.id).eq("role", "staff").select("id, name, email, phone, street, barangay, city, province, postal_code, role, status, avatar, created_at").maybeSingle()
    if (error?.code === "23505") return res.status(409).json({ error: "Email already exists." })
    if (error) throw error
    if (!data) return res.status(409).json({ error: "Staff account changed. Refresh and try again." })
    res.json({ user: data })
  } catch (err) { res.status(500).json({ error: err.message || "Failed to update staff." }) }
})

app.delete("/api/admin/users/:id", requireAuth, requireOwnerAdmin, async (req, res) => {
  try {
    const table = (await isSplitAccountsReady()) ? "staff" : "users"
    const { data: existing, error: readError } = await supabase.from(table).select("id, role").eq("id", req.params.id).maybeSingle()
    if (readError) throw readError
    if (!existing) return res.status(404).json({ error: "Staff member not found." })
    if (existing.role !== "staff" || String(existing.id) === String(req.user.id)) return res.status(403).json({ error: "Owner admin accounts cannot be deleted." })
    const { data, error } = await supabase.from(table).delete().eq("id", existing.id).eq("role", "staff").select("id").maybeSingle()
    if (error) throw error
    if (!data) return res.status(409).json({ error: "Staff account changed. Refresh and try again." })
    res.json({ deleted: true })
  } catch (err) { res.status(500).json({ error: err.message || "Failed to delete staff." }) }
})

async function backfillMissingTrackingNumbers() {
  try {
    const { data: orders } = await supabase
      .from("orders")
      .select("id, shipping_method, tracking_number, order_status")
    for (const o of orders || []) {
      if (
        !String(o.tracking_number || "").trim() &&
        o.order_status !== "Cancelled"
      ) {
        await supabase
          .from("orders")
          .update({ tracking_number: generateTrackingNumber(o.shipping_method) })
          .eq("id", o.id)
      }
    }
  } catch (err) {
    console.warn("Tracking backfill check warning:", err.message)
  }
}

backfillMissingTrackingNumbers()

// Serve built Vite frontend (dist/) in production (e.g., Render Web Service)
const distDir = path.resolve(import.meta.dirname, "../dist")
const distIndex = path.join(distDir, "index.html")
if (fs.existsSync(distIndex)) {
  app.use("/assets", (req, res, next) => {
    if (!/\.(png|jpe?g|webp|gif)$/i.test(req.path)) return next()
    const candidate = path.join(distDir, "assets", req.path)
    try {
      const stat = fs.statSync(candidate)
      if (stat.isFile() && stat.size < 300) {
        const cleanRel = req.path.replace(/^\/+/, "")
        const bucketPath = cleanRel.startsWith("products/")
          ? path.posix.basename(cleanRel)
          : `brand/${path.posix.basename(cleanRel)}`
        return res.redirect(302, getProductBucketPublicUrl(bucketPath))
      }
    } catch {
      // fall through
    }
    next()
  })
  app.use(express.static(distDir))
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api")) {
      return res.sendFile(distIndex)
    }
    next()
  })
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `MiniLikha API server (Supabase) listening on http://localhost:${PORT}`,
  )
  const reconcile = () => transactionSync.reconcile().catch(error => console.error("[transaction-sync] Reconciliation failed:", error.message))
  reconcile()
  const syncTimer = setInterval(reconcile, 30000)
  syncTimer.unref()
})
