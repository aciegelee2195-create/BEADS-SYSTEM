export type UserRole = "customer" | "admin" | "staff"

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
  price: number
  stock: number
  reorder_level: number
  image: string
  badge?: string
  description?: string
  status: string
  in_carts?: number
  active_buyers?: string[]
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
}

export type Order = {
  id: number
  order_number: string
  user_id: number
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
}

export type DashboardData = {
  metrics: {
    totalSales: number
    totalOrders: number
    pendingOrders: number
    pendingVerification: number
    completedOrders: number
    cancelledOrders: number
    totalCustomers: number
  }
  lowStockProducts: Product[]
  recentOrders: Order[]
}
