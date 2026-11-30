import path from "node:path"
import { fileURLToPath } from "node:url"
import { DatabaseSync } from "node:sqlite"
import { hashPassword } from "./auth.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dbPath = path.join(__dirname, "minilikha.db")

export const db = new DatabaseSync(dbPath)

db.exec("PRAGMA journal_mode = WAL;")
db.exec("PRAGMA foreign_keys = ON;")

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'customer',
    phone TEXT DEFAULT '',
    street TEXT DEFAULT '',
    city TEXT DEFAULT '',
    province TEXT DEFAULT '',
    postal_code TEXT DEFAULT '',
    avatar TEXT DEFAULT '/assets/settings-avatar.jpg',
    status TEXT NOT NULL DEFAULT 'Active',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL,
    stock INTEGER NOT NULL DEFAULT 20,
    reorder_level INTEGER NOT NULL DEFAULT 10,
    image TEXT NOT NULL,
    badge TEXT DEFAULT '',
    description TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Active',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    shipping_method TEXT NOT NULL,
    shipping_address TEXT NOT NULL,
    payment_method TEXT NOT NULL,
    bank_name TEXT DEFAULT '',
    payment_reference TEXT DEFAULT '',
    payment_proof TEXT DEFAULT '',
    payment_status TEXT NOT NULL DEFAULT 'Pending Verification',
    order_status TEXT NOT NULL DEFAULT 'Pending',
    tracking_number TEXT DEFAULT '',
    admin_notes TEXT DEFAULT '',
    subtotal REAL NOT NULL,
    shipping_fee REAL NOT NULL,
    total REAL NOT NULL,
    placed_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    product_image TEXT NOT NULL,
    unit_price REAL NOT NULL,
    quantity INTEGER NOT NULL,
    line_total REAL NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id)
  );
`)

function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

ensureColumn("users", "barangay", "TEXT DEFAULT ''")
ensureColumn("users", "landmark", "TEXT DEFAULT ''")
ensureColumn("users", "id_type", "TEXT DEFAULT ''")
ensureColumn("users", "id_number", "TEXT DEFAULT ''")

ensureColumn("orders", "account_address", "TEXT DEFAULT ''")
ensureColumn("orders", "delivery_notes", "TEXT DEFAULT ''")
ensureColumn("orders", "customer_id_info", "TEXT DEFAULT ''")

function seedDatabase() {
  const userCount = db.prepare("SELECT COUNT(*) AS count FROM users").get().count
  if (userCount === 0) {
    const now = new Date().toISOString()
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, phone, street, city, province, postal_code, avatar, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    insertUser.run(
      "Angel Lou Castro",
      "angel.lou.castro@minilikha.com",
      hashPassword("minilikha"),
      "admin",
      "09171234567",
      "124 Pearl Studio Ave",
      "Quezon City",
      "Metro Manila",
      "1100",
      "/assets/angel-lou-castro.png",
      "Active",
      now,
    )

    insertUser.run(
      "Amelia Reyes",
      "amelia@minilikha.com",
      hashPassword("customer123"),
      "customer",
      "09181112233",
      "45 Sampaguita St",
      "Pasig",
      "Metro Manila",
      "1605",
      "/assets/settings-avatar.jpg",
      "Active",
      now,
    )
    db.prepare(
      "UPDATE users SET barangay = ?, landmark = ?, id_type = ?, id_number = ? WHERE email = ?",
    ).run("Brgy. San Antonio", "Near San Antonio Parish Church", "National ID", "PH-4829-1102", "amelia@minilikha.com")

    insertUser.run(
      "Sofia Lim",
      "sofia@minilikha.com",
      hashPassword("customer123"),
      "customer",
      "09193334455",
      "88 Mabini St",
      "Makati",
      "Metro Manila",
      "1210",
      "/assets/settings-avatar.jpg",
      "Active",
      now,
    )
    db.prepare(
      "UPDATE users SET barangay = ?, landmark = ?, id_type = ?, id_number = ? WHERE email = ?",
    ).run("Brgy. Poblacion", "Blue gate beside bakery", "Driver's License", "DL-N02-19-004821", "sofia@minilikha.com")
  }

  const productCount = db.prepare("SELECT COUNT(*) AS count FROM products").get().count
  if (productCount === 0) {
    const now = new Date().toISOString()
    const insertProduct = db.prepare(`
      INSERT INTO products (sku, name, category, price, stock, reorder_level, image, badge, description, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    const initialProducts = [
      ["ML-BM-001", "Blossom Bead Mix", "Bead Mixes", 185, 34, 10, "/assets/products/bead-mix.jpg", "Bestseller", "Pastel floral acrylic and glass bead assortment."],
      ["ML-DK-002", "Cherry Pop Letter Kit", "DIY Kits", 320, 18, 8, "/assets/products/bead-box.jpg", "", "Alphabet beads, cherry charms, and elastic cord organizer."],
      ["ML-BM-003", "Pastel Picnic Beads", "Bead Mixes", 210, 26, 10, "/assets/products/pastel-beads.jpg", "New", "Soft matte pastel seed and round beads."],
      ["ML-DK-004", "Rainbow Charm Drawer", "DIY Kits", 460, 12, 6, "/assets/products/bead-drawer.jpg", "", "Multi-compartment bead and charm craft drawer."],
      ["ML-BR-005", "Pretty in Pink Bracelet", "Bracelets", 280, 9, 10, "/assets/products/bracelet.jpg", "Limited", "Hand-strung rose quartz & pearl bead bracelet."],
      ["ML-CH-006", "Sweetheart Charm", "Charms", 145, 40, 12, "/assets/products/heart-charm.jpg", "", "Enamel & gold-plated sweetheart pendant charm."],
      ["ML-NC-007", "Ocean Wish Necklace", "Necklaces", 390, 15, 8, "/assets/products/blue-necklace.jpg", "New", "Ocean blue glass beads with starfish clasp."],
      ["ML-NC-008", "Cocoa Bead Necklace", "Necklaces", 425, 11, 8, "/assets/products/earth-necklace.jpg", "", "Warm earth-tone beaded choker necklace."],
      ["ML-NC-009", "Sunday Pastel Necklace", "Necklaces", 460, 20, 8, "/assets/products/pastel-necklace.jpg", "Bestseller", "Playful pastel beaded necklace with pearl accent."],
      ["ML-CH-010", "Lucky Trinket Charm", "Charms", 165, 29, 10, "/assets/products/charm-box.jpg", "", "Assorted lucky enamel charms for bracelets or bags."],
      ["ML-CH-011", "Candy Shop Charm", "Charms", 175, 22, 10, "/assets/products/colorful-charms.jpg", "New", "Colorful candy-inspired acrylic charms."],
      ["ML-BR-012", "Blush Bloom Bracelet", "Bracelets", 310, 7, 10, "/assets/products/pink-bracelet.jpg", "", "Blush pink pearl & flower bead bracelet."],
      ["ML-BR-013", "Garden Party Bracelet", "Bracelets", 295, 16, 8, "/assets/products/table-bracelet.jpg", "Limited", "Botanical glass bead bracelet with gold spacers."],
    ]

    for (const [sku, name, category, price, stock, reorder, image, badge, description] of initialProducts) {
      insertProduct.run(sku, name, category, price, stock, reorder, image, badge, description, "Active", now)
    }
  }

  const orderCount = db.prepare("SELECT COUNT(*) AS count FROM orders").get().count
  if (orderCount === 0) {
    const amelia = db.prepare("SELECT * FROM users WHERE email = ?").get("amelia@minilikha.com")
    const sofia = db.prepare("SELECT * FROM users WHERE email = ?").get("sofia@minilikha.com")
    const p1 = db.prepare("SELECT * FROM products WHERE sku = ?").get("ML-NC-009")
    const p2 = db.prepare("SELECT * FROM products WHERE sku = ?").get("ML-DK-002")

    if (amelia && sofia && p1 && p2) {
      const insertOrder = db.prepare(`
        INSERT INTO orders (
          order_number, user_id, customer_name, customer_email, customer_phone,
          shipping_method, shipping_address, payment_method, bank_name, payment_reference,
          payment_proof, payment_status, order_status, tracking_number, admin_notes,
          subtotal, shipping_fee, total, placed_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      const insertItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, product_name, product_image, unit_price, quantity, line_total)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)

      const t1 = new Date(Date.now() - 86400000 * 2).toISOString()
      const res1 = insertOrder.run(
        "ML-1048",
        amelia.id,
        amelia.name,
        amelia.email,
        amelia.phone,
        "J&T Express",
        `${amelia.street}, ${amelia.city}, ${amelia.province} ${amelia.postal_code}`,
        "Bank transfer",
        "BDO",
        "BDO-99482104",
        "",
        "Paid",
        "Completed",
        "JT-88291044PH",
        "Verified BDO transfer and delivered.",
        920,
        95,
        1015,
        t1,
        t1,
      )
      insertItem.run(res1.lastInsertRowid, p1.id, p1.name, p1.image, p1.price, 2, p1.price * 2)

      const t2 = new Date(Date.now() - 3600000 * 5).toISOString()
      const res2 = insertOrder.run(
        "ML-1049",
        sofia.id,
        sofia.name,
        sofia.email,
        sofia.phone,
        "SPX Express",
        `${sofia.street}, ${sofia.city}, ${sofia.province} ${sofia.postal_code}`,
        "Cash on delivery",
        "",
        "",
        "",
        "Awaiting COD",
        "Processing",
        "SPX-44102931",
        "Packed and ready for courier pickup.",
        320,
        85,
        405,
        t2,
        t2,
      )
      insertItem.run(res2.lastInsertRowid, p2.id, p2.name, p2.image, p2.price, 1, p2.price)
    }
  }
}

seedDatabase()
