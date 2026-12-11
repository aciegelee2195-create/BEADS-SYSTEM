import "dotenv/config"
import fs from "node:fs"
import path from "node:path"
import express from "express"
import cors from "cors"
import { supabase, isSupabaseConfigured } from "./supabase.js"
import { hashPassword, signToken, verifyPassword, verifyToken } from "./auth.js"
import {
  ensureProductBucket,
  getProductBucketPublicUrl,
  listProductBucketImages,
  resolveBucketImageUrl,
  uploadDataUrlToProductBucket,
} from "./storage.js"

if (!isSupabaseConfigured || !supabase) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env. Please configure .env first.",
  )
  process.exit(1)
}

const app = express()
const PORT = Number(process.env.PORT || 3001)

app.use(cors())
app.use(express.json({ limit: "12mb" }))

ensureProductBucket().catch((err) => {
  console.warn("Product storage bucket check warning:", err.message)
})

const SHIPPING_FEES = {
  "Store pickup": 0,
  "SPX Express": 85,
  "J&T Express": 95,
  "LBC Express": 120,
}

// ============================================================================
// Live Stock Monitoring Hub (Active Customer Bags + Real-Time SSE Stream)
// ============================================================================
const ACTIVE_CART_TTL_MS = 5 * 60 * 1000
const activeCarts = new Map() // sessionId -> { buyerName, stage, items: { [productId]: qty }, updatedAt }
const stockEvents = [] // recent LiveStockEvent[]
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

const CANCEL_PREFIX_RE = /^\[\[CANCEL_REASON:([\s\S]*?)\]\]\n?/

function extractCancelAndNotes(row) {
  const rawNotes = String(row?.admin_notes || "")
  const match = CANCEL_PREFIX_RE.exec(rawNotes)
  const embeddedReason = match ? match[1].trim() : ""
  const cleanNotes = match ? rawNotes.slice(match[0].length).trim() : rawNotes
  const cancelReason = String(row?.cancel_reason || embeddedReason || "").trim()
  return { cancel_reason: cancelReason, admin_notes: cleanNotes }
}

function composeStoredAdminNotes(cleanNotes, cancelReason) {
  const reason = String(cancelReason || "").trim()
  const notes = String(cleanNotes || "").trim()
  if (!reason) return notes
  return notes
    ? `[[CANCEL_REASON:${reason}]]\n${notes}`
    : `[[CANCEL_REASON:${reason}]]`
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
  return {
    ...p,
    image: resolveBucketImageUrl(p.image),
    price: Number(p.price),
    stock: Number(p.stock),
    reorder_level: Number(p.reorder_level),
    in_carts: active ? active.qty : 0,
    active_buyers: active ? Array.from(active.buyers) : [],
  }
}

function normalizeOrder(o, items = []) {
  const { cancel_reason, admin_notes } = extractCancelAndNotes(o)
  return {
    ...o,
    cancel_reason,
    admin_notes,
    subtotal: Number(o.subtotal),
    shipping_fee: Number(o.shipping_fee),
    total: Number(o.total),
    items: items.map((i) => ({
      ...i,
      product_image: resolveBucketImageUrl(i.product_image),
      unit_price: Number(i.unit_price),
      quantity: Number(i.quantity),
      line_total: Number(i.line_total),
    })),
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
    return res.status(403).json({ error: "Admin access required." })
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
      // Broadcast silent stock sync only — do NOT log add-to-cart in transaction history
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
    res.status(201).json({ token, user: sanitizeUser({ ...user, role: "customer" }) })
  } catch (err) {
    res.status(500).json({ error: err.message || "Registration failed." })
  }
})

// Auth: Login
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {}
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
    const token = signToken({ userId: user.id, role: user.role, table })
    res.json({ token, user: sanitizeUser(user) })
  } catch (err) {
    res.status(500).json({ error: err.message || "Login failed." })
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

    // Email change (must stay unique)
    if (email !== undefined) {
      const nextEmail = String(email).trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        return res.status(400).json({ error: "Please enter a valid email address." })
      }
      if (nextEmail !== req.user.email) {
        const { user: taken } = await findAccountByEmail(nextEmail)
        if (taken) {
          return res.status(409).json({ error: "That email is already used by another account." })
        }
        extra.email = nextEmail
      }
    }

    // Password change (requires current password)
    if (newPassword) {
      if (!currentPassword || !verifyPassword(currentPassword, req.user.password_hash)) {
        return res.status(400).json({ error: "Current password is incorrect." })
      }
      if (String(newPassword).length < 6) {
        return res.status(400).json({ error: "New password must be at least 6 characters." })
      }
      extra.password_hash = hashPassword(String(newPassword))
    }

    // Profile photo upload to Supabase Storage bucket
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

// Products: Public list (storefront & admin)
app.get("/api/products", async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("id", { ascending: true })
    if (error) throw error
    const cartSummary = summarizeActiveCarts()
    res.json({
      products: (data || []).map((p) => normalizeProduct(p, cartSummary)),
    })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load products." })
  }
})

// Products: Retrieve all stored product images directly from Supabase Storage bucket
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

// Products: Upload image directly to Supabase Storage bucket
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

// Products: Admin create (uploads picture to Supabase bucket + saves product to DB)
app.post("/api/products", requireAuth, requireAdmin, async (req, res) => {
  try {
    const {
      sku,
      name,
      category,
      price,
      stock = 15,
      reorder_level = 10,
      image = "",
      imageDataUrl = "",
      imageFileName = "",
      badge = "",
      description = "",
    } = req.body || {}
    if (!name?.trim() || !category?.trim() || Number(price) <= 0) {
      return res.status(400).json({
        error: "Product name, category, and positive price are required.",
      })
    }
    const finalSku = sku?.trim() || `ML-${Date.now().toString().slice(-6)}`
    const numericStock = Math.max(0, Number(stock) || 0)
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
    }

    const { data: product, error } = await supabase
      .from("products")
      .insert({
        sku: finalSku,
        name: name.trim(),
        category: category.trim(),
        price: Number(price),
        stock: numericStock,
        reorder_level: Math.max(1, Number(reorder_level) || 10),
        image: finalImageUrl,
        badge: badge.trim(),
        description: description.trim(),
        status,
      })
      .select("*")
      .single()

    if (error) return res.status(400).json({ error: error.message })
    const normalized = normalizeProduct(product)
    broadcastLiveStock({
      id: `evt-${Date.now()}-new`,
      type: "restocked",
      message: `Admin added new product: ${normalized.name} (${normalized.stock} in stock)`,
      productIds: [normalized.id],
      timestamp: new Date().toISOString(),
    })
    res.status(201).json({ product: normalized })
  } catch (err) {
    res.status(500).json({ error: err.message || "Could not create product." })
  }
})

// Products: Admin update (uploads new picture to Supabase bucket if provided + updates DB)
app.put("/api/products/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id)
    const { data: existing } = await supabase
      .from("products")
      .select("*")
      .eq("id", id)
      .maybeSingle()
    if (!existing) return res.status(404).json({ error: "Product not found." })

    const {
      sku,
      name,
      category,
      price,
      stock,
      reorder_level,
      image,
      imageDataUrl,
      imageFileName,
      badge,
      description,
      status,
    } = req.body || {}
    const nextStock =
      stock !== undefined ? Math.max(0, Number(stock)) : Number(existing.stock)
    const nextStatus = status || (nextStock === 0 ? "Out of Stock" : "Active")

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

    const { data: product, error } = await supabase
      .from("products")
      .update({
        sku: sku?.trim() || existing.sku,
        name: name?.trim() || existing.name,
        category: category?.trim() || existing.category,
        price: price !== undefined ? Number(price) : Number(existing.price),
        stock: nextStock,
        reorder_level:
          reorder_level !== undefined
            ? Number(reorder_level)
            : Number(existing.reorder_level),
        image: nextImage,
        badge: badge !== undefined ? badge.trim() : existing.badge,
        description:
          description !== undefined ? description.trim() : existing.description,
        status: nextStatus,
      })
      .eq("id", id)
      .select("*")
      .single()

    if (error) throw error
    const normalized = normalizeProduct(product)
    const stockDelta = Number(product.stock) - Number(existing.stock)
    broadcastLiveStock(
      stockDelta !== 0
        ? {
            id: `evt-${Date.now()}-upd`,
            type: "restocked",
            message: `Admin updated ${normalized.name} stock: ${existing.stock} → ${normalized.stock} (${stockDelta > 0 ? `+${stockDelta}` : stockDelta})`,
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

// Products: Admin delete
app.delete("/api/products/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id)
    const { data: existing } = await supabase
      .from("products")
      .select("id")
      .eq("id", id)
      .maybeSingle()
    if (!existing) return res.status(404).json({ error: "Product not found." })

    const { count } = await supabase
      .from("order_items")
      .select("*", { count: "exact", head: true })
      .eq("product_id", id)

    if ((count || 0) > 0) {
      await supabase
        .from("products")
        .update({ status: "Draft", stock: 0 })
        .eq("id", id)
      return res.json({
        archived: true,
        message: "Product has existing orders and was archived instead.",
      })
    }

    await supabase.from("products").delete().eq("id", id)
    res.json({ deleted: true })
  } catch (err) {
    res.status(500).json({ error: err.message || "Could not delete product." })
  }
})

// Orders: Customer places order (persisted to their account + sent to Admin)
app.post("/api/orders", requireAuth, async (req, res) => {
  try {
    const {
      items,
      sessionId = "",
      customer_name,
      customer_phone,
      shipping_method,
      shipping_address,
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
    if (!(shipping_method in SHIPPING_FEES)) {
      return res.status(400).json({ error: "Invalid shipping method." })
    }
    if (!["GCash", "Cash on delivery", "Bank transfer"].includes(payment_method)) {
      return res.status(400).json({ error: "Invalid payment method." })
    }
    if (payment_method === "Bank transfer" && !bank_name?.trim()) {
      return res
        .status(400)
        .json({ error: "Please select a bank for Bank transfer." })
    }

    const productIds = items.map((e) => Number(e.productId))
    const { data: dbProducts, error: prodErr } = await supabase
      .from("products")
      .select("*")
      .in("id", productIds)
    if (prodErr) throw prodErr

    const productMap = new Map((dbProducts || []).map((p) => [p.id, p]))
    const resolvedItems = []
    let subtotal = 0

    for (const entry of items) {
      const product = productMap.get(Number(entry.productId))
      const qty = Math.max(1, Math.floor(Number(entry.quantity) || 0))
      if (!product) {
        return res
          .status(404)
          .json({ error: `Product #${entry.productId} not found.` })
      }
      if (Number(product.stock) < qty) {
        return res.status(400).json({
          error: `Not enough stock for ${product.name} (${product.stock} left).`,
        })
      }
      const unitPrice = Number(product.price)
      const lineTotal = unitPrice * qty
      subtotal += lineTotal
      resolvedItems.push({ product, quantity: qty, unitPrice, lineTotal })
    }

    const shippingFee = subtotal >= 1000 ? 0 : SHIPPING_FEES[shipping_method]
    const total = subtotal + shippingFee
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

    const { data: createdOrder, error: orderErr } = await supabase
      .from("orders")
      .insert({
        order_number: orderNumber,
        user_id: req.user.id,
        customer_name: customer_name.trim(),
        customer_email: req.user.email,
        customer_phone: customer_phone.trim(),
        shipping_method,
        shipping_address: shipping_address?.trim() || "Pickup at MiniLikha Studio",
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
        admin_notes: "",
        subtotal,
        shipping_fee: shippingFee,
        total,
      })
      .select("*")
      .single()

    if (orderErr) throw orderErr

    const orderItemsPayload = resolvedItems.map((item) => ({
      order_id: createdOrder.id,
      product_id: item.product.id,
      product_name: item.product.name,
      product_image: item.product.image,
      unit_price: item.unitPrice,
      quantity: item.quantity,
      line_total: item.lineTotal,
    }))

    const { error: itemsErr } = await supabase
      .from("order_items")
      .insert(orderItemsPayload)
    if (itemsErr) throw itemsErr

    for (const item of resolvedItems) {
      const nextStock = Math.max(0, Number(item.product.stock) - item.quantity)
      await supabase
        .from("products")
        .update({
          stock: nextStock,
          status: nextStock <= 0 ? "Out of Stock" : "Active",
        })
        .eq("id", item.product.id)
    }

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
    const boughtSummary = resolvedItems
      .map((item) => {
        const left = Math.max(0, Number(item.product.stock) - item.quantity)
        deltas[item.product.id] = -item.quantity
        return `${item.quantity}× ${item.product.name} (${left} left)`
      })
      .join(", ")

    broadcastLiveStock({
      id: `evt-${Date.now()}-buy`,
      type: "purchased",
      message: `Order ${orderNumber} by ${customer_name.trim()}: ${boughtSummary}`,
      productIds: resolvedItems.map((i) => i.product.id),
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

    if (!existing || Number(existing.user_id) !== Number(req.user.id)) {
      return res.status(404).json({ error: "Order not found." })
    }
    if (existing.order_status === "Cancelled") {
      return res.status(400).json({ error: "This order is already cancelled." })
    }
    if (!["Pending", "Processing"].includes(existing.order_status)) {
      return res.status(400).json({
        error: `Orders that are already ${existing.order_status} cannot be cancelled.`,
      })
    }

    // Restore stock for each item in the cancelled order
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
        .select("stock")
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
    }

    const { admin_notes: cleanExistingNotes } = extractCancelAndNotes(existing)
    const storedNotes = composeStoredAdminNotes(cleanExistingNotes, reason)
    const nextPaymentStatus =
      existing.payment_status === "Paid" ? "Refunded" : existing.payment_status

    const { data: updated, error } = await supabase
      .from("orders")
      .update({
        order_status: "Cancelled",
        payment_status: nextPaymentStatus,
        admin_notes: storedNotes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId)
      .select("*")
      .single()

    if (error) throw error
    broadcastLiveStock({
      id: `evt-${Date.now()}-cancel`,
      type: "cancelled",
      message: `Order ${existing.order_number} cancelled by ${existing.customer_name} — stock restored (${reason})`,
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

// Orders: Logged-in customer's own order history
app.get("/api/orders/my", requireAuth, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .eq("user_id", req.user.id)
      .order("id", { ascending: false })
    if (error) throw error
    res.json({ orders: await attachOrderItems(data || []) })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to fetch orders." })
  }
})

// Orders: Admin views ALL orders & receipts
app.get("/api/orders", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .order("id", { ascending: false })
    if (error) throw error
    res.json({ orders: await attachOrderItems(data || []) })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to fetch orders." })
  }
})

// Orders: Admin processes order & receipt
app.patch("/api/orders/:id/status", requireAuth, requireAdmin, async (req, res) => {
  try {
    const orderId = Number(req.params.id)
    const { data: existing } = await supabase
      .from("orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle()
    if (!existing) return res.status(404).json({ error: "Order not found." })
    if (existing.order_status === "Cancelled") {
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
      : existing.order_status
    const nextPaymentStatus = validPaymentStatuses.includes(payment_status)
      ? payment_status
      : existing.payment_status

    // Restore stock if transitioning into Cancelled from a non-cancelled status
    if (existing.order_status !== "Cancelled" && nextOrderStatus === "Cancelled") {
      const { data: items } = await supabase
        .from("order_items")
        .select("*")
        .eq("order_id", orderId)
      for (const item of items || []) {
        const { data: prod } = await supabase
          .from("products")
          .select("stock")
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
      }
    }

    const {
      cancel_reason: existingCancelReason,
      admin_notes: existingCleanNotes,
    } = extractCancelAndNotes(existing)
    const nextCleanNotes =
      admin_notes !== undefined
        ? String(admin_notes).trim()
        : existingCleanNotes
    const finalStoredNotes = composeStoredAdminNotes(
      nextCleanNotes,
      existingCancelReason,
    )

    const { data: updated, error } = await supabase
      .from("orders")
      .update({
        order_status: nextOrderStatus,
        payment_status: nextPaymentStatus,
        tracking_number:
          tracking_number !== undefined
            ? String(tracking_number).trim()
            : existing.tracking_number,
        admin_notes: finalStoredNotes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId)
      .select("*")
      .single()

    if (error) throw error
    broadcastLiveStock({
      id: `evt-${Date.now()}-status`,
      type: nextOrderStatus === "Cancelled" ? "cancelled" : "purchased",
      message: `Order ${updated.order_number} (${updated.customer_name}) updated to ${nextOrderStatus} · Payment: ${nextPaymentStatus}`,
      productIds: [],
      timestamp: new Date().toISOString(),
    })
    const [orderWithItems] = await attachOrderItems([updated])
    res.json({ order: orderWithItems })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to update order." })
  }
})

// Admin: Dashboard summary
app.get("/api/admin/dashboard", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const splitReady = await isSplitAccountsReady()
    const customerCountQuery = splitReady
      ? supabase.from("customers").select("*", { count: "exact", head: true })
      : supabase
          .from("users")
          .select("*", { count: "exact", head: true })
          .eq("role", "customer")

    const [{ data: orders }, { data: products }, { count: totalCustomers }] =
      await Promise.all([
        supabase
          .from("orders")
          .select("*")
          .order("id", { ascending: false }),
        supabase.from("products").select("*").order("stock", { ascending: true }),
        customerCountQuery,
      ])

    const allOrders = orders || []
    const totalSales = allOrders
      .filter((o) => o.order_status !== "Cancelled")
      .reduce((sum, o) => sum + Number(o.total), 0)
    const totalOrders = allOrders.length
    const pendingOrders = allOrders.filter((o) =>
      ["Pending", "Processing"].includes(o.order_status),
    ).length
    const pendingVerification = allOrders.filter(
      (o) => o.payment_status === "Pending Verification",
    ).length
    const completedOrders = allOrders.filter(
      (o) => o.order_status === "Completed",
    ).length
    const cancelledOrders = allOrders.filter(
      (o) => o.order_status === "Cancelled",
    ).length
    const cartSummary = summarizeActiveCarts()
    const lowStockProducts = (products || [])
      .filter((p) => Number(p.stock) <= Number(p.reorder_level))
      .map((p) => normalizeProduct(p, cartSummary))
    const recentOrders = await attachOrderItems(allOrders.slice(0, 6))

    res.json({
      metrics: {
        totalSales,
        totalOrders,
        pendingOrders,
        pendingVerification,
        completedOrders,
        cancelledOrders,
        totalCustomers: totalCustomers || 0,
      },
      lowStockProducts,
      recentOrders,
    })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load dashboard." })
  }
})

// Admin: Customers directory (`customers` table) with real order aggregates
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
          .select("user_id, total, order_status, placed_at"),
      ])

    if (uErr) throw uErr
    if (oErr) throw oErr

    const statsByUser = new Map()
    for (const o of orders || []) {
      const s = statsByUser.get(o.user_id) || {
        order_count: 0,
        total_spent: 0,
        last_order_at: null,
      }
      s.order_count += 1
      if (o.order_status !== "Cancelled") s.total_spent += Number(o.total)
      if (!s.last_order_at || o.placed_at > s.last_order_at) {
        s.last_order_at = o.placed_at
      }
      statsByUser.set(o.user_id, s)
    }

    const customers = (users || [])
      .map((u) => {
        const s = statsByUser.get(u.id) || {
          order_count: 0,
          total_spent: 0,
          last_order_at: null,
        }
        return { ...u, ...s }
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
          .select("id, name, email, role, status, avatar, created_at")
          .order("id", { ascending: true })
      : supabase
          .from("users")
          .select("id, name, email, role, status, avatar, created_at")
          .in("role", ["admin", "staff"])
          .order("id", { ascending: true })

    const { data, error } = await query
    if (error) throw error
    res.json({ users: data || [] })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load staff." })
  }
})

// Admin: Invite / create Staff member (`staff` table)
app.post("/api/admin/users", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { name, email, password = "minilikha" } = req.body || {}
    if (!name?.trim() || !email?.trim()) {
      return res.status(400).json({ error: "Name and email are required." })
    }
    const normalizedEmail = email.trim().toLowerCase()
    const { user: existing } = await findAccountByEmail(normalizedEmail)
    if (existing) return res.status(409).json({ error: "Email already exists." })

    const targetTable = (await isSplitAccountsReady()) ? "staff" : "users"
    const { data: created, error } = await supabase
      .from(targetTable)
      .insert({
        name: name.trim(),
        email: normalizedEmail,
        password_hash: hashPassword(password),
        role: "staff",
        avatar: "/assets/settings-avatar.jpg",
        status: "Active",
      })
      .select("id, name, email, role, status, avatar, created_at")
      .single()

    if (error) throw error
    res.status(201).json({ user: created })
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to create staff member." })
  }
})

async function backfillMissingTrackingNumbers() {
  try {
    const { data: orders } = await supabase
      .from("orders")
      .select("id, shipping_method, tracking_number, order_status")
    for (const o of orders || []) {
      if (!String(o.tracking_number || "").trim() && o.order_status !== "Cancelled") {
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
  // If host (e.g. Render) cloned Git LFS pointers (< 300 bytes) instead of binary images, redirect to Supabase bucket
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
  console.log(`MiniLikha API server (Supabase) listening on http://localhost:${PORT}`)
})
