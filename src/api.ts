import type {
  CustomerSummary,
  DashboardData,
  LiveStockEvent,
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Product,
  RawMaterial,
  ShippingMethod,
  Supplier,
  User,
} from "./types"
import { requestJson } from "./http"

const CUSTOMER_TOKEN_KEY = "minilikha_customer_token"
const ADMIN_TOKEN_KEY = "minilikha_admin_token"
const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "")

export const SUPABASE_BUCKET_BASE =
  "https://crjvqnoqnukmmvsjftdv.supabase.co/storage/v1/object/public/product-images"
export const DEFAULT_PRODUCT_IMAGE = `${SUPABASE_BUCKET_BASE}/bead-mix.jpg`
export const HERO_BUCKET_IMAGE = `${SUPABASE_BUCKET_BASE}/bead-mix.jpg`

export function resolveProductImage(raw?: string | null): string {
  const val = String(raw || "").trim()
  if (!val) return DEFAULT_PRODUCT_IMAGE
  if (val.startsWith("data:image/") || /^https?:\/\//i.test(val)) return val
  if (val.startsWith("/assets/products/")) {
    const fileName = val.split("/").pop() || "bead-mix.jpg"
    return `${SUPABASE_BUCKET_BASE}/${fileName}`
  }
  if (!val.startsWith("/assets/")) {
    const clean = val.replace(/^\/+/, "").replace(/^product-images\//, "")
    return `${SUPABASE_BUCKET_BASE}/${clean}`
  }
  return val
}

export function getLiveStreamUrl(): string {
  return `${API_BASE}/api/stream`
}

export type BucketImage = {
  name: string
  path: string
  url: string
}

export function isAdminRoute(): boolean {
  return (
    typeof window !== "undefined" &&
    (window.location.pathname === "/admin" ||
      window.location.pathname.startsWith("/admin/"))
  )
}

function activeTokenKey(): string {
  return isAdminRoute() ? ADMIN_TOKEN_KEY : CUSTOMER_TOKEN_KEY
}

export function getStoredToken(scope?: "admin" | "customer"): string {
  const key =
    scope === "admin"
      ? ADMIN_TOKEN_KEY
      : scope === "customer"
        ? CUSTOMER_TOKEN_KEY
        : activeTokenKey()
  return localStorage.getItem(key) || ""
}

export function setStoredToken(token: string, scope?: "admin" | "customer") {
  const key =
    scope === "admin"
      ? ADMIN_TOKEN_KEY
      : scope === "customer"
        ? CUSTOMER_TOKEN_KEY
        : activeTokenKey()
  if (token) {
    localStorage.setItem(key, token)
  } else {
    localStorage.removeItem(key)
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken()
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  return requestJson<T>(`${API_BASE}${path}`, { ...options, headers })
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, scope: isAdminRoute() ? "admin" : "customer" }),
    }),

  register: (payload: {
    name: string
    email: string
    password: string
    phone?: string
    street?: string
    barangay?: string
    city?: string
    province?: string
    postal_code?: string
    landmark?: string
    id_type?: string
    id_number?: string
  }) =>
    request<{ token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  resetPassword: (payload: {
    email: string
    verification: string
    newPassword: string
    scope?: "customer" | "admin"
  }) =>
    request<{ message: string }>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  me: () => request<{ user: User }>("/api/auth/me"),

  updateProfile: (
    payload: Partial<User> & {
      avatarDataUrl?: string
      avatarFileName?: string
      currentPassword?: string
      newPassword?: string
    },
  ) =>
    request<{ user: User }>("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  getProducts: () => request<{ products: Product[] }>("/api/products"),

  getBucketImages: () =>
    request<{ images: BucketImage[] }>("/api/products/bucket-images"),

  getLiveStockEvents: () =>
    request<{ events: LiveStockEvent[] }>("/api/stock/events"),

  syncActiveCart: (payload: {
    sessionId: string
    buyerName: string
    stage: "bag" | "checkout" | "idle"
    items: Record<number, number>
  }) =>
    request<{ ok: boolean }>("/api/stock/cart-sync", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  createProduct: (
    payload: Partial<Product> & {
      imageDataUrl?: string
      imageFileName?: string
    },
  ) =>
    request<{ product: Product }>("/api/products", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateProduct: (
    id: number,
    payload: Partial<Product> & {
      imageDataUrl?: string
      imageFileName?: string
    },
  ) =>
    request<{ product: Product }>(`/api/products/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteProduct: (id: number) =>
    request<{ deleted?: boolean; archived?: boolean; message?: string }>(
      `/api/products/${id}`,
      { method: "DELETE" },
    ),

  craftProductBatch: (
    id: number,
    payload: {
      quantity: number
      materialId?: string
      materialUnitsUsed?: number
    },
  ) =>
    request<{
      product: Product
      material?: RawMaterial | null
      message: string
    }>(`/api/products/${id}/craft`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Raw Materials & Inventory linkage
  getMaterials: () => request<{ materials: RawMaterial[] }>("/api/materials"),

  createMaterial: (payload: Partial<RawMaterial> & { imageDataUrl?: string; imageFileName?: string }) =>
    request<{ material: RawMaterial }>("/api/materials", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateMaterial: (id: string, payload: Partial<RawMaterial> & { imageDataUrl?: string; imageFileName?: string }) =>
    request<{ material: RawMaterial }>(`/api/materials/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteMaterial: (id: string) =>
    request<{ deleted: boolean }>(`/api/materials/${id}`, {
      method: "DELETE",
    }),

  // Suppliers management
  getSuppliers: () => request<{ suppliers: Supplier[] }>("/api/suppliers"),

  createSupplier: (payload: Partial<Supplier>) =>
    request<{ supplier: Supplier }>("/api/suppliers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateSupplier: (id: string, payload: Partial<Supplier>) =>
    request<{ supplier: Supplier }>(`/api/suppliers/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteSupplier: (id: string) =>
    request<{ deleted: boolean }>(`/api/suppliers/${id}`, {
      method: "DELETE",
    }),

  placeOrder: (payload: {
    sessionId?: string
    org_name?: string
    items: {
      productId: number
      quantity: number
      material_choice?: string
      size_choice?: string
      color_note?: string
      price_delta?: number
    }[]
    customer_name: string
    customer_phone: string
    shipping_method: ShippingMethod
    shipping_area: "Luzon" | "Visayas" | "Mindanao"
    shipping_address: string
    delivery_notes?: string
    address_parts?: {
      street: string
      barangay: string
      city: string
      province: string
      postalCode: string
      landmark: string
    }
    payment_method: PaymentMethod
    bank_name?: string
    payment_reference?: string
    payment_proof?: string
  }) =>
    request<{ order: Order }>("/api/orders", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getMyOrders: () => request<{ orders: Order[] }>("/api/orders/my"),

  cancelOrder: (id: number, reason: string) =>
    request<{ order: Order }>(`/api/orders/${id}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  getAllOrders: () => request<{ orders: Order[] }>("/api/orders"),

  updateDeliveryProgress: (id: number, delivery_progress: Order["delivery_progress"]) =>
    request<{ order: Order }>(`/api/orders/${id}/delivery`, {
      method: "PATCH",
      body: JSON.stringify({ delivery_progress }),
    }),

  updateOrderStatus: (
    id: number,
    payload: {
      order_status?: OrderStatus
      payment_status?: PaymentStatus
      tracking_number?: string
      admin_notes?: string
    },
  ) =>
    request<{ order: Order }>(`/api/orders/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  getAdminDashboard: (org?: string) =>
    request<DashboardData>(
      `/api/admin/dashboard${org && org !== "All" ? `?org=${encodeURIComponent(org)}` : ""}`,
    ),

  getAdminCustomers: () =>
    request<{ customers: CustomerSummary[] }>("/api/admin/customers"),

  getAdminUsers: () =>
    request<{ users: User[] }>("/api/admin/users"),

  createAdminUser: (payload: {
    name: string
    email: string
    password?: string
    role: string
    phone?: string
    street?: string
    barangay?: string
    city?: string
    province?: string
    postal_code?: string
  }) =>
    request<{ user: User }>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateStaff: (id: number, payload: { name: string; email: string; status: string; phone?: string; street?: string; barangay?: string; city?: string; province?: string; postal_code?: string }) =>
    request<{ user: User }>(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),

  deleteStaff: (id: number) => request<{ deleted: boolean }>(`/api/admin/users/${id}`, { method: "DELETE" }),
}
