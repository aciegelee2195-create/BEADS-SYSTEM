import type {
  Order,
  PaymentMethod,
  Product,
  ShippingMethod,
  User,
} from "./types"

const TOKEN_KEY = "minilikha_customer_token"
const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "")

export function getStoredToken(): string {
  return localStorage.getItem(TOKEN_KEY) || ""
}

export function setStoredToken(token: string) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token)
  } else {
    localStorage.removeItem(TOKEN_KEY)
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

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return data as T
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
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

  me: () => request<{ user: User }>("/api/auth/me"),

  updateProfile: (payload: Partial<User>) =>
    request<{ user: User }>("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  getProducts: () => request<{ products: Product[] }>("/api/products"),

  placeOrder: (payload: {
    items: { productId: number; quantity: number }[]
    customer_name: string
    customer_phone: string
    shipping_method: ShippingMethod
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
}
