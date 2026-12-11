import "dotenv/config"
import { supabase, isSupabaseConfigured } from "../server/supabase.js"
import { hashPassword } from "../server/auth.js"

if (!isSupabaseConfigured || !supabase) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env. Please create .env from .env.example first.",
  )
  process.exit(1)
}

async function seed() {
  const staffAccounts = [
    {
      name: "Angel Lou Castro",
      email: "angel.lou.castro@minilikha.com",
      password_hash: hashPassword("minilikha"),
      role: "admin",
      phone: "09171234567",
      street: "124 Pearl Studio Ave",
      barangay: "Brgy. Loyola Heights",
      city: "Quezon City",
      province: "Metro Manila",
      postal_code: "1100",
      landmark: "MiniLikha Studio HQ",
      avatar: "/assets/angel-lou-castro.png",
      status: "Active",
    },
  ]

  const customerAccounts = [
    {
      name: "Amelia Reyes",
      email: "amelia@minilikha.com",
      password_hash: hashPassword("customer123"),
      role: "customer",
      phone: "09181112233",
      street: "45 Sampaguita St",
      barangay: "Brgy. San Antonio",
      city: "Pasig",
      province: "Metro Manila",
      postal_code: "1605",
      landmark: "Near San Antonio Parish Church",
      id_type: "National ID",
      id_number: "PH-4829-1102",
      avatar: "/assets/settings-avatar.jpg",
      status: "Active",
    },
    {
      name: "Sofia Lim",
      email: "sofia@minilikha.com",
      password_hash: hashPassword("customer123"),
      role: "customer",
      phone: "09193334455",
      street: "88 Mabini St",
      barangay: "Brgy. Poblacion",
      city: "Makati",
      province: "Metro Manila",
      postal_code: "1210",
      landmark: "Blue gate beside bakery",
      id_type: "Driver's License",
      id_number: "DL-N02-19-004821",
      avatar: "/assets/settings-avatar.jpg",
      status: "Active",
    },
  ]

  const { error: staffErr } = await supabase
    .from("staff")
    .upsert(staffAccounts, { onConflict: "email" })
  if (staffErr) throw staffErr

  const { error: custErr } = await supabase
    .from("customers")
    .upsert(customerAccounts, { onConflict: "email" })
  if (custErr) throw custErr

  const bucketBase = `${String(process.env.SUPABASE_URL).replace(/\/$/, "")}/storage/v1/object/public/product-images`

  const products = [
    { sku: "ML-BM-001", name: "Blossom Bead Mix", category: "Bead Mixes", price: 185, stock: 34, reorder_level: 10, image: `${bucketBase}/bead-mix.jpg`, badge: "Bestseller", description: "Pastel floral acrylic and glass bead assortment.", status: "Active" },
    { sku: "ML-DK-002", name: "Cherry Pop Letter Kit", category: "DIY Kits", price: 320, stock: 18, reorder_level: 8, image: `${bucketBase}/bead-box.jpg`, badge: "", description: "Alphabet beads, cherry charms, and elastic cord organizer.", status: "Active" },
    { sku: "ML-BM-003", name: "Pastel Picnic Beads", category: "Bead Mixes", price: 210, stock: 26, reorder_level: 10, image: `${bucketBase}/pastel-beads.jpg`, badge: "New", description: "Soft matte pastel seed and round beads.", status: "Active" },
    { sku: "ML-DK-004", name: "Rainbow Charm Drawer", category: "DIY Kits", price: 460, stock: 12, reorder_level: 6, image: `${bucketBase}/bead-drawer.jpg`, badge: "", description: "Multi-compartment bead and charm craft drawer.", status: "Active" },
    { sku: "ML-BR-005", name: "Pretty in Pink Bracelet", category: "Bracelets", price: 280, stock: 9, reorder_level: 10, image: `${bucketBase}/bracelet.jpg`, badge: "Limited", description: "Hand-strung rose quartz & pearl bead bracelet.", status: "Active" },
    { sku: "ML-CH-006", name: "Sweetheart Charm", category: "Charms", price: 145, stock: 40, reorder_level: 12, image: `${bucketBase}/heart-charm.jpg`, badge: "", description: "Enamel & gold-plated sweetheart pendant charm.", status: "Active" },
    { sku: "ML-NC-007", name: "Ocean Wish Necklace", category: "Necklaces", price: 390, stock: 15, reorder_level: 8, image: `${bucketBase}/blue-necklace.jpg`, badge: "New", description: "Ocean blue glass beads with starfish clasp.", status: "Active" },
    { sku: "ML-NC-008", name: "Cocoa Bead Necklace", category: "Necklaces", price: 425, stock: 11, reorder_level: 8, image: `${bucketBase}/earth-necklace.jpg`, badge: "", description: "Warm earth-tone beaded choker necklace.", status: "Active" },
    { sku: "ML-NC-009", name: "Sunday Pastel Necklace", category: "Necklaces", price: 460, stock: 20, reorder_level: 8, image: `${bucketBase}/pastel-necklace.jpg`, badge: "Bestseller", description: "Playful pastel beaded necklace with pearl accent.", status: "Active" },
    { sku: "ML-CH-010", name: "Lucky Trinket Charm", category: "Charms", price: 165, stock: 29, reorder_level: 10, image: `${bucketBase}/charm-box.jpg`, badge: "", description: "Assorted lucky enamel charms for bracelets or bags.", status: "Active" },
    { sku: "ML-CH-011", name: "Candy Shop Charm", category: "Charms", price: 175, stock: 22, reorder_level: 10, image: `${bucketBase}/colorful-charms.jpg`, badge: "New", description: "Colorful candy-inspired acrylic charms.", status: "Active" },
    { sku: "ML-BR-012", name: "Blush Bloom Bracelet", category: "Bracelets", price: 310, stock: 7, reorder_level: 10, image: `${bucketBase}/pink-bracelet.jpg`, badge: "", description: "Blush pink pearl & flower bead bracelet.", status: "Active" },
    { sku: "ML-BR-013", name: "Garden Party Bracelet", category: "Bracelets", price: 295, stock: 16, reorder_level: 8, image: `${bucketBase}/table-bracelet.jpg`, badge: "Limited", description: "Botanical glass bead bracelet with gold spacers.", status: "Active" },
  ]

  const { error: prodErr } = await supabase
    .from("products")
    .upsert(products, { onConflict: "sku" })
  if (prodErr) throw prodErr

  console.log("Seeded Supabase users and products successfully!")
}

seed().catch((err) => {
  console.error("Supabase seed failed:", err)
  process.exit(1)
})
