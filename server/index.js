import express from "express"
import cors from "cors"
import { db } from "./db.js"
import { hashPassword, signToken, verifyPassword, verifyToken } from "./auth.js"

const app = express()
const PORT = Number(process.env.PORT || 3001)

app.use(cors())
app.use(express.json({ limit: "6mb" }))

const SHIPPING_FEES = {
  "Store pickup": 0,
  "SPX Express": 85,
  "J&T Express": 95,
  "LBC Express": 120,
}

function sanitizeUser(row) {
  if (!row) return null
  const { password_hash, ...safe } = row
  return safe
}

function attachOrderItems(orderRows) {
  if (!orderRows.length) return []
  const getItems = db.prepare("SELECT * FROM order_items WHERE order_id = ?")
  return orderRows.map((order) => ({
    ...order,
    items: getItems.all(order.id),
  }))
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || ""
  const token = header.startsWith("Bearer ") ? header.slice(7) : ""
  const payload = verifyToken(token)
  if (!payload) {
    return res.status(401).json({ error: "Please sign in to continue." })
  }
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(payload.userId)
  if (!user || user.status !== "Active") {
    return res.status(401).json({ error: "Account not found or inactive." })
  }
  req.user = user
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
  res.json({ ok: true, service: "minilikha-api" })
})

// Auth: Register customer
app.post("/api/auth/register", (req, res) => {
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
    return res.status(400).json({ error: "Name, valid email, and password (min 4 chars) are required." })
  }
  const normalizedEmail = email.trim().toLowerCase()
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(normalizedEmail)
  if (existing) {
    return res.status(409).json({ error: "An account with this email already exists." })
  }

  const now = new Date().toISOString()
  const result = db.prepare(`
    INSERT INTO users (
      name, email, password_hash, role, phone, street, barangay, city, province, postal_code, landmark, id_type, id_number, avatar, status, created_at
    )
    VALUES (?, ?, ?, 'customer', ?, ?, ?, ?, ?, ?, ?, ?, ?, '/assets/settings-avatar.jpg', 'Active', ?)
  `).run(
    name.trim(),
    normalizedEmail,
    hashPassword(password),
    phone.trim(),
    street.trim(),
    barangay.trim(),
    city.trim(),
    province.trim(),
    postal_code.trim(),
    landmark.trim(),
    id_type.trim(),
    id_number.trim(),
    now,
  )

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(result.lastInsertRowid)
  const token = signToken({ userId: user.id, role: user.role })
  res.status(201).json({ token, user: sanitizeUser(user) })
})

// Auth: Login
app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {}
  if (!email?.trim() || !password) {
    return res.status(400).json({ error: "Email and password are required." })
  }
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email.trim().toLowerCase())
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: "Invalid email or password." })
  }
  if (user.status !== "Active") {
    return res.status(403).json({ error: "This account is currently inactive." })
  }
  const token = signToken({ userId: user.id, role: user.role })
  res.json({ token, user: sanitizeUser(user) })
})

// Auth: Current user
app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) })
})

// Auth: Update profile
app.put("/api/auth/profile", requireAuth, (req, res) => {
  const { name, phone, street, barangay, city, province, postal_code, landmark, id_type, id_number } = req.body || {}
  db.prepare(`
    UPDATE users
    SET name = ?, phone = ?, street = ?, barangay = ?, city = ?, province = ?, postal_code = ?, landmark = ?, id_type = ?, id_number = ?
    WHERE id = ?
  `).run(
    name?.trim() || req.user.name,
    phone?.trim() ?? req.user.phone,
    street?.trim() ?? req.user.street,
    barangay?.trim() ?? req.user.barangay,
    city?.trim() ?? req.user.city,
    province?.trim() ?? req.user.province,
    postal_code?.trim() ?? req.user.postal_code,
    landmark?.trim() ?? req.user.landmark,
    id_type?.trim() ?? req.user.id_type,
    id_number?.trim() ?? req.user.id_number,
    req.user.id,
  )
  const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id)
  res.json({ user: sanitizeUser(updated) })
})

// Products: Public list (storefront & admin)
app.get("/api/products", (_req, res) => {
  const rows = db.prepare("SELECT * FROM products ORDER BY id ASC").all()
  res.json({ products: rows })
})

// Products: Admin create
app.post("/api/products", requireAuth, requireAdmin, (req, res) => {
  const { sku, name, category, price, stock = 15, reorder_level = 10, image = "/assets/products/bead-mix.jpg", badge = "", description = "" } = req.body || {}
  if (!name?.trim() || !category?.trim() || Number(price) <= 0) {
    return res.status(400).json({ error: "Product name, category, and positive price are required." })
  }
  const finalSku = sku?.trim() || `ML-${Date.now().toString().slice(-6)}`
  const numericStock = Math.max(0, Number(stock) || 0)
  const status = numericStock === 0 ? "Out of Stock" : "Active"
  const now = new Date().toISOString()

  try {
    const result = db.prepare(`
      INSERT INTO products (sku, name, category, price, stock, reorder_level, image, badge, description, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      finalSku,
      name.trim(),
      category.trim(),
      Number(price),
      numericStock,
      Math.max(1, Number(reorder_level) || 10),
      image.trim() || "/assets/products/bead-mix.jpg",
      badge.trim(),
      description.trim(),
      status,
      now,
    )
    const product = db.prepare("SELECT * FROM products WHERE id = ?").get(result.lastInsertRowid)
    res.status(201).json({ product })
  } catch (err) {
    res.status(400).json({ error: err.message || "Could not create product." })
  }
})

// Products: Admin update
app.put("/api/products/:id", requireAuth, requireAdmin, (req, res) => {
  const existing = db.prepare("SELECT * FROM products WHERE id = ?").get(Number(req.params.id))
  if (!existing) return res.status(404).json({ error: "Product not found." })

  const { sku, name, category, price, stock, reorder_level, image, badge, description, status } = req.body || {}
  const nextStock = stock !== undefined ? Math.max(0, Number(stock)) : existing.stock
  const nextStatus = status || (nextStock === 0 ? "Out of Stock" : "Active")

  db.prepare(`
    UPDATE products
    SET sku = ?, name = ?, category = ?, price = ?, stock = ?, reorder_level = ?, image = ?, badge = ?, description = ?, status = ?
    WHERE id = ?
  `).run(
    sku?.trim() || existing.sku,
    name?.trim() || existing.name,
    category?.trim() || existing.category,
    price !== undefined ? Number(price) : existing.price,
    nextStock,
    reorder_level !== undefined ? Number(reorder_level) : existing.reorder_level,
    image?.trim() || existing.image,
    badge !== undefined ? badge.trim() : existing.badge,
    description !== undefined ? description.trim() : existing.description,
    nextStatus,
    existing.id,
  )

  const product = db.prepare("SELECT * FROM products WHERE id = ?").get(existing.id)
  res.json({ product })
})

// Products: Admin delete
app.delete("/api/products/:id", requireAuth, requireAdmin, (req, res) => {
  const existing = db.prepare("SELECT * FROM products WHERE id = ?").get(Number(req.params.id))
  if (!existing) return res.status(404).json({ error: "Product not found." })
  const usedInOrder = db.prepare("SELECT COUNT(*) AS count FROM order_items WHERE product_id = ?").get(existing.id).count
  if (usedInOrder > 0) {
    db.prepare("UPDATE products SET status = 'Draft', stock = 0 WHERE id = ?").run(existing.id)
    return res.json({ archived: true, message: "Product has existing orders and was archived instead." })
  }
  db.prepare("DELETE FROM products WHERE id = ?").run(existing.id)
  res.json({ deleted: true })
})

// Orders: Customer places order (persisted to their account + sent to Admin)
app.post("/api/orders", requireAuth, (req, res) => {
  const {
    items,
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
    return res.status(400).json({ error: "Customer name and phone number are required." })
  }
  if (!(shipping_method in SHIPPING_FEES)) {
    return res.status(400).json({ error: "Invalid shipping method." })
  }
  if (!["GCash", "Cash on delivery", "Bank transfer"].includes(payment_method)) {
    return res.status(400).json({ error: "Invalid payment method." })
  }
  if (payment_method === "Bank transfer" && !bank_name?.trim()) {
    return res.status(400).json({ error: "Please select a bank for Bank transfer." })
  }

  const getProduct = db.prepare("SELECT * FROM products WHERE id = ?")
  const resolvedItems = []
  let subtotal = 0

  for (const entry of items) {
    const product = getProduct.get(Number(entry.productId))
    const qty = Math.max(1, Math.floor(Number(entry.quantity) || 0))
    if (!product) {
      return res.status(404).json({ error: `Product #${entry.productId} not found.` })
    }
    if (product.stock < qty) {
      return res.status(400).json({
        error: `Not enough stock for ${product.name} (${product.stock} left).`,
      })
    }
    const lineTotal = product.price * qty
    subtotal += lineTotal
    resolvedItems.push({ product, quantity: qty, lineTotal })
  }

  const shippingFee = subtotal >= 1000 ? 0 : SHIPPING_FEES[shipping_method]
  const total = subtotal + shippingFee
  const paymentStatus =
    payment_method === "Cash on delivery" ? "Awaiting COD" : "Pending Verification"
  const orderNumber = `ML-${Math.floor(1050 + Math.random() * 8900)}-${Date.now().toString().slice(-3)}`
  const now = new Date().toISOString()

  try {
    db.exec("BEGIN IMMEDIATE")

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

    const insertOrder = db.prepare(`
      INSERT INTO orders (
        order_number, user_id, customer_name, customer_email, customer_phone,
        shipping_method, shipping_address, account_address, delivery_notes, customer_id_info,
        payment_method, bank_name, payment_reference,
        payment_proof, payment_status, order_status, tracking_number, admin_notes,
        subtotal, shipping_fee, total, placed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', '', '', ?, ?, ?, ?, ?)
    `)

    const orderResult = insertOrder.run(
      orderNumber,
      req.user.id,
      customer_name.trim(),
      req.user.email,
      customer_phone.trim(),
      shipping_method,
      shipping_address?.trim() || "Pickup at MiniLikha Studio",
      accountAddress,
      delivery_notes.trim(),
      customerIdInfo,
      payment_method,
      payment_method === "Bank transfer" ? bank_name.trim() : "",
      payment_reference.trim(),
      payment_proof || "",
      paymentStatus,
      subtotal,
      shippingFee,
      total,
      now,
      now,
    )

    const orderId = orderResult.lastInsertRowid
    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, product_id, product_name, product_image, unit_price, quantity, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    const deductStock = db.prepare(`
      UPDATE products
      SET stock = stock - ?,
          status = CASE WHEN stock - ? <= 0 THEN 'Out of Stock' ELSE 'Active' END
      WHERE id = ?
    `)

    for (const item of resolvedItems) {
      insertItem.run(
        orderId,
        item.product.id,
        item.product.name,
        item.product.image,
        item.product.price,
        item.quantity,
        item.lineTotal,
      )
      deductStock.run(item.quantity, item.quantity, item.product.id)
    }

    if (save_address && shipping_method !== "Store pickup" && req.body.address_parts) {
      const { street = "", barangay = "", city = "", province = "", postalCode = "", landmark = "" } = req.body.address_parts
      db.prepare(`
        UPDATE users SET phone = ?, street = ?, barangay = ?, city = ?, province = ?, postal_code = ?, landmark = ? WHERE id = ?
      `).run(customer_phone.trim(), street, barangay, city, province, postalCode, landmark, req.user.id)
    }

    db.exec("COMMIT")

    const created = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId)
    const [orderWithItems] = attachOrderItems([created])
    res.status(201).json({ order: orderWithItems })
  } catch (err) {
    db.exec("ROLLBACK")
    res.status(500).json({ error: err.message || "Failed to place order." })
  }
})

// Orders: Logged-in customer's own order history
app.get("/api/orders/my", requireAuth, (req, res) => {
  const rows = db
    .prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC")
    .all(req.user.id)
  res.json({ orders: attachOrderItems(rows) })
})

// Orders: Admin views ALL orders & receipts
app.get("/api/orders", requireAuth, requireAdmin, (_req, res) => {
  const rows = db.prepare("SELECT * FROM orders ORDER BY id DESC").all()
  res.json({ orders: attachOrderItems(rows) })
})

// Orders: Admin processes order & receipt (verify payment, update status, add tracking)
app.patch("/api/orders/:id/status", requireAuth, requireAdmin, (req, res) => {
  const orderId = Number(req.params.id)
  const existing = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId)
  if (!existing) return res.status(404).json({ error: "Order not found." })

  const { order_status, payment_status, tracking_number, admin_notes } = req.body || {}
  const validOrderStatuses = ["Pending", "Processing", "Shipped", "Completed", "Cancelled"]
  const validPaymentStatuses = ["Pending Verification", "Awaiting COD", "Paid", "Refunded"]

  const nextOrderStatus = validOrderStatuses.includes(order_status)
    ? order_status
    : existing.order_status
  const nextPaymentStatus = validPaymentStatuses.includes(payment_status)
    ? payment_status
    : existing.payment_status

  const now = new Date().toISOString()

  try {
    db.exec("BEGIN IMMEDIATE")

    // Restore stock if transitioning into Cancelled from a non-cancelled status
    if (existing.order_status !== "Cancelled" && nextOrderStatus === "Cancelled") {
      const items = db.prepare("SELECT * FROM order_items WHERE order_id = ?").all(orderId)
      const restoreStock = db.prepare(`
        UPDATE products SET stock = stock + ?, status = 'Active' WHERE id = ?
      `)
      for (const item of items) {
        restoreStock.run(item.quantity, item.product_id)
      }
    }

    db.prepare(`
      UPDATE orders
      SET order_status = ?, payment_status = ?, tracking_number = ?, admin_notes = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextOrderStatus,
      nextPaymentStatus,
      tracking_number !== undefined ? String(tracking_number).trim() : existing.tracking_number,
      admin_notes !== undefined ? String(admin_notes).trim() : existing.admin_notes,
      now,
      orderId,
    )

    db.exec("COMMIT")
    const updated = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId)
    const [orderWithItems] = attachOrderItems([updated])
    res.json({ order: orderWithItems })
  } catch (err) {
    db.exec("ROLLBACK")
    res.status(500).json({ error: err.message || "Failed to update order." })
  }
})

// Admin: Dashboard summary
app.get("/api/admin/dashboard", requireAuth, requireAdmin, (_req, res) => {
  const totalSales = db
    .prepare("SELECT COALESCE(SUM(total), 0) AS value FROM orders WHERE order_status != 'Cancelled'")
    .get().value
  const totalOrders = db.prepare("SELECT COUNT(*) AS count FROM orders").get().count
  const pendingOrders = db
    .prepare("SELECT COUNT(*) AS count FROM orders WHERE order_status IN ('Pending', 'Processing')")
    .get().count
  const pendingVerification = db
    .prepare("SELECT COUNT(*) AS count FROM orders WHERE payment_status = 'Pending Verification'")
    .get().count
  const completedOrders = db
    .prepare("SELECT COUNT(*) AS count FROM orders WHERE order_status = 'Completed'")
    .get().count
  const cancelledOrders = db
    .prepare("SELECT COUNT(*) AS count FROM orders WHERE order_status = 'Cancelled'")
    .get().count
  const totalCustomers = db
    .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'customer'")
    .get().count
  const lowStockProducts = db
    .prepare("SELECT * FROM products WHERE stock <= reorder_level ORDER BY stock ASC")
    .all()
  const recentOrders = attachOrderItems(
    db.prepare("SELECT * FROM orders ORDER BY id DESC LIMIT 6").all(),
  )

  res.json({
    metrics: {
      totalSales,
      totalOrders,
      pendingOrders,
      pendingVerification,
      completedOrders,
      cancelledOrders,
      totalCustomers,
    },
    lowStockProducts,
    recentOrders,
  })
})

// Admin: Customers directory with real order aggregates
app.get("/api/admin/customers", requireAuth, requireAdmin, (_req, res) => {
  const customers = db.prepare(`
    SELECT
      u.id, u.name, u.email, u.phone, u.street, u.barangay, u.city, u.province, u.postal_code, u.landmark, u.id_type, u.id_number, u.status, u.created_at,
      COUNT(o.id) AS order_count,
      COALESCE(SUM(CASE WHEN o.order_status != 'Cancelled' THEN o.total ELSE 0 END), 0) AS total_spent,
      MAX(o.placed_at) AS last_order_at
    FROM users u
    LEFT JOIN orders o ON o.user_id = u.id
    WHERE u.role = 'customer'
    GROUP BY u.id
    ORDER BY total_spent DESC, u.id DESC
  `).all()
  res.json({ customers })
})

// Admin: Team / Users list
app.get("/api/admin/users", requireAuth, requireAdmin, (_req, res) => {
  const users = db
    .prepare("SELECT id, name, email, role, status, avatar, created_at FROM users ORDER BY id ASC")
    .all()
  res.json({ users })
})

// Admin: Invite / create user
app.post("/api/admin/users", requireAuth, requireAdmin, (req, res) => {
  const { name, email, password = "minilikha", role = "staff" } = req.body || {}
  if (!name?.trim() || !email?.trim()) {
    return res.status(400).json({ error: "Name and email are required." })
  }
  const normalizedEmail = email.trim().toLowerCase()
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(normalizedEmail)
  if (existing) return res.status(409).json({ error: "Email already exists." })

  const now = new Date().toISOString()
  const resInsert = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, avatar, status, created_at)
    VALUES (?, ?, ?, ?, '/assets/settings-avatar.jpg', 'Active', ?)
  `).run(
    name.trim(),
    normalizedEmail,
    hashPassword(password),
    ["admin", "staff", "customer"].includes(role) ? role : "staff",
    now,
  )
  const created = db
    .prepare("SELECT id, name, email, role, status, avatar, created_at FROM users WHERE id = ?")
    .get(resInsert.lastInsertRowid)
  res.status(201).json({ user: created })
})

app.listen(PORT, () => {
  console.log(`MiniLikha API server listening on http://localhost:${PORT}`)
})
