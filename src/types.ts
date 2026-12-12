export type UserRole = "customer" | "admin" | "staff"

export const STUDIO_BRANCHES = [
  "MiniLikha Main Studio (QC)",
  "MiniLikha Pasig Craft Hub",
  "MiniLikha Makati Pop-Up",
] as const

export type StudioBranch = (typeof STUDIO_BRANCHES)[number] | string

export const CUSTOM_MATERIAL_OPTIONS = [
  {
    name: "Glass",
    subtitle: "Japanese seed & lampwork glass beads",
    priceDelta: 0,
    rawCategory: "Glass",
  },
  {
    name: "Acrylic",
    subtitle: "Glossy pastel & floral acrylic beads",
    priceDelta: 0,
    rawCategory: "Acrylic",
  },
  {
    name: "Plastic",
    subtitle: "Lightweight pony & alphabet plastic beads",
    priceDelta: 0,
    rawCategory: "Plastic",
  },
  {
    name: "Woods",
    subtitle: "Hand-carved natural acacia & coconut wood",
    priceDelta: 15,
    rawCategory: "Woods",
  },
  {
    name: "Recycled",
    subtitle: "Eco upcycled sea-glass & recycled resin beads",
    priceDelta: 20,
    rawCategory: "Recycled",
  },
  {
    name: "Metal",
    subtitle: "18K gold-plated, silver & stainless metal beads",
    priceDelta: 45,
    rawCategory: "Metal",
  },
  {
    name: "Natural Organic",
    subtitle: "Freshwater pearl, mother-of-pearl shell & stone",
    priceDelta: 65,
    rawCategory: "Natural Organic",
  },
] as const

export const VAT_RATE = 0.12

export type User = {
  id: number
  name: string
  email: string
  role: UserRole
  phone: string
  street: string
  barangay: string
  city: string
  province: string
  postal_code: string
  landmark: string
  id_type: string
  id_number: string
  avatar: string
  status: string
  created_at: string
}

export type Product = {
  id: number
  sku: string
  name: string
  category: string
  org_name: string
  price: number
  cost: number
  stock: number
  reorder_level: number
  min_stock?: number
  image: string
  badge?: string
  description?: string
  material_type: string
  size_dimensions: string
  color_design: string
  customizable: boolean
  raw_material_sku?: string
  status: string
  in_carts?: number
  active_buyers?: string[]
}

export type RawMaterial = {
  id: string
  sku: string
  org_name: string
  name: string
  category: string
  stock: number
  reorder: number
  unit: string
  unit_cost: number
  supplier: string
  status: string
  audited: string
  image: string
  created_at?: string
  updated_at?: string
}

export type Supplier = {
  id: string
  code: string
  name: string
  contact_person: string
  email: string
  phone: string
  address: string
  platform_link: string
  material_focus: string
  materials_supplied: string
  payment_terms: string
  org_name: string
  lead_time_days: number
  status: "Active" | "On Hold"
  notes?: string
  linked_materials_count?: number
  created_at: string
  updated_at?: string
}

export type LiveStockEvent = {
  id: string
  type: "buying" | "purchased" | "cancelled" | "restocked"
  message: string
  productIds: number[]
  deltas?: Record<number, number>
  timestamp: string
}

export type PaymentMethod = "GCash" | "Cash on delivery" | "Bank transfer"

export type ShippingMethod =
  | "Store pickup"
  | "SPX Express"
  | "J&T Express"
  | "LBC Express"

export type OrderStatus =
  | "Pending"
  | "Processing"
  | "Shipped"
  | "Completed"
  | "Cancelled"

export type PaymentStatus =
  | "Pending Verification"
  | "Awaiting COD"
  | "Paid"
  | "Refunded"

export type OrderItem = {
  id: number
  order_id: number
  product_id: number
  product_name: string
  product_image: string
  unit_price: number
  quantity: number
  line_total: number
  material_choice?: string
  size_choice?: string
  color_note?: string
}

export type Order = {
  id: number
  order_number: string
  user_id: number
  org_name: string
  customer_name: string
  customer_email: string
  customer_phone: string
  shipping_method: ShippingMethod
  shipping_address: string
  account_address: string
  delivery_notes: string
  customer_id_info: string
  payment_method: PaymentMethod
  bank_name: string
  payment_reference: string
  payment_proof: string
  payment_status: PaymentStatus
  order_status: OrderStatus
  tracking_number: string
  cancel_reason?: string
  admin_notes: string
  subtotal: number
  vat_rate: number
  vat_amount: number
  shipping_fee: number
  total: number
  placed_at: string
  updated_at: string
  items: OrderItem[]
}

export type CustomerSummary = {
  id: number
  name: string
  email: string
  phone: string
  street: string
  barangay: string
  city: string
  province: string
  postal_code: string
  landmark: string
  id_type: string
  id_number: string
  status: string
  created_at: string
  order_count: number
  total_spent: number
  last_order_at: string | null
  primary_org?: string
}

export type YearlySalesPoint = {
  year: string
  revenue: number
  vat: number
  orders: number
}

export type BranchMetricSummary = {
  org_name: string
  revenue: number
  vat: number
  orders: number
  products: number
  lowStock: number
  rawMaterials: number
}

export type DashboardData = {
  metrics: {
    totalSales: number
    totalSubtotal: number
    totalVat: number
    totalOrders: number
    pendingOrders: number
    pendingVerification: number
    completedOrders: number
    cancelledOrders: number
    totalCustomers: number
    totalProducts: number
    totalRawMaterials: number
    lowStockCount: number
    lowRawMaterialsCount: number
  }
  branches: string[]
  branchSummaries: BranchMetricSummary[]
  yearlySales: YearlySalesPoint[]
  lowStockProducts: Product[]
  lowStockMaterials: RawMaterial[]
  recentOrders: Order[]
}
