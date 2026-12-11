import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react"
import {
  type BucketImage,
  DEFAULT_PRODUCT_IMAGE,
  api,
  getLiveStreamUrl,
  resolveProductImage,
} from "../api"
import { GlassPagination } from "./GlassPagination"
import type {
  CustomerSummary,
  DashboardData,
  LiveStockEvent,
  Order,
  OrderStatus,
  PaymentStatus,
  Product,
  User,
} from "../types"

const navItems = [
  { name: "Dashboard", icon: "7cc3d.svg" },
  { name: "Products", icon: "3e72a.svg" },
  { name: "Customers", icon: "5b1d6.svg" },
  { name: "Sales Management", icon: "43093.svg" },
  { name: "Transaction History", icon: "716d5.svg" },
  { name: "Inventory", icon: "06c17.svg" },
  { name: "Reports", icon: "b5d1e.svg" },
  { name: "Staff", icon: "80030.svg" },
  { name: "Settings", icon: "bfdd1.svg" },
] as const

type NavName = (typeof navItems)[number]["name"]

const orderStatuses: OrderStatus[] = [
  "Pending",
  "Processing",
  "Shipped",
  "Completed",
  "Cancelled",
]

const paymentStatuses: PaymentStatus[] = [
  "Pending Verification",
  "Awaiting COD",
  "Paid",
  "Refunded",
]

function orderBadgeClass(status: OrderStatus) {
  switch (status) {
    case "Completed":
      return "status-pill status-pill-completed"
    case "Processing":
      return "status-pill status-pill-processing"
    case "Shipped":
      return "status-pill status-pill-shipped"
    case "Cancelled":
      return "status-pill status-pill-cancelled"
    default:
      return "status-pill status-pill-pending"
  }
}

function stockBadge(product: Product) {
  if (product.stock <= 0) {
    return { label: "Out of Stock", cls: "product-status product-status-out-of-stock" }
  }
  if (product.stock <= product.reorder_level) {
    return { label: "Low Stock", cls: "product-status product-status-low-stock" }
  }
  return { label: "In Stock", cls: "product-status product-status-in-stock" }
}

export function AdminPortal({
  user,
  onUserUpdate,
  onSignOut,
}: {
  user: User
  onUserUpdate: (user: User) => void
  onSignOut: () => void
}) {
  const [active, setActive] = useState<NavName>("Dashboard")
  const [mobileOpen, setMobileOpen] = useState(false)
  const [logoutOpen, setLogoutOpen] = useState(false)

  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [orders, setOrders] = useState<Order[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [customers, setCustomers] = useState<CustomerSummary[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [notice, setNotice] = useState("")
  const [liveConnected, setLiveConnected] = useState(false)
  const [liveStockEvents, setLiveStockEvents] = useState<LiveStockEvent[]>([])
  const [liveProductDeltas, setLiveProductDeltas] = useState<
    Record<number, number>
  >({})
  const [liveTouchedIds, setLiveTouchedIds] = useState<number[]>([])

  // Order Receipt Inspection & Processing Modal
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [receiptReadOnly, setReceiptReadOnly] = useState(false)
  const [editOrderStatus, setEditOrderStatus] = useState<OrderStatus>("Pending")
  const [editPaymentStatus, setEditPaymentStatus] =
    useState<PaymentStatus>("Pending Verification")
  const [editTracking, setEditTracking] = useState("")
  const [editNotes, setEditNotes] = useState("")
  const [savingOrder, setSavingOrder] = useState(false)

  // Sales Management filters
  const [salesQuery, setSalesQuery] = useState("")
  const [salesStatusFilter, setSalesStatusFilter] = useState<
    "All" | OrderStatus
  >("All")

  // Product modal
  const [productModalOpen, setProductModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [productImagePreview, setProductImagePreview] = useState("")
  const [productImageUrl, setProductImageUrl] = useState("")
  const [productImageDataUrl, setProductImageDataUrl] = useState("")
  const [productImageFileName, setProductImageFileName] = useState("")
  const [bucketImages, setBucketImages] = useState<BucketImage[]>([])
  const [savingProduct, setSavingProduct] = useState(false)
  const [productQuery, setProductQuery] = useState("")
  const [productCategory, setProductCategory] = useState("All")

  useEffect(() => {
    if (productModalOpen) {
      const initialImg = editingProduct?.image
        ? resolveProductImage(editingProduct.image)
        : ""
      setProductImagePreview(initialImg)
      setProductImageUrl(initialImg)
      setProductImageDataUrl("")
      setProductImageFileName("")
      setSavingProduct(false)
      api
        .getBucketImages()
        .then((res) => setBucketImages(res.images))
        .catch(() => {})
    }
  }, [productModalOpen, editingProduct])

  // Customer & Inventory search
  const [customerQuery, setCustomerQuery] = useState("")
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerSummary | null>(null)
  const [inventoryQuery, setInventoryQuery] = useState("")

  // Reports analytics period filter & table pagination states
  const [reportRange, setReportRange] = useState<
    "all" | "30d" | "7d" | "today"
  >("all")
  const [salesPage, setSalesPage] = useState(1)
  const [productsPage, setProductsPage] = useState(1)
  const [customersPage, setCustomersPage] = useState(1)
  const [inventoryPage, setInventoryPage] = useState(1)
  const [reportLedgerPage, setReportLedgerPage] = useState(1)
  const [usersPage, setUsersPage] = useState(1)
  const [txHistoryPage, setTxHistoryPage] = useState(1)
  const [txFilter, setTxFilter] = useState<
    "all" | "sold" | "completed" | "cancelled"
  >("all")
  const [txQuery, setTxQuery] = useState("")
  const ADMIN_PAGE_SIZE = 6

  // User invite modal
  const [inviteOpen, setInviteOpen] = useState(false)

  // Settings profile
  const [profileName, setProfileName] = useState(user.name)
  const [profilePhone, setProfilePhone] = useState(user.phone)
  const [profileEmail, setProfileEmail] = useState(user.email)
  const [settingsTab, setSettingsTab] = useState<
    "Profile" | "System Settings" | "Notifications"
  >("Profile")
  const [avatarPreview, setAvatarPreview] = useState(
    user.avatar || "/assets/angel-lou-castro.png",
  )
  const [avatarDataUrl, setAvatarDataUrl] = useState("")
  const [avatarFileName, setAvatarFileName] = useState("")
  const [currentPassword, setCurrentPassword] = useState("")
  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsError, setSettingsError] = useState("")
  const [systemSettings, setSystemSettings] = useState(() => {
    const defaults = {
      storeName: "MiniLikha Handmade Beadwork",
      supportEmail: "support@minilikha.com",
      currency: "PHP (₱)",
      defaultShipping: "SPX Express",
      freeShippingThreshold: 1000,
      lowStockThreshold: 10,
    }
    try {
      return {
        ...defaults,
        ...JSON.parse(localStorage.getItem("minilikha_system_settings") || "{}"),
      }
    } catch {
      return defaults
    }
  })
  const [notificationSettings, setNotificationSettings] = useState(() => {
    const defaults = {
      newOrders: true,
      paymentVerification: true,
      orderCancellations: true,
      lowStock: true,
      newCustomers: false,
      weeklyReport: false,
    }
    try {
      return {
        ...defaults,
        ...JSON.parse(
          localStorage.getItem("minilikha_notification_settings") || "{}",
        ),
      }
    } catch {
      return defaults
    }
  })

  const flash = (msg: string) => {
    setNotice(msg)
    window.setTimeout(() => setNotice(""), 3000)
  }

  const loadingAllRef = useRef(false)
  const apiDownBackoffUntilRef = useRef(0)

  const loadAll = async (silent = false) => {
    if (loadingAllRef.current) return
    if (silent && Date.now() < apiDownBackoffUntilRef.current) return
    loadingAllRef.current = true
    try {
      const [dashRes, ordRes, prodRes, custRes, usrRes] = await Promise.all([
        api.getAdminDashboard(),
        api.getAllOrders(),
        api.getProducts(),
        api.getAdminCustomers(),
        api.getAdminUsers(),
      ])
      apiDownBackoffUntilRef.current = 0
      setDashboard(dashRes)
      setOrders(ordRes.orders)
      setProducts(prodRes.products)
      setCustomers(custRes.customers)
      setUsers(usrRes.users)
    } catch (err) {
      // Back off background polling for 20s if API is restarting (502/network)
      apiDownBackoffUntilRef.current = Date.now() + 20000
      if (!silent) {
        flash(err instanceof Error ? err.message : "Failed to load admin data")
      }
    } finally {
      loadingAllRef.current = false
    }
  }

  useEffect(() => {
    loadAll()
    api
      .getLiveStockEvents()
      .then((res) => setLiveStockEvents(res.events))
      .catch(() => {})

    const onFocus = () => {
      apiDownBackoffUntilRef.current = 0
      loadAll(true)
    }
    window.addEventListener("focus", onFocus)

    // Real-time SSE stock & order monitor
    const source = new EventSource(getLiveStreamUrl())
    source.onopen = () => {
      apiDownBackoffUntilRef.current = 0
      setLiveConnected(true)
      loadAll(true)
    }
    source.onmessage = (msg) => {
      setLiveConnected(true)
      try {
        const parsed = JSON.parse(msg.data)
        if (parsed.type === "connected" && Array.isArray(parsed.events)) {
          setLiveStockEvents(
            parsed.events.filter((e: LiveStockEvent) => e.type !== "buying"),
          )
        } else if (parsed.type === "stock_update") {
          if (parsed.event && parsed.event.type !== "buying") {
            const evt = parsed.event as LiveStockEvent
            setLiveStockEvents((prev) => [evt, ...prev].slice(0, 12))
            if (Array.isArray(evt.productIds) && evt.productIds.length > 0) {
              setLiveTouchedIds(evt.productIds)
              if (evt.deltas) {
                setLiveProductDeltas((prev) => ({ ...prev, ...evt.deltas }))
              }
              window.setTimeout(() => {
                setLiveTouchedIds((curr) =>
                  curr.filter((id) => !evt.productIds.includes(id)),
                )
              }, 6000)
            }
          }
          loadAll(true)
        }
      } catch {
        loadAll(true)
      }
    }
    source.onerror = () => {
      setLiveConnected(false)
      apiDownBackoffUntilRef.current = Date.now() + 20000
    }

    const timer = window.setInterval(() => {
      if (!document.hidden) loadAll(true)
    }, 25000)
    return () => {
      source.close()
      window.removeEventListener("focus", onFocus)
      window.clearInterval(timer)
    }
  }, [])

  const openOrderReceipt = (order: Order, readOnly = false) => {
    setSelectedOrder(order)
    setReceiptReadOnly(readOnly || order.order_status === "Cancelled")
    setEditOrderStatus(order.order_status)
    setEditPaymentStatus(order.payment_status)
    setEditTracking(order.tracking_number || "")
    setEditNotes(order.admin_notes || "")
  }

  const handleSaveOrder = async (
    overridePayment?: PaymentStatus,
    overrideOrder?: OrderStatus,
  ) => {
    if (!selectedOrder) return
    setSavingOrder(true)
    try {
      const { order } = await api.updateOrderStatus(selectedOrder.id, {
        order_status: overrideOrder ?? editOrderStatus,
        payment_status: overridePayment ?? editPaymentStatus,
        tracking_number: editTracking,
        admin_notes: editNotes,
      })
      setSelectedOrder(order)
      setEditOrderStatus(order.order_status)
      setEditPaymentStatus(order.payment_status)
      await loadAll()
      flash(`Order ${order.order_number} updated! Customer history synced.`)
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not update order")
    } finally {
      setSavingOrder(false)
    }
  }

  const handleProductImageChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith("image/")) {
      flash("Please select a valid image file (JPG, PNG, WebP).")
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      flash("Image file must be smaller than 8 MB.")
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || "")
      setProductImageDataUrl(dataUrl)
      setProductImagePreview(dataUrl)
      setProductImageFileName(file.name)
    }
    reader.readAsDataURL(file)
  }

  const handleAvatarChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!/^image\/(png|jpe?g)$/i.test(file.type)) {
      setSettingsError("Profile photo must be a JPG or PNG image.")
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setSettingsError("Profile photo must be 2MB or smaller.")
      return
    }
    setSettingsError("")
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || "")
      setAvatarDataUrl(dataUrl)
      setAvatarPreview(dataUrl)
      setAvatarFileName(file.name)
    }
    reader.readAsDataURL(file)
  }

  const handleSaveSettings = async () => {
    setSettingsError("")
    if (newPassword || confirmPassword) {
      if (!currentPassword) {
        setSettingsError("Enter your current password to set a new one.")
        setSettingsTab("Profile")
        return
      }
      if (newPassword.length < 6) {
        setSettingsError("New password must be at least 6 characters.")
        setSettingsTab("Profile")
        return
      }
      if (newPassword !== confirmPassword) {
        setSettingsError("New password and confirmation do not match.")
        setSettingsTab("Profile")
        return
      }
    }

    setSavingSettings(true)
    try {
      const res = await api.updateProfile({
        name: profileName,
        email: profileEmail,
        phone: profilePhone,
        avatarDataUrl: avatarDataUrl || undefined,
        avatarFileName: avatarFileName || undefined,
        currentPassword: newPassword ? currentPassword : undefined,
        newPassword: newPassword || undefined,
      })
      onUserUpdate(res.user)
      setAvatarPreview(res.user.avatar || avatarPreview)
      setAvatarDataUrl("")
      setAvatarFileName("")
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
      localStorage.setItem(
        "minilikha_system_settings",
        JSON.stringify(systemSettings),
      )
      localStorage.setItem(
        "minilikha_notification_settings",
        JSON.stringify(notificationSettings),
      )
      flash("Settings configuration saved")
    } catch (err) {
      setSettingsError(
        err instanceof Error ? err.message : "Failed to save settings.",
      )
    } finally {
      setSavingSettings(false)
    }
  }

  const handleSaveProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const chosenUrl = productImageUrl.trim()
    if (!editingProduct && !productImageDataUrl && !chosenUrl) {
      flash("Please upload or choose a product picture first.")
      return
    }

    const payload = {
      name: String(form.get("name") || "").trim(),
      sku: String(form.get("sku") || "").trim(),
      category: String(form.get("category") || "Charms"),
      price: Number(form.get("price") || 0),
      stock: Number(form.get("stock") || 0),
      reorder_level: Number(form.get("reorder_level") || 10),
      image: chosenUrl || editingProduct?.image || "",
      imageDataUrl: productImageDataUrl || undefined,
      imageFileName: productImageFileName || undefined,
      badge: String(form.get("badge") || "").trim(),
      description: String(form.get("description") || "").trim(),
    }

    setSavingProduct(true)
    try {
      if (editingProduct) {
        await api.updateProduct(editingProduct.id, payload)
        flash(`Updated ${payload.name} in Supabase`)
      } else {
        await api.createProduct(payload)
        flash(`Uploaded picture to Supabase bucket & added ${payload.name}`)
      }
      setProductModalOpen(false)
      setEditingProduct(null)
      await loadAll()
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to save product")
    } finally {
      setSavingProduct(false)
    }
  }

  const adjustStock = async (product: Product, delta: number) => {
    const nextStock = Math.max(0, product.stock + delta)
    try {
      await api.updateProduct(product.id, { stock: nextStock })
      await loadAll()
    } catch (err) {
      flash(err instanceof Error ? err.message : "Stock update failed")
    }
  }

  const filteredOrders = useMemo(() => {
    const q = salesQuery.trim().toLowerCase()
    return orders.filter((order) => {
      const matchesStatus =
        salesStatusFilter === "All" || order.order_status === salesStatusFilter
      const matchesQuery =
        !q ||
        order.order_number.toLowerCase().includes(q) ||
        order.tracking_number.toLowerCase().includes(q) ||
        (order.cancel_reason || "").toLowerCase().includes(q) ||
        order.customer_name.toLowerCase().includes(q) ||
        order.customer_email.toLowerCase().includes(q) ||
        order.payment_reference.toLowerCase().includes(q) ||
        order.items.some((i) => i.product_name.toLowerCase().includes(q))
      return matchesStatus && matchesQuery
    })
  }, [orders, salesQuery, salesStatusFilter])

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase()
    return products.filter(
      (p) =>
        (productCategory === "All" || p.category === productCategory) &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q)),
    )
  }, [products, productQuery, productCategory])

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase()
    return customers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q),
    )
  }, [customers, customerQuery])

  const totalUnitsBeingBought = useMemo(
    () => products.reduce((sum, p) => sum + (p.in_carts || 0), 0),
    [products],
  )

  const filteredInventory = useMemo(() => {
    const q = inventoryQuery.trim().toLowerCase()
    return products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q),
    )
  }, [products, inventoryQuery])

  useEffect(() => {
    setSalesPage(1)
  }, [salesQuery, salesStatusFilter])

  useEffect(() => {
    setProductsPage(1)
  }, [productQuery, productCategory])

  useEffect(() => {
    setCustomersPage(1)
  }, [customerQuery])

  useEffect(() => {
    setInventoryPage(1)
  }, [inventoryQuery])

  useEffect(() => {
    setReportLedgerPage(1)
  }, [reportRange])

  useEffect(() => {
    setTxHistoryPage(1)
  }, [txFilter, txQuery])

  // Build Transaction History strictly from real transactions (never add-to-cart)
  const transactionHistory = useMemo(() => {
    type TxEntry = {
      id: string
      badge: "SOLD" | "VERIFIED / PAID" | "COMPLETED" | "RESTORED"
      filterGroup: "sold" | "completed" | "cancelled"
      title: string
      detail: string
      amount: number
      timestamp: string
      order: Order
    }

    const entries: TxEntry[] = []
    for (const o of orders) {
      const itemsText = o.items
        .map((i) => `${i.quantity}× ${i.product_name}`)
        .join(", ")

      // Original purchase transaction
      entries.push({
        id: `tx-placed-${o.id}`,
        badge: "SOLD",
        filterGroup: "sold",
        title: `Order ${o.order_number} by ${o.customer_name}: ${itemsText}`,
        detail: `${o.payment_method}${o.bank_name ? ` (${o.bank_name})` : ""} · ${o.shipping_method}${o.tracking_number ? ` · Trk ${o.tracking_number}` : ""}`,
        amount: o.total,
        timestamp: o.placed_at,
        order: o,
      })

      // Subsequent cancellation / completion / payment verification transaction
      if (o.order_status === "Cancelled") {
        entries.push({
          id: `tx-cancel-${o.id}`,
          badge: "RESTORED",
          filterGroup: "cancelled",
          title: `Order ${o.order_number} cancelled by ${o.customer_name} — stock restored${o.cancel_reason ? ` (${o.cancel_reason})` : ""}`,
          detail: `${itemsText} returned to active inventory`,
          amount: o.total,
          timestamp: o.updated_at || o.placed_at,
          order: o,
        })
      } else if (
        o.order_status === "Completed" ||
        o.order_status === "Shipped"
      ) {
        entries.push({
          id: `tx-done-${o.id}`,
          badge: "COMPLETED",
          filterGroup: "completed",
          title: `Order ${o.order_number} (${o.customer_name}) marked ${o.order_status}`,
          detail: `Payment: ${o.payment_status}${o.tracking_number ? ` · Tracking ${o.tracking_number}` : ""}`,
          amount: o.total,
          timestamp: o.updated_at || o.placed_at,
          order: o,
        })
      } else if (o.payment_status === "Paid") {
        entries.push({
          id: `tx-paid-${o.id}`,
          badge: "VERIFIED / PAID",
          filterGroup: "completed",
          title: `Payment verified for Order ${o.order_number} (${o.customer_name})`,
          detail: `${o.payment_method}${o.payment_reference ? ` · Ref ${o.payment_reference}` : ""} · Status: ${o.order_status}`,
          amount: o.total,
          timestamp: o.updated_at || o.placed_at,
          order: o,
        })
      }
    }

    entries.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    )

    const q = txQuery.trim().toLowerCase()
    return entries.filter((tx) => {
      const matchesGroup = txFilter === "all" || tx.filterGroup === txFilter
      const matchesQuery =
        !q ||
        tx.title.toLowerCase().includes(q) ||
        tx.detail.toLowerCase().includes(q)
      return matchesGroup && matchesQuery
    })
  }, [orders, txFilter, txQuery])

  const slicePage = <T,>(items: T[], page: number) => {
    const totalPages = Math.max(1, Math.ceil(items.length / ADMIN_PAGE_SIZE))
    const safe = Math.min(Math.max(1, page), totalPages)
    const start = (safe - 1) * ADMIN_PAGE_SIZE
    return items.slice(start, start + ADMIN_PAGE_SIZE)
  }

  const reportOrders = useMemo(() => {
    if (reportRange === "all") return orders
    const now = Date.now()
    const cutoff =
      reportRange === "today"
        ? new Date(new Date().setHours(0, 0, 0, 0)).getTime()
        : reportRange === "7d"
          ? now - 7 * 24 * 60 * 60 * 1000
          : now - 30 * 24 * 60 * 60 * 1000
    return orders.filter((o) => new Date(o.placed_at).getTime() >= cutoff)
  }, [orders, reportRange])

  const paymentBreakdown = useMemo(() => {
    const map: Record<string, { count: number; total: number }> = {
      "Bank transfer": { count: 0, total: 0 },
      GCash: { count: 0, total: 0 },
      "Cash on delivery": { count: 0, total: 0 },
    }
    for (const o of reportOrders) {
      if (o.order_status === "Cancelled") continue
      if (!map[o.payment_method]) map[o.payment_method] = { count: 0, total: 0 }
      map[o.payment_method].count += 1
      map[o.payment_method].total += o.total
    }
    return map
  }, [reportOrders])

  const reportAnalytics = useMemo(() => {
    const validOrders = reportOrders.filter((o) => o.order_status !== "Cancelled")
    const cancelledOrders = reportOrders.filter(
      (o) => o.order_status === "Cancelled",
    )
    const netRevenue = validOrders.reduce((s, o) => s + o.total, 0)
    const paidRevenue = validOrders
      .filter((o) => o.payment_status === "Paid")
      .reduce((s, o) => s + o.total, 0)
    const pendingRevenue = Math.max(0, netRevenue - paidRevenue)
    const shippingCollected = validOrders.reduce((s, o) => s + o.shipping_fee, 0)
    const unitsSold = validOrders.reduce(
      (s, o) => s + o.items.reduce((is, i) => is + i.quantity, 0),
      0,
    )
    const avgOrderValue = validOrders.length ? netRevenue / validOrders.length : 0
    const completedCount = reportOrders.filter(
      (o) => o.order_status === "Completed" || o.order_status === "Shipped",
    ).length

    // Daily sales trend (group by YYYY-MM-DD, up to last 7 dates with activity)
    const dailyMap = new Map<
      string,
      { label: string; revenue: number; orders: number }
    >()
    for (const o of [...validOrders].reverse()) {
      const d = new Date(o.placed_at)
      const key = d.toISOString().slice(0, 10)
      const label = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })
      const cur = dailyMap.get(key) || { label, revenue: 0, orders: 0 }
      cur.revenue += o.total
      cur.orders += 1
      dailyMap.set(key, cur)
    }
    const dailySeries = Array.from(dailyMap.values()).slice(-7)
    const maxDailyRevenue = Math.max(
      1,
      ...dailySeries.map((d) => d.revenue),
    )

    // Order status counts
    const statusCounts: Record<OrderStatus, number> = {
      Pending: 0,
      Processing: 0,
      Shipped: 0,
      Completed: 0,
      Cancelled: 0,
    }
    for (const o of reportOrders) {
      statusCounts[o.order_status] = (statusCounts[o.order_status] || 0) + 1
    }

    // Top products & Category revenue
    const productById = new Map(products.map((p) => [p.id, p]))
    const prodSales = new Map<
      number,
      {
        id: number
        name: string
        image: string
        category: string
        units: number
        revenue: number
        stock: number
      }
    >()
    const categorySales = new Map<string, { revenue: number; units: number }>()

    for (const o of validOrders) {
      for (const item of o.items) {
        const liveProd = productById.get(item.product_id)
        const cat = liveProd?.category || "Other"
        const pEntry = prodSales.get(item.product_id) || {
          id: item.product_id,
          name: item.product_name,
          image: liveProd?.image || item.product_image,
          category: cat,
          units: 0,
          revenue: 0,
          stock: liveProd?.stock ?? 0,
        }
        pEntry.units += item.quantity
        pEntry.revenue += item.line_total
        prodSales.set(item.product_id, pEntry)

        const cEntry = categorySales.get(cat) || { revenue: 0, units: 0 }
        cEntry.revenue += item.line_total
        cEntry.units += item.quantity
        categorySales.set(cat, cEntry)
      }
    }

    const topProducts = Array.from(prodSales.values())
      .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
      .slice(0, 6)

    const categoriesRanked = Array.from(categorySales.entries())
      .map(([name, val]) => ({ name, ...val }))
      .sort((a, b) => b.revenue - a.revenue)

    // Courier distribution
    const courierMap = new Map<string, { count: number; total: number }>()
    for (const o of validOrders) {
      const cur = courierMap.get(o.shipping_method) || { count: 0, total: 0 }
      cur.count += 1
      cur.total += o.total
      courierMap.set(o.shipping_method, cur)
    }
    const couriers = Array.from(courierMap.entries())
      .map(([name, val]) => ({ name, ...val }))
      .sort((a, b) => b.count - a.count)

    // Cancellation reasons summary
    const reasonMap = new Map<string, number>()
    for (const o of cancelledOrders) {
      const r = o.cancel_reason || "Cancelled by Admin / No reason specified"
      reasonMap.set(r, (reasonMap.get(r) || 0) + 1)
    }
    const cancelReasons = Array.from(reasonMap.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count)

    // Inventory valuation
    const totalStockUnits = products.reduce((s, p) => s + p.stock, 0)
    const inventoryRetailValue = products.reduce(
      (s, p) => s + p.stock * p.price,
      0,
    )
    const lowOrOutCount = products.filter(
      (p) => p.stock <= p.reorder_level,
    ).length

    return {
      validOrders,
      cancelledOrders,
      netRevenue,
      paidRevenue,
      pendingRevenue,
      shippingCollected,
      unitsSold,
      avgOrderValue,
      completedCount,
      dailySeries,
      maxDailyRevenue,
      statusCounts,
      topProducts,
      categoriesRanked,
      couriers,
      cancelReasons,
      totalStockUnits,
      inventoryRetailValue,
      lowOrOutCount,
      prodSales,
    }
  }, [reportOrders, products])

  const downloadCsvReport = () => {
    const headers = [
      "Order Number",
      "Customer",
      "Email",
      "Courier",
      "Payment Method",
      "Bank",
      "Reference",
      "Payment Status",
      "Order Status",
      "Tracking Number",
      "Cancel Reason",
      "Subtotal",
      "Shipping Fee",
      "Total",
      "Placed At",
    ]
    const rows = reportOrders.map((o) => [
      o.order_number,
      o.customer_name,
      o.customer_email,
      o.shipping_method,
      o.payment_method,
      o.bank_name,
      o.payment_reference,
      o.payment_status,
      o.order_status,
      o.tracking_number || "",
      o.cancel_reason || "",
      o.subtotal.toFixed(2),
      o.shipping_fee.toFixed(2),
      o.total.toFixed(2),
      o.placed_at,
    ])
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `minilikha-sales-report-${reportRange}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const downloadInventoryCsvReport = () => {
    const headers = [
      "SKU",
      "Product Name",
      "Category",
      "Unit Price",
      "Stock Left",
      "Reorder Level",
      "Stock Retail Valuation",
      "Units Sold",
      "Gross Revenue",
      "Status",
    ]
    const rows = products.map((p) => {
      const sold = reportAnalytics.prodSales.get(p.id)
      return [
        p.sku,
        p.name,
        p.category,
        p.price.toFixed(2),
        p.stock,
        p.reorder_level,
        (p.price * p.stock).toFixed(2),
        sold?.units || 0,
        (sold?.revenue || 0).toFixed(2),
        stockBadge(p).label,
      ]
    })
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `minilikha-inventory-report-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="admin-portal">
      {/* Sidebar */}
      {mobileOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-[#4a1936]/35 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        className={`brand-sidebar fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col justify-between p-5 text-white transition-transform duration-200 lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div>
          <div className="flex items-center justify-between px-2 pb-6">
            <img
              src="/assets/32708.png"
              alt="MiniLikha"
              className="h-11 w-auto object-contain brightness-0 invert"
            />
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
              Admin
            </span>
          </div>
          <nav className="space-y-1.5" aria-label="Admin navigation">
            {navItems.map((item) => {
              const isActive = active === item.name
              return (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => {
                    setActive(item.name)
                    setMobileOpen(false)
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition ${
                    isActive
                      ? "bg-white text-[#be185d] shadow-md"
                      : "text-white/85 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <img
                    src={`/assets/${item.icon}`}
                    alt=""
                    className={`size-4 ${
                      isActive ? "nav-icon-active" : "nav-icon-inactive"
                    }`}
                  />
                  <span>{item.name}</span>
                  {item.name === "Sales Management" &&
                    (dashboard?.metrics.pendingVerification || 0) > 0 && (
                      <span className="ml-auto rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white">
                        {dashboard?.metrics.pendingVerification}
                      </span>
                    )}
                </button>
              )
            })}
          </nav>
        </div>
      </aside>

      {/* Main Content */}
      <div className="min-h-dvh lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-white/80 bg-white/60 px-4 shadow-[0_6px_24px_rgba(219,39,119,0.07)] backdrop-blur-2xl sm:px-7 lg:px-9">
          <button
            aria-label="Open navigation"
            className="flex size-10 items-center justify-center rounded-xl bg-white text-[#ec4899] shadow-sm lg:hidden"
            onClick={() => setMobileOpen(true)}
          >
            ☰
          </button>
          <div className="flex items-center gap-2.5">
            <p className="text-sm font-bold text-[#4a1936]">{active}</p>
            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/90 px-2.5 py-1 text-[11px] font-bold text-emerald-700 sm:inline-flex">
              <span
                className={`size-2 rounded-full ${
                  liveConnected
                    ? "animate-pulse bg-emerald-500"
                    : "bg-amber-400"
                }`}
              />
              Live Sync
            </span>
            {notice && (
              <span className="rounded-full bg-[#e5f5ee] px-3 py-1 text-xs font-bold text-[#2f7a5d]">
                {notice}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              aria-label="Open logout confirmation"
              className="flex items-center gap-3 rounded-xl p-1.5 pr-3 text-left transition-colors hover:bg-white"
              onClick={() => setLogoutOpen(true)}
            >
              <img
                alt=""
                className="size-9 rounded-xl object-cover"
                src={user.avatar || "/assets/angel-lou-castro.png"}
              />
              <span className="hidden sm:block">
                <span className="block text-xs font-bold text-[#6b274e]">
                  {user.name}
                </span>
                <span className="mt-0.5 block text-[10px] uppercase text-[#9d5b7f]">
                  {user.role}
                </span>
              </span>
            </button>
          </div>
        </header>

        <main className="p-4 sm:p-7 lg:p-9">
          {active === "Dashboard" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    MiniLikha Back-Office
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Admin Overview
                  </h1>
                </div>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => setActive("Sales Management")}
                >
                  Process Orders & Receipts
                </button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="panel p-5">
                  <p className="text-xs font-semibold text-[#9d5b7f]">
                    Total Sales Revenue
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    ₱{(dashboard?.metrics.totalSales || 0).toLocaleString()}
                  </p>
                  <p className="mt-1 text-xs text-[#41aa84]">
                    {dashboard?.metrics.completedOrders || 0} completed orders
                  </p>
                </div>
                <div className="panel p-5">
                  <p className="text-xs font-semibold text-[#9d5b7f]">
                    Pending Verification
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#d63a5f]">
                    {dashboard?.metrics.pendingVerification || 0}
                  </p>
                  <p className="mt-1 text-xs text-[#9d5b7f]">
                    Bank / GCash receipts to check
                  </p>
                </div>
                <div className="panel p-5">
                  <p className="text-xs font-semibold text-[#9d5b7f]">
                    Active Orders
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#ec4899]">
                    {dashboard?.metrics.pendingOrders || 0}
                  </p>
                  <p className="mt-1 text-xs text-[#9d5b7f]">
                    Out of {dashboard?.metrics.totalOrders || 0} total orders
                  </p>
                </div>
                <div className="panel p-5">
                  <p className="text-xs font-semibold text-[#9d5b7f]">
                    Registered Customers
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    {dashboard?.metrics.totalCustomers || 0}
                  </p>
                  <p className="mt-1 text-xs text-[#9d5b7f]">
                    Accounts synced with storefront
                  </p>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel overflow-hidden lg:col-span-2">
                  <div className="flex items-center justify-between border-b border-[#fce4f1] px-5 py-4">
                    <h2 className="text-sm font-bold text-[#4a1936]">
                      Recent Customer Orders & Receipts
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActive("Sales Management")}
                      className="text-xs font-bold text-[#ec4899] hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                        <tr>
                          <th className="table-cell">Order #</th>
                          <th className="table-cell">Customer</th>
                          <th className="table-cell">Payment</th>
                          <th className="table-cell">Total</th>
                          <th className="table-cell">Status</th>
                          <th className="table-cell">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#fdf0f7]">
                        {(dashboard?.recentOrders || []).map((order) => (
                          <tr key={order.id} className="hover:bg-[#fff8fc]">
                            <td className="table-cell">
                              <div className="font-bold text-[#4a1936]">
                                {order.order_number}
                              </div>
                              {order.tracking_number && (
                                <div className="text-[10px] font-semibold text-[#be185d]">
                                  Trk: {order.tracking_number}
                                </div>
                              )}
                            </td>
                            <td className="table-cell">
                              <div className="font-semibold">
                                {order.customer_name}
                              </div>
                              <div className="text-[11px] text-[#9d5b7f]">
                                {order.customer_email}
                              </div>
                            </td>
                            <td className="table-cell">
                              <div>{order.payment_method}</div>
                              <div className="text-[11px] text-[#9d5b7f]">
                                {order.payment_status}
                              </div>
                            </td>
                            <td className="table-cell font-bold">
                              ₱{order.total.toFixed(2)}
                            </td>
                            <td className="table-cell">
                              <span
                                className={orderBadgeClass(order.order_status)}
                              >
                                {order.order_status}
                              </span>
                              {order.order_status === "Cancelled" &&
                                order.cancel_reason && (
                                  <div
                                    className="mt-1 max-w-[180px] truncate text-[10px] font-semibold text-rose-600"
                                    title={order.cancel_reason}
                                  >
                                    Reason: {order.cancel_reason}
                                  </div>
                                )}
                            </td>
                            <td className="table-cell">
                              <button
                                type="button"
                                onClick={() => openOrderReceipt(order)}
                                className="rounded-lg bg-[#fde7f3] px-3 py-1.5 text-[11px] font-bold text-[#be185d] hover:bg-[#fbcfe8]"
                              >
                                Check Receipt
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="panel p-5">
                  <div className="flex items-center justify-between pb-3">
                    <h2 className="text-sm font-bold text-[#4a1936]">
                      Low Stock Alerts
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActive("Inventory")}
                      className="text-xs font-bold text-[#ec4899] hover:underline"
                    >
                      Restock
                    </button>
                  </div>
                  <div className="space-y-3">
                    {(dashboard?.lowStockProducts || []).length === 0 ? (
                      <p className="text-xs text-[#9d5b7f]">
                        All products are well-stocked.
                      </p>
                    ) : (
                      dashboard?.lowStockProducts.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-xl border border-[#fdf0f7] p-3"
                        >
                          <div>
                            <p className="text-xs font-bold text-[#4a1936]">
                              {p.name}
                            </p>
                            <p className="text-[11px] text-[#9d5b7f]">
                              {p.sku}
                            </p>
                          </div>
                          <span className={stockBadge(p).cls}>
                            {p.stock} left
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {active === "Sales Management" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Admin-Only Order & Receipt Processing
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Sales Management
                  </h1>
                </div>
                <input
                  value={salesQuery}
                  onChange={(e) => setSalesQuery(e.target.value)}
                  placeholder="Search order #, customer, ref #..."
                  className="form-input max-w-xs"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {(["All", ...orderStatuses] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setSalesStatusFilter(status)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                      salesStatusFilter === status
                        ? "bg-[#ec4899] text-white"
                        : "bg-white text-[#6b274e] hover:bg-[#fde7f3]"
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>

              <div className="panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="table-cell">Order #</th>
                        <th className="table-cell">Customer</th>
                        <th className="table-cell">Items</th>
                        <th className="table-cell">Payment & Ref</th>
                        <th className="table-cell">Total</th>
                        <th className="table-cell">Order Status</th>
                        <th className="table-cell">Date</th>
                        <th className="table-cell">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {slicePage(filteredOrders, salesPage).map((order) => (
                        <tr key={order.id} className="hover:bg-[#fff8fc]">
                          <td className="table-cell">
                            <div className="font-bold text-[#4a1936]">
                              {order.order_number}
                            </div>
                            {order.tracking_number && (
                              <div className="text-[10px] font-semibold text-[#be185d]">
                                Trk: {order.tracking_number}
                              </div>
                            )}
                          </td>
                          <td className="table-cell">
                            <div className="font-semibold">
                              {order.customer_name}
                            </div>
                            <div className="text-[11px] text-[#9d5b7f]">
                              {order.customer_email}
                            </div>
                          </td>
                          <td className="table-cell">
                            {order.items.reduce((s, i) => s + i.quantity, 0)}{" "}
                            item(s)
                          </td>
                          <td className="table-cell">
                            <div className="font-semibold">
                              {order.payment_method}
                              {order.bank_name ? ` · ${order.bank_name}` : ""}
                            </div>
                            <div className="text-[11px] text-[#9d5b7f]">
                              {order.payment_status}
                              {order.payment_reference
                                ? ` · ${order.payment_reference}`
                                : ""}
                            </div>
                          </td>
                          <td className="table-cell font-bold text-[#4a1936]">
                            ₱{order.total.toFixed(2)}
                          </td>
                          <td className="table-cell">
                            <span
                              className={orderBadgeClass(order.order_status)}
                            >
                              {order.order_status}
                            </span>
                            {order.order_status === "Cancelled" &&
                              order.cancel_reason && (
                                <div
                                  className="mt-1 max-w-[200px] truncate text-[10px] font-semibold text-rose-600"
                                  title={order.cancel_reason}
                                >
                                  Reason: {order.cancel_reason}
                                </div>
                              )}
                          </td>
                          <td className="table-cell text-[#9d5b7f]">
                            {new Date(order.placed_at).toLocaleDateString()}
                          </td>
                          <td className="table-cell">
                            {order.order_status === "Cancelled" ? (
                              <button
                                type="button"
                                onClick={() => openOrderReceipt(order, true)}
                                className="rounded-lg bg-[#fde7f3] px-3 py-1.5 text-[11px] font-bold text-[#be185d] hover:bg-[#fbcfe8]"
                              >
                                View Receipt
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openOrderReceipt(order, false)}
                                className="rounded-lg bg-[#ec4899] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#be185d]"
                              >
                                Inspect & Process
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <GlassPagination
                  currentPage={salesPage}
                  totalItems={filteredOrders.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="orders"
                  onPageChange={setSalesPage}
                />
              </div>
            </div>
          )}

          {active === "Transaction History" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    <span className="size-2 animate-pulse rounded-full bg-emerald-500" />
                    Verified Order & Stock Transactions Only
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Transaction History
                  </h1>
                </div>
                <input
                  value={txQuery}
                  onChange={(e) => setTxQuery(e.target.value)}
                  placeholder="Search order #, customer, item..."
                  className="form-input max-w-xs"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["all", "All Transactions"],
                    ["sold", "Sold / Ordered"],
                    ["completed", "Paid & Completed"],
                    ["cancelled", "Cancelled / Stock Restored"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTxFilter(key)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                      txFilter === key
                        ? "bg-[#ec4899] text-white shadow-sm"
                        : "bg-white/80 text-[#6b274e] hover:bg-[#fde7f3]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="panel overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#fce4f1] px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <span className="size-2.5 animate-pulse rounded-full bg-emerald-500" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#4a1936]">
                      Transaction Activity Log
                    </h2>
                  </div>
                  <span className="text-[11px] font-semibold text-[#9d5b7f]">
                    Updates automatically when orders are placed, verified, completed, or cancelled
                  </span>
                </div>

                {transactionHistory.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-[#9d5b7f]">
                    No transactions match this filter yet.
                  </p>
                ) : (
                  <div className="space-y-2 p-4 sm:p-5">
                    {slicePage(transactionHistory, txHistoryPage).map((tx) => (
                      <div
                        key={tx.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#fce4f1] bg-white/80 px-4 py-3 text-xs shadow-sm transition hover:bg-[#fff8fc]"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                tx.badge === "SOLD"
                                  ? "bg-[#fde7f3] text-[#be185d]"
                                  : tx.badge === "RESTORED"
                                    ? "bg-rose-100 text-rose-700"
                                    : "bg-emerald-100 text-emerald-700"
                              }`}
                            >
                              {tx.badge}
                            </span>
                            <span className="font-bold text-[#4a1936]">
                              {tx.title}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#9d5b7f]">
                            {tx.detail}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <p className="font-bold text-[#be185d]">
                              ₱{tx.amount.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                            </p>
                            <p className="text-[11px] text-[#9d5b7f]">
                              {new Date(tx.timestamp).toLocaleString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openOrderReceipt(tx.order, true)}
                            className="rounded-lg bg-[#fde7f3] px-3 py-1.5 text-[11px] font-bold text-[#be185d] hover:bg-[#fbcfe8]"
                          >
                            View Receipt
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <GlassPagination
                  currentPage={txHistoryPage}
                  totalItems={transactionHistory.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="transactions"
                  onPageChange={setTxHistoryPage}
                />
              </div>
            </div>
          )}

          {active === "Products" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Synced Storefront Catalog
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Products
                  </h1>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Search products or SKU..."
                    className="form-input w-56"
                  />
                  <select
                    value={productCategory}
                    onChange={(e) => setProductCategory(e.target.value)}
                    className="form-input w-40"
                  >
                    {[
                      "All",
                      "Necklaces",
                      "Charms",
                      "Bracelets",
                      "Bead Mixes",
                      "DIY Kits",
                    ].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      setEditingProduct(null)
                      setProductModalOpen(true)
                    }}
                  >
                    + Add Product
                  </button>
                </div>
              </div>

              <div className="panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="product-cell">Product</th>
                        <th className="product-cell">SKU</th>
                        <th className="product-cell">Category</th>
                        <th className="product-cell">Price</th>
                        <th className="product-cell">Stock</th>
                        <th className="product-cell">Status</th>
                        <th className="product-cell">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {slicePage(filteredProducts, productsPage).map((p) => (
                        <tr key={p.id} className="hover:bg-[#fff8fc]">
                          <td className="product-cell">
                            <div className="flex items-center gap-3">
                              <img
                                src={resolveProductImage(p.image)}
                                alt=""
                                className="size-10 rounded-lg object-cover"
                                onError={(e) => {
                                  if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                                    e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                  }
                                }}
                              />
                              <span className="font-bold text-[#4a1936]">
                                {p.name}
                              </span>
                            </div>
                          </td>
                          <td className="product-cell text-[#9d5b7f]">
                            {p.sku}
                          </td>
                          <td className="product-cell">{p.category}</td>
                          <td className="product-cell font-bold">
                            ₱{p.price.toFixed(2)}
                          </td>
                          <td className="product-cell font-bold">{p.stock}</td>
                          <td className="product-cell">
                            <span className={stockBadge(p).cls}>
                              {stockBadge(p).label}
                            </span>
                          </td>
                          <td className="product-cell">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(p)
                                setProductModalOpen(true)
                              }}
                              className="mr-2 rounded-lg bg-[#fde7f3] px-2.5 py-1 text-[11px] font-bold text-[#be185d]"
                            >
                              Edit
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <GlassPagination
                  currentPage={productsPage}
                  totalItems={filteredProducts.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="products"
                  onPageChange={setProductsPage}
                />
              </div>
            </div>
          )}

          {active === "Customers" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Registered Accounts
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Customers
                  </h1>
                </div>
                <input
                  value={customerQuery}
                  onChange={(e) => setCustomerQuery(e.target.value)}
                  placeholder="Search name, email, phone..."
                  className="form-input max-w-xs"
                />
              </div>

              <div className="panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="table-cell">Account ID</th>
                        <th className="table-cell">Customer</th>
                        <th className="table-cell">Phone</th>
                        <th className="table-cell">Saved Address</th>
                        <th className="table-cell">Orders</th>
                        <th className="table-cell">Total Spent</th>
                        <th className="table-cell">Credentials</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {slicePage(filteredCustomers, customersPage).map((c) => (
                        <tr key={c.id} className="hover:bg-[#fff8fc]">
                          <td className="table-cell font-bold text-[#be185d]">
                            #USR-{String(c.id).padStart(4, "0")}
                          </td>
                          <td className="table-cell">
                            <div className="font-bold text-[#4a1936]">
                              {c.name}
                            </div>
                            <div className="text-[11px] text-[#9d5b7f]">
                              {c.email}
                            </div>
                          </td>
                          <td className="table-cell">{c.phone || "—"}</td>
                          <td className="table-cell max-w-xs truncate">
                            {[c.street, c.barangay, c.city, c.province]
                              .filter(Boolean)
                              .join(", ") || "—"}
                          </td>
                          <td className="table-cell font-bold">
                            {c.order_count}
                          </td>
                          <td className="table-cell font-bold text-[#be185d]">
                            ₱{c.total_spent.toFixed(2)}
                          </td>
                          <td className="table-cell">
                            <button
                              type="button"
                              onClick={() => setSelectedCustomer(c)}
                              className="rounded-lg bg-[#fde7f3] px-3 py-1.5 text-[11px] font-bold text-[#be185d] hover:bg-[#fbcfe8]"
                            >
                              View Info
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <GlassPagination
                  currentPage={customersPage}
                  totalItems={filteredCustomers.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="customers"
                  onPageChange={setCustomersPage}
                />
              </div>
            </div>
          )}

          {active === "Inventory" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    <span className="size-2 animate-pulse rounded-full bg-emerald-500" />
                    Real-Time Live Stock Control
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Inventory
                  </h1>
                </div>
                <input
                  value={inventoryQuery}
                  onChange={(e) => setInventoryQuery(e.target.value)}
                  placeholder="Search SKU or item..."
                  className="form-input max-w-xs"
                />
              </div>

              <div className="panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="table-cell">Item</th>
                        <th className="table-cell">SKU</th>
                        <th className="table-cell">Reorder Level</th>
                        <th className="table-cell">Status</th>
                        <th className="table-cell">Live Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {slicePage(filteredInventory, inventoryPage).map((p) => {
                        const isLiveFlash = liveTouchedIds.includes(p.id)
                        const lastDelta = liveProductDeltas[p.id]
                        return (
                          <tr
                            key={p.id}
                            className={`transition-colors duration-500 ${
                              isLiveFlash
                                ? "bg-[#fde7f3]/80"
                                : "hover:bg-[#fff8fc]"
                            }`}
                          >
                            <td className="table-cell font-bold text-[#4a1936]">
                              <div className="flex items-center gap-2">
                                <span>{p.name}</span>
                                {isLiveFlash && lastDelta !== undefined && (
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      lastDelta < 0
                                        ? "bg-rose-100 text-rose-700"
                                        : "bg-emerald-100 text-emerald-700"
                                    }`}
                                  >
                                    {lastDelta > 0
                                      ? `+${lastDelta}`
                                      : lastDelta}{" "}
                                    live
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="table-cell text-[#9d5b7f]">
                              {p.sku}
                            </td>
                            <td className="table-cell font-semibold text-[#6b274e]">
                              {p.reorder_level}
                            </td>
                            <td className="table-cell">
                              <span className={stockBadge(p).cls}>
                                {stockBadge(p).label}
                              </span>
                            </td>
                            <td className="table-cell">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  className="quantity-button"
                                  onClick={() => adjustStock(p, -1)}
                                >
                                  -
                                </button>
                                <span className="w-8 text-center font-bold">
                                  {p.stock}
                                </span>
                                <button
                                  type="button"
                                  className="quantity-button"
                                  onClick={() => adjustStock(p, 1)}
                                >
                                  +
                                </button>
                                <button
                                  type="button"
                                  className="ml-2 rounded-lg bg-[#fde7f3] px-2.5 py-1 text-[11px] font-bold text-[#be185d]"
                                  onClick={() => adjustStock(p, 10)}
                                >
                                  +10
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <GlassPagination
                  currentPage={inventoryPage}
                  totalItems={filteredInventory.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="inventory items"
                  onPageChange={setInventoryPage}
                />
              </div>
            </div>
          )}

          {active === "Reports" && (
            <div className="reports-page space-y-6">
              {/* Header, Period Filter & Export Actions */}
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Business Insights & Financial Analytics
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Analytics & Reports
                  </h1>
                  <p className="mt-0.5 text-xs text-[#9d5b7f]">
                    Generated {new Date().toLocaleDateString()} · Live Supabase sales, product, and inventory performance
                  </p>
                </div>

                <div className="no-print flex flex-wrap items-center gap-2">
                  <div className="flex rounded-xl border border-white/80 bg-white/70 p-1 backdrop-blur-md">
                    {(
                      [
                        ["all", "All Time"],
                        ["30d", "Last 30 Days"],
                        ["7d", "Last 7 Days"],
                        ["today", "Today"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReportRange(key)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          reportRange === key
                            ? "bg-[#ec4899] text-white shadow-sm"
                            : "text-[#6b274e] hover:bg-[#fde7f3]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={downloadInventoryCsvReport}
                    className="rounded-xl border border-[#f5bfd8] bg-white/85 px-3.5 py-2 text-xs font-bold text-[#be185d] backdrop-blur-sm transition hover:bg-[#fde7f3]"
                  >
                    Export Inventory CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="rounded-xl border border-[#f5bfd8] bg-white/85 px-3.5 py-2 text-xs font-bold text-[#4a1936] backdrop-blur-sm transition hover:bg-[#fde7f3]"
                  >
                    Print / PDF Report
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={downloadCsvReport}
                  >
                    Export Sales CSV
                  </button>
                </div>
              </div>

              {/* 4 Executive Summary KPI Cards */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="panel p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9d5b7f]">
                    Net Sales Revenue
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    ₱{reportAnalytics.netRevenue.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-[#be185d]">
                    ₱{reportAnalytics.paidRevenue.toLocaleString()} verified paid · ₱{reportAnalytics.pendingRevenue.toLocaleString()} awaiting
                  </p>
                </div>

                <div className="panel p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9d5b7f]">
                    Avg Order Value & Volume
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    ₱{reportAnalytics.avgOrderValue.toLocaleString("en-PH", { maximumFractionDigits: 0 })}
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-[#ec4899]">
                    {reportAnalytics.validOrders.length} active order(s) · {reportAnalytics.unitsSold} item(s) sold
                  </p>
                </div>

                <div className="panel p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9d5b7f]">
                    Order Health & Cancellations
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    {reportOrders.length
                      ? `${Math.round((reportAnalytics.validOrders.length / reportOrders.length) * 100)}%`
                      : "100%"}{" "}
                    <span className="text-sm font-semibold text-[#9d5b7f]">
                      retained
                    </span>
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-[#6b274e]">
                    {reportAnalytics.completedCount} shipped/completed ·{" "}
                    <span className="text-rose-600">
                      {reportAnalytics.cancelledOrders.length} cancelled
                    </span>
                  </p>
                </div>

                <div className="panel p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9d5b7f]">
                    Inventory Retail Valuation
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    ₱{reportAnalytics.inventoryRetailValue.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-[#9d5b7f]">
                    {reportAnalytics.totalStockUnits} total units ·{" "}
                    <span className="text-[#be185d]">
                      {reportAnalytics.lowOrOutCount} low/out of stock
                    </span>
                  </p>
                </div>
              </div>

              {/* Payment Channel Cards */}
              <div className="grid gap-4 md:grid-cols-3">
                {Object.entries(paymentBreakdown).map(([method, stats]) => {
                  const share = reportAnalytics.netRevenue
                    ? Math.round((stats.total / reportAnalytics.netRevenue) * 100)
                    : 0
                  return (
                    <div key={method} className="panel p-5">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-[#9d5b7f]">
                          {method}
                        </p>
                        <span className="rounded-full bg-[#fde7f3] px-2.5 py-0.5 text-[11px] font-bold text-[#be185d]">
                          {share}% of sales
                        </span>
                      </div>
                      <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                        ₱{stats.total.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                      </p>
                      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#fce4f1]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#f472b6] to-[#db2777]"
                          style={{ width: `${Math.max(share, stats.count ? 6 : 0)}%` }}
                        />
                      </div>
                      <p className="mt-2 text-xs font-semibold text-[#ec4899]">
                        {stats.count} order(s)
                      </p>
                    </div>
                  )
                })}
              </div>

              {/* Charts Row: Revenue Trend Bar Chart + Order Status Breakdown */}
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
                    <div>
                      <h2 className="text-sm font-bold text-[#4a1936]">
                        Sales Revenue Trend
                      </h2>
                      <p className="text-[11px] text-[#9d5b7f]">
                        Net revenue grouped by order date (excluding cancelled orders)
                      </p>
                    </div>
                    <span className="rounded-full bg-[#fff5fa] px-3 py-1 text-[11px] font-bold text-[#be185d]">
                      Shipping collected: ₱{reportAnalytics.shippingCollected.toLocaleString()}
                    </span>
                  </div>

                  {reportAnalytics.dailySeries.length === 0 ? (
                    <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-[#f5bfd8] bg-[#fff5fa]/60 text-xs text-[#9d5b7f]">
                      No sales recorded in this date range yet.
                    </div>
                  ) : (
                    <div className="flex h-52 items-end gap-3 rounded-2xl bg-[#fff5fa]/70 px-4 pt-8 pb-3">
                      {reportAnalytics.dailySeries.map((day) => {
                        const heightPct = Math.max(
                          10,
                          Math.round(
                            (day.revenue / reportAnalytics.maxDailyRevenue) * 100,
                          ),
                        )
                        return (
                          <div
                            key={day.label}
                            className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                          >
                            <span className="text-[10px] font-bold text-[#be185d]">
                              ₱{day.revenue.toLocaleString()}
                            </span>
                            <div className="flex w-full max-w-[54px] flex-1 items-end">
                              <div
                                title={`${day.label}: ₱${day.revenue.toLocaleString()} (${day.orders} orders)`}
                                className="w-full rounded-t-xl bg-gradient-to-t from-[#be185d] via-[#ec4899] to-[#f9a8d4] shadow-md shadow-pink-500/20 transition-all"
                                style={{ height: `${heightPct}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-bold text-[#4a1936]">
                              {day.label}
                            </span>
                            <span className="text-[10px] text-[#9d5b7f]">
                              {day.orders} ord
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                <div className="panel p-5">
                  <h2 className="text-sm font-bold text-[#4a1936]">
                    Order Status Distribution
                  </h2>
                  <p className="text-[11px] text-[#9d5b7f]">
                    {reportOrders.length} total order(s) in selected period
                  </p>
                  <div className="mt-4 space-y-3">
                    {orderStatuses.map((status) => {
                      const count = reportAnalytics.statusCounts[status] || 0
                      const pct = reportOrders.length
                        ? Math.round((count / reportOrders.length) * 100)
                        : 0
                      return (
                        <div key={status}>
                          <div className="flex items-center justify-between text-xs">
                            <span className={orderBadgeClass(status)}>
                              {status}
                            </span>
                            <span className="font-bold text-[#4a1936]">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#fce4f1]">
                            <div
                              className={`h-full rounded-full ${
                                status === "Cancelled"
                                  ? "bg-rose-500"
                                  : status === "Completed"
                                    ? "bg-emerald-500"
                                    : "bg-[#ec4899]"
                              }`}
                              style={{ width: `${Math.max(pct, count ? 6 : 0)}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* Top-Selling Products + Category & Courier Breakdown */}
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="panel p-5">
                  <div className="flex items-center justify-between pb-3">
                    <div>
                      <h2 className="text-sm font-bold text-[#4a1936]">
                        Top-Selling Products
                      </h2>
                      <p className="text-[11px] text-[#9d5b7f]">
                        Ranked by sales revenue & units sold
                      </p>
                    </div>
                    <span className="text-xs font-bold text-[#ec4899]">
                      {reportAnalytics.unitsSold} units total
                    </span>
                  </div>

                  {reportAnalytics.topProducts.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#9d5b7f]">
                      No product sales in this period yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#fdf0f7]">
                      {reportAnalytics.topProducts.map((item, idx) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-3 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-3">
                            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#fde7f3] text-[11px] font-bold text-[#be185d]">
                              {idx + 1}
                            </span>
                            <img
                              src={resolveProductImage(item.image)}
                              alt=""
                              className="size-10 rounded-lg object-cover"
                              onError={(e) => {
                                if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                                  e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                }
                              }}
                            />
                            <div>
                              <p className="font-bold text-[#4a1936]">
                                {item.name}
                              </p>
                              <p className="text-[11px] text-[#9d5b7f]">
                                {item.category} · {item.stock} left in stock
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="font-bold text-[#be185d]">
                              ₱{item.revenue.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                            </p>
                            <p className="text-[11px] font-semibold text-[#9d5b7f]">
                              {item.units} sold
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-6">
                  <div className="panel p-5">
                    <h2 className="text-sm font-bold text-[#4a1936]">
                      Revenue by Category & Courier
                    </h2>
                    <div className="mt-3 space-y-2.5">
                      {reportAnalytics.categoriesRanked.length === 0 ? (
                        <p className="text-xs text-[#9d5b7f]">
                          No category sales recorded yet.
                        </p>
                      ) : (
                        reportAnalytics.categoriesRanked.map((cat) => {
                          const maxCat =
                            reportAnalytics.categoriesRanked[0]?.revenue || 1
                          const pct = Math.max(
                            8,
                            Math.round((cat.revenue / maxCat) * 100),
                          )
                          return (
                            <div key={cat.name} className="text-xs">
                              <div className="flex justify-between font-semibold">
                                <span className="text-[#4a1936]">
                                  {cat.name} ({cat.units} sold)
                                </span>
                                <span className="text-[#be185d]">
                                  ₱{cat.revenue.toLocaleString()}
                                </span>
                              </div>
                              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#fce4f1]">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-[#f472b6] to-[#be185d]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>

                    {reportAnalytics.couriers.length > 0 && (
                      <div className="mt-4 border-t border-[#fce4f1] pt-3">
                        <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#9d5b7f]">
                          Shipping Couriers Used
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {reportAnalytics.couriers.map((c) => (
                            <span
                              key={c.name}
                              className="rounded-xl border border-[#f5bfd8] bg-[#fff5fa] px-3 py-1.5 text-xs font-semibold text-[#6b274e]"
                            >
                              {c.name}: <strong>{c.count}</strong> (₱{c.total.toLocaleString()})
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {reportAnalytics.cancelReasons.length > 0 && (
                    <div className="panel border-rose-200/80 p-5">
                      <h2 className="text-sm font-bold text-rose-700">
                        Customer Cancellation Reasons Report
                      </h2>
                      <div className="mt-2.5 space-y-2">
                        {reportAnalytics.cancelReasons.map((item) => (
                          <div
                            key={item.reason}
                            className="flex items-center justify-between gap-3 rounded-xl bg-rose-50/80 px-3 py-2 text-xs"
                          >
                            <span className="font-semibold text-rose-900">
                              {item.reason}
                            </span>
                            <span className="shrink-0 rounded-full bg-rose-200/80 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                              {item.count} order(s)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Detailed Sales Financial Report Ledger */}
              <div className="panel overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#fce4f1] px-5 py-4">
                  <div>
                    <h2 className="text-sm font-bold text-[#4a1936]">
                      Detailed Sales & Order Report Ledger
                    </h2>
                    <p className="text-[11px] text-[#9d5b7f]">
                      Complete order audit log for the selected reporting period
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#be185d]">
                    {reportOrders.length} record(s)
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="table-cell">Order & Tracking</th>
                        <th className="table-cell">Date</th>
                        <th className="table-cell">Customer</th>
                        <th className="table-cell">Items</th>
                        <th className="table-cell">Payment</th>
                        <th className="table-cell">Status</th>
                        <th className="table-cell text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {reportOrders.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="py-8 text-center text-[#9d5b7f]"
                          >
                            No orders found for this period.
                          </td>
                        </tr>
                      ) : (
                        slicePage(reportOrders, reportLedgerPage).map((o) => (
                          <tr key={o.id} className="hover:bg-[#fff8fc]">
                            <td className="table-cell">
                              <div className="font-bold text-[#4a1936]">
                                {o.order_number}
                              </div>
                              {o.tracking_number && (
                                <div className="text-[10px] font-semibold text-[#be185d]">
                                  {o.shipping_method} · {o.tracking_number}
                                </div>
                              )}
                            </td>
                            <td className="table-cell text-[#9d5b7f]">
                              {new Date(o.placed_at).toLocaleDateString()}
                            </td>
                            <td className="table-cell font-semibold text-[#4a1936]">
                              {o.customer_name}
                            </td>
                            <td className="table-cell">
                              {o.items.reduce((s, i) => s + i.quantity, 0)} pcs
                            </td>
                            <td className="table-cell">
                              <div>{o.payment_method}</div>
                              <div className="text-[10px] text-[#9d5b7f]">
                                {o.payment_status}
                              </div>
                            </td>
                            <td className="table-cell">
                              <span className={orderBadgeClass(o.order_status)}>
                                {o.order_status}
                              </span>
                            </td>
                            <td className="table-cell text-right font-bold text-[#4a1936]">
                              ₱{o.total.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {reportOrders.length > 0 && (
                      <tfoot className="border-t-2 border-[#f5bfd8] bg-[#fff5fa] font-bold text-[#4a1936]">
                        <tr>
                          <td colSpan={6} className="table-cell text-right">
                            Net Active Revenue (excl. Cancelled):
                          </td>
                          <td className="table-cell text-right text-sm text-[#be185d]">
                            ₱{reportAnalytics.netRevenue.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
                <GlassPagination
                  currentPage={reportLedgerPage}
                  totalItems={reportOrders.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="ledger entries"
                  onPageChange={setReportLedgerPage}
                />
              </div>
            </div>
          )}

          {active === "Staff" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Admin & Studio Staff (`staff` table)
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">Staff</h1>
                </div>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => setInviteOpen(true)}
                >
                  + Add Staff Member
                </button>
              </div>
              <div className="panel overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                    <tr>
                      <th className="table-cell">Name</th>
                      <th className="table-cell">Email</th>
                      <th className="table-cell">Role</th>
                      <th className="table-cell">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#fdf0f7]">
                    {slicePage(users, usersPage).map((u) => (
                      <tr key={u.id}>
                        <td className="table-cell font-bold text-[#4a1936]">
                          {u.name}
                        </td>
                        <td className="table-cell">{u.email}</td>
                        <td className="table-cell uppercase font-bold text-[#ec4899]">
                          {u.role}
                        </td>
                        <td className="table-cell">{u.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <GlassPagination
                  currentPage={usersPage}
                  totalItems={users.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="team accounts"
                  onPageChange={setUsersPage}
                />
              </div>
            </div>
          )}

          {active === "Settings" && (
            <div className="mx-auto max-w-4xl space-y-6">
              {/* Portal Control Hero */}
              <div className="relative overflow-hidden rounded-3xl border border-white/40 bg-gradient-to-br from-[#be185d] via-[#db2777] to-[#f472b6] p-6 text-white shadow-[0_18px_44px_rgba(190,24,93,0.28)] sm:p-8">
                <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/15 blur-2xl" />
                <div className="pointer-events-none absolute -bottom-20 left-1/3 size-48 rounded-full bg-white/10 blur-2xl" />
                <p className="relative text-[11px] font-bold uppercase tracking-[0.22em] text-white/85">
                  Portal Control
                </p>
                <h1 className="relative mt-1 text-3xl font-bold">Settings</h1>
                <p className="relative mt-1 text-sm text-white/85">
                  Manage your identity, platform defaults, and alerts.
                </p>
                <div className="relative mt-6 flex flex-wrap gap-2">
                  {(
                    ["Profile", "System Settings", "Notifications"] as const
                  ).map((tab, idx) => {
                    const isActive = settingsTab === tab
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setSettingsTab(tab)}
                        className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                          isActive
                            ? "bg-white text-[#be185d] shadow-md"
                            : "text-white/90 hover:bg-white/15"
                        }`}
                      >
                        <span className={isActive ? "text-[#f472b6]" : "text-white/70"}>
                          0{idx + 1}
                        </span>{" "}
                        {tab}
                      </button>
                    )
                  })}
                </div>
              </div>

              {settingsError && (
                <p className="mx-auto max-w-2xl rounded-xl border border-rose-200 bg-rose-50/90 px-4 py-2.5 text-xs font-semibold text-rose-600">
                  {settingsError}
                </p>
              )}

              {settingsTab === "Profile" && (
                <div className="panel mx-auto max-w-2xl space-y-5 p-6 sm:p-7">
                  <h2 className="text-base font-bold text-[#4a1936]">
                    Personal Information
                  </h2>

                  <div className="flex items-center gap-5">
                    <img
                      src={avatarPreview}
                      alt="Profile"
                      className="size-20 rounded-full border-4 border-white object-cover shadow-md shadow-pink-500/20"
                      onError={(e) => {
                        e.currentTarget.src = "/assets/angel-lou-castro.png"
                      }}
                    />
                    <div>
                      <label className="primary-button cursor-pointer">
                        Upload New Photo
                        <input
                          type="file"
                          accept="image/png,image/jpeg"
                          onChange={handleAvatarChange}
                          className="hidden"
                        />
                      </label>
                      <p className="mt-1.5 text-[11px] text-[#9d5b7f]">
                        {avatarFileName
                          ? `Selected: ${avatarFileName}`
                          : "JPG or PNG. Max size 2MB."}
                      </p>
                    </div>
                  </div>

                  <label className="form-label">
                    Full Name
                    <input
                      className="form-input h-11"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      required
                    />
                  </label>
                  <label className="form-label">
                    Email Address
                    <input
                      type="email"
                      className="form-input h-11"
                      value={profileEmail}
                      onChange={(e) => setProfileEmail(e.target.value)}
                      required
                    />
                  </label>
                  <label className="form-label">
                    Phone Number
                    <input
                      className="form-input h-11"
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      placeholder="+63 917 123 4567"
                    />
                  </label>

                  <div className="space-y-4 border-t border-[#fce4f1] pt-5">
                    <h2 className="text-base font-bold text-[#4a1936]">
                      Change Password
                    </h2>
                    <div>
                      <label className="form-label">
                        Current Password
                        <input
                          type={showCurrentPassword ? "text" : "password"}
                          className="form-input h-11"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="Enter current password"
                          autoComplete="current-password"
                        />
                      </label>
                      <label className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-[#9d5b7f]">
                        <input
                          type="checkbox"
                          checked={showCurrentPassword}
                          onChange={(e) =>
                            setShowCurrentPassword(e.target.checked)
                          }
                          className="accent-[#ec4899]"
                        />
                        Show current password
                      </label>
                    </div>
                    <label className="form-label">
                      Make New Password
                      <input
                        type="password"
                        className="form-input h-11"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Enter new password"
                        autoComplete="new-password"
                      />
                    </label>
                    <label className="form-label">
                      Confirm New Password
                      <input
                        type="password"
                        className="form-input h-11"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm new password"
                        autoComplete="new-password"
                      />
                    </label>
                  </div>
                </div>
              )}

              {settingsTab === "System Settings" && (
                <div className="panel mx-auto max-w-2xl space-y-5 p-6 sm:p-7">
                  <h2 className="text-base font-bold text-[#4a1936]">
                    Platform Defaults
                  </h2>
                  <label className="form-label">
                    Store Name
                    <input
                      className="form-input h-11"
                      value={systemSettings.storeName}
                      onChange={(e) =>
                        setSystemSettings((s: typeof systemSettings) => ({
                          ...s,
                          storeName: e.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="form-label">
                    Support Email
                    <input
                      type="email"
                      className="form-input h-11"
                      value={systemSettings.supportEmail}
                      onChange={(e) =>
                        setSystemSettings((s: typeof systemSettings) => ({
                          ...s,
                          supportEmail: e.target.value,
                        }))
                      }
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="form-label">
                      Currency
                      <select
                        className="form-input h-11"
                        value={systemSettings.currency}
                        onChange={(e) =>
                          setSystemSettings((s: typeof systemSettings) => ({
                            ...s,
                            currency: e.target.value,
                          }))
                        }
                      >
                        <option>PHP (₱)</option>
                        <option>USD ($)</option>
                      </select>
                    </label>
                    <label className="form-label">
                      Default Courier
                      <select
                        className="form-input h-11"
                        value={systemSettings.defaultShipping}
                        onChange={(e) =>
                          setSystemSettings((s: typeof systemSettings) => ({
                            ...s,
                            defaultShipping: e.target.value,
                          }))
                        }
                      >
                        <option>SPX Express</option>
                        <option>J&amp;T Express</option>
                        <option>LBC Express</option>
                        <option>Store pickup</option>
                      </select>
                    </label>
                    <label className="form-label">
                      Free Shipping Threshold (₱)
                      <input
                        type="number"
                        min="0"
                        className="form-input h-11"
                        value={systemSettings.freeShippingThreshold}
                        onChange={(e) =>
                          setSystemSettings((s: typeof systemSettings) => ({
                            ...s,
                            freeShippingThreshold: Number(e.target.value),
                          }))
                        }
                      />
                    </label>
                    <label className="form-label">
                      Low Stock Alert Level
                      <input
                        type="number"
                        min="1"
                        className="form-input h-11"
                        value={systemSettings.lowStockThreshold}
                        onChange={(e) =>
                          setSystemSettings((s: typeof systemSettings) => ({
                            ...s,
                            lowStockThreshold: Number(e.target.value),
                          }))
                        }
                      />
                    </label>
                  </div>
                </div>
              )}

              {settingsTab === "Notifications" && (
                <div className="panel mx-auto max-w-2xl p-6 sm:p-7">
                  <h2 className="text-base font-bold text-[#4a1936]">
                    Alert Preferences
                  </h2>
                  <div className="mt-4 divide-y divide-[#fce4f1]">
                    {(
                      [
                        ["newOrders", "New customer orders", "Alert when a customer places an order."],
                        ["paymentVerification", "Payment verification", "Bank / GCash receipts waiting for review."],
                        ["orderCancellations", "Order cancellations", "When a customer cancels with a reason."],
                        ["lowStock", "Low stock alerts", "Products at or below reorder level."],
                        ["newCustomers", "New customer sign-ups", "When a new customer creates an account."],
                        ["weeklyReport", "Weekly sales report", "Summary of sales every Monday."],
                      ] as const
                    ).map(([key, title, desc]) => {
                      const on = Boolean(
                        notificationSettings[key as keyof typeof notificationSettings],
                      )
                      return (
                        <div
                          key={key}
                          className="flex items-center justify-between gap-4 py-3.5"
                        >
                          <div>
                            <p className="text-sm font-semibold text-[#4a1936]">
                              {title}
                            </p>
                            <p className="text-[11px] text-[#9d5b7f]">{desc}</p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={on}
                            aria-label={title}
                            onClick={() =>
                              setNotificationSettings(
                                (s: typeof notificationSettings) => ({
                                  ...s,
                                  [key]: !on,
                                }),
                              )
                            }
                            className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                              on ? "bg-[#ec4899]" : "bg-[#f5bfd8]/70"
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${
                                on ? "left-[22px]" : "left-0.5"
                              }`}
                            />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={handleSaveSettings}
                  className="primary-button h-12 px-7 text-sm disabled:opacity-60"
                >
                  {savingSettings ? "Saving..." : "Save Settings Configuration"}
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Admin Order Receipt Inspection & Processing Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/85 bg-white/88 p-6 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl">
            <div className="flex items-start justify-between border-b border-[#fce4f1] pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                  Official Order Receipt · Admin Review
                </p>
                <h2 className="text-xl font-bold text-[#4a1936]">
                  {selectedOrder.order_number}
                </h2>
                <p className="text-xs text-[#9d5b7f]">
                  Placed {new Date(selectedOrder.placed_at).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="rounded-lg bg-[#fff5fa] px-3 py-1.5 text-xs font-bold text-[#6b274e]"
              >
                Close
              </button>
            </div>

            {selectedOrder.cancel_reason && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/90 p-3.5 text-xs text-rose-700">
                <p className="font-bold uppercase tracking-wider text-rose-600">
                  Cancelled by Customer — Reason
                </p>
                <p className="mt-1 font-semibold text-rose-900">
                  {selectedOrder.cancel_reason}
                </p>
              </div>
            )}

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl bg-[#fff5fa] p-4 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-[#4a1936]">
                    Customer Credentials & Shipping
                  </p>
                  <span className="rounded bg-[#fde7f3] px-2 py-0.5 text-[10px] font-bold text-[#be185d]">
                    #USR-{String(selectedOrder.user_id).padStart(4, "0")}
                  </span>
                </div>
                <p className="font-semibold text-[#4a1936]">
                  {selectedOrder.customer_name}
                </p>
                <p className="text-[#9d5b7f]">{selectedOrder.customer_email}</p>
                <p className="text-[#9d5b7f]">{selectedOrder.customer_phone}</p>
                {selectedOrder.customer_id_info && (
                  <p className="text-[11px] font-semibold text-[#be185d]">
                    ID Credential: {selectedOrder.customer_id_info}
                  </p>
                )}
                <div className="mt-2 border-t border-[#fbd9ec] pt-2">
                  <p className="font-semibold text-[#be185d]">
                    Shipping ({selectedOrder.shipping_method})
                  </p>
                  {selectedOrder.tracking_number && (
                    <p className="text-[11px] font-bold text-[#ec4899]">
                      Auto Tracking #: {selectedOrder.tracking_number}
                    </p>
                  )}
                  <p>{selectedOrder.shipping_address}</p>
                  {selectedOrder.delivery_notes && (
                    <p className="text-[#9d5b7f]">
                      Landmark / Notes: {selectedOrder.delivery_notes}
                    </p>
                  )}
                  {selectedOrder.account_address &&
                    selectedOrder.account_address !==
                      selectedOrder.shipping_address && (
                      <p className="mt-1 text-[11px] text-[#9d5b7f]">
                        Account Address: {selectedOrder.account_address}
                      </p>
                    )}
                </div>
              </div>

              <div className="rounded-xl bg-[#fff5fa] p-4 text-xs">
                <p className="font-bold text-[#4a1936]">Payment Details</p>
                <p className="mt-1 font-semibold">
                  {selectedOrder.payment_method}
                  {selectedOrder.bank_name
                    ? ` (${selectedOrder.bank_name})`
                    : ""}
                </p>
                {selectedOrder.payment_reference && (
                  <p className="mt-1">
                    Ref #: <strong>{selectedOrder.payment_reference}</strong>
                  </p>
                )}
                <p className="mt-1">
                  Payment Status:{" "}
                  <strong className="text-[#be185d]">
                    {selectedOrder.payment_status}
                  </strong>
                </p>
                {selectedOrder.payment_proof && (
                  <div className="mt-2">
                    <p className="mb-1 font-semibold">Uploaded Proof:</p>
                    <img
                      src={selectedOrder.payment_proof}
                      alt="Payment proof"
                      className="max-h-32 rounded-lg border border-[#f8cce0] object-contain"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-[#fce4f1] p-4 text-xs">
              <p className="mb-2 font-bold text-[#4a1936]">Ordered Items</p>
              <div className="space-y-2">
                {selectedOrder.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between"
                  >
                    <span>
                      {item.product_name} × {item.quantity}
                    </span>
                    <strong>₱{item.line_total.toFixed(2)}</strong>
                  </div>
                ))}
              </div>
              <div className="mt-3 space-y-1 border-t border-[#fce4f1] pt-3">
                <div className="flex justify-between text-[#9d5b7f]">
                  <span>Subtotal</span>
                  <span>₱{selectedOrder.subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-[#9d5b7f]">
                  <span>Shipping</span>
                  <span>
                    {selectedOrder.shipping_fee
                      ? `₱${selectedOrder.shipping_fee.toFixed(2)}`
                      : "Free"}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-bold text-[#4a1936]">
                  <span>Total</span>
                  <span>₱{selectedOrder.total.toFixed(2)}</span>
                </div>
              </div>
            </div>

            {/* Admin Processing Controls vs Read-Only Transaction Lock */}
            {receiptReadOnly || selectedOrder.order_status === "Cancelled" ? (
              <div className="mt-5 space-y-3 rounded-xl border border-[#f5bfd8] bg-[#fff5fa] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#be185d]">
                    🔒 Read-Only Transaction Record
                  </span>
                  <span className={orderBadgeClass(selectedOrder.order_status)}>
                    {selectedOrder.order_status}
                  </span>
                </div>
                <p className="text-[#9d5b7f]">
                  {selectedOrder.order_status === "Cancelled"
                    ? "Cancelled transactions are permanently locked and cannot be edited by Admin."
                    : "Transactions opened from Transaction History are read-only audit records."}
                </p>
                <div className="grid gap-2 border-t border-[#fce4f1] pt-3 sm:grid-cols-3">
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-[#9d5b7f]">
                      Order Status
                    </span>
                    <strong className="text-[#4a1936]">
                      {selectedOrder.order_status}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-[#9d5b7f]">
                      Payment Status
                    </span>
                    <strong className="text-[#4a1936]">
                      {selectedOrder.payment_status}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-[#9d5b7f]">
                      Tracking Number
                    </span>
                    <strong className="text-[#4a1936]">
                      {selectedOrder.tracking_number || "—"}
                    </strong>
                  </div>
                </div>
                {selectedOrder.admin_notes && (
                  <p className="border-t border-[#fce4f1] pt-2 text-[#6b274e]">
                    <strong>Admin Notes:</strong> {selectedOrder.admin_notes}
                  </p>
                )}
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(null)}
                    className="rounded-xl border border-[#f5bfd8] bg-white px-4 py-2 text-xs font-bold text-[#be185d] hover:bg-[#fde7f3]"
                  >
                    Close Receipt
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-4 rounded-xl border border-[#f5bfd8] bg-[#fff8fc] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#be185d]">
                    Process Order & Payment
                  </p>
                  {selectedOrder.payment_status !== "Paid" && (
                    <button
                      type="button"
                      disabled={savingOrder}
                      onClick={() =>
                        handleSaveOrder(
                          "Paid",
                          selectedOrder.order_status === "Pending"
                            ? "Processing"
                            : selectedOrder.order_status,
                        )
                      }
                      className="rounded-lg bg-[#41aa84] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#348d6c]"
                    >
                      Verify Payment & Mark Processing
                    </button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="form-label">
                    Order Status
                    <select
                      className="form-input"
                      value={editOrderStatus}
                      onChange={(e) =>
                        setEditOrderStatus(e.target.value as OrderStatus)
                      }
                    >
                      {orderStatuses.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                  <label className="form-label">
                    Payment Status
                    <select
                      className="form-input"
                      value={editPaymentStatus}
                      onChange={(e) =>
                        setEditPaymentStatus(e.target.value as PaymentStatus)
                      }
                    >
                      {paymentStatuses.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="form-label">
                    Courier Tracking Number
                    <input
                      className="form-input"
                      value={editTracking}
                      onChange={(e) => setEditTracking(e.target.value)}
                      placeholder="e.g. JT-88291044PH"
                    />
                  </label>
                  <label className="form-label">
                    Admin Notes
                    <input
                      className="form-input"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="Verified BDO transfer..."
                    />
                  </label>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingOrder}
                    onClick={() => handleSaveOrder()}
                    className="primary-button"
                  >
                    {savingOrder ? "Saving..." : "Save & Sync to Customer"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {productModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/85 bg-white/88 p-6 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl">
            <h2 className="text-lg font-bold text-[#4a1936]">
              {editingProduct ? "Edit Product" : "Add Product to Store"}
            </h2>
            <p className="mt-0.5 text-xs text-[#9d5b7f]">
              Product picture is uploaded to your Supabase Storage bucket and saved to the database.
            </p>
            <form onSubmit={handleSaveProduct} className="mt-4 space-y-3">
              <div className="rounded-xl border border-dashed border-[#f48fb8] bg-[#fff5fa] p-3.5">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#f8cce0] bg-white">
                    {productImagePreview ? (
                      <img
                        src={productImagePreview}
                        alt="Product preview"
                        className="h-full w-full object-cover"
                        onError={(e) => {
                          if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                            e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                          }
                        }}
                      />
                    ) : (
                      <span className="px-2 text-center text-[10px] font-bold text-[#9d5b7f]">
                        No Photo Yet
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs font-bold text-[#6b274e]">
                      Product Picture {editingProduct ? "" : "*"}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-[#9d5b7f]">
                      {productImageFileName
                        ? `Selected: ${productImageFileName}`
                        : "Upload JPG, PNG, or WebP (stored in Supabase bucket)"}
                    </span>
                    <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#ec4899] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#be185d]">
                      <span>{productImagePreview ? "Change Picture" : "Choose Picture"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleProductImageChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
                {bucketImages.length > 0 && (
                  <div className="mt-3 border-t border-[#f8cce0] pt-2.5">
                    <span className="mb-1.5 block text-[11px] font-bold text-[#6b274e]">
                      Or Retrieve Picture from Supabase Bucket ({bucketImages.length} stored):
                    </span>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {bucketImages.map((img) => {
                        const selected =
                          !productImageDataUrl && productImageUrl === img.url
                        return (
                          <button
                            key={img.path}
                            type="button"
                            title={img.name}
                            onClick={() => {
                              setProductImageDataUrl("")
                              setProductImageFileName(img.name)
                              setProductImageUrl(img.url)
                              setProductImagePreview(img.url)
                            }}
                            className={`h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 transition ${
                              selected
                                ? "border-[#ec4899] ring-2 ring-[#ec4899]/30"
                                : "border-white/80 opacity-85 hover:opacity-100"
                            }`}
                          >
                            <img
                              src={img.url}
                              alt={img.name}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="form-label">
                  Product Name
                  <input
                    name="name"
                    className="form-input"
                    defaultValue={editingProduct?.name || ""}
                    required
                  />
                </label>
                <label className="form-label">
                  SKU
                  <input
                    name="sku"
                    className="form-input"
                    defaultValue={editingProduct?.sku || ""}
                    placeholder="ML-CH-014"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="form-label">
                  Category
                  <select
                    name="category"
                    className="form-input"
                    defaultValue={editingProduct?.category || "Charms"}
                  >
                    {[
                      "Necklaces",
                      "Charms",
                      "Bracelets",
                      "Bead Mixes",
                      "DIY Kits",
                    ].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="form-label">
                  Price (₱)
                  <input
                    name="price"
                    type="number"
                    min="1"
                    step="0.01"
                    className="form-input"
                    defaultValue={editingProduct?.price || 150}
                    required
                  />
                </label>
                <label className="form-label">
                  Stock
                  <input
                    name="stock"
                    type="number"
                    min="0"
                    className="form-input"
                    defaultValue={editingProduct?.stock ?? 20}
                    required
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="form-label">
                  Reorder Alert Level
                  <input
                    name="reorder_level"
                    type="number"
                    min="1"
                    className="form-input"
                    defaultValue={editingProduct?.reorder_level ?? 10}
                  />
                </label>
                <label className="form-label">
                  Badge (optional)
                  <input
                    name="badge"
                    className="form-input"
                    defaultValue={editingProduct?.badge || ""}
                    placeholder="New / Bestseller / Limited"
                  />
                </label>
              </div>
              <label className="form-label">
                Description
                <input
                  name="description"
                  className="form-input"
                  defaultValue={editingProduct?.description || ""}
                  placeholder="Handmade glass bead bracelet with gold clasp..."
                />
              </label>
              <label className="form-label">
                Supabase Bucket Image URL
                <input
                  name="image"
                  className="form-input"
                  value={productImageUrl}
                  onChange={(e) => {
                    setProductImageUrl(e.target.value)
                    if (!productImageDataUrl) {
                      setProductImagePreview(e.target.value)
                    }
                  }}
                  placeholder="https://crjvqnoqnukmmvsjftdv.supabase.co/storage/v1/object/public/product-images/..."
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingProduct}
                  onClick={() => {
                    setProductModalOpen(false)
                    setEditingProduct(null)
                  }}
                  className="rounded-xl border border-[#f5bfd8] px-4 py-2 text-xs font-bold text-[#6b274e]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="primary-button disabled:opacity-60"
                >
                  {savingProduct ? "Uploading & Saving..." : "Save Product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invite User Modal */}
      {inviteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/85 bg-white/88 p-6 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl">
            <h2 className="text-lg font-bold text-[#4a1936]">
              Add Team Member
            </h2>
            <form
              className="mt-4 space-y-3"
              onSubmit={async (e) => {
                e.preventDefault()
                const form = new FormData(e.currentTarget)
                await api.createAdminUser({
                  name: String(form.get("name")),
                  email: String(form.get("email")),
                  password: String(form.get("password") || "minilikha"),
                  role: String(form.get("role") || "staff"),
                })
                setInviteOpen(false)
                await loadAll()
                flash("Team member added")
              }}
            >
              <label className="form-label">
                Full Name
                <input name="name" className="form-input" required />
              </label>
              <label className="form-label">
                Email
                <input
                  name="email"
                  type="email"
                  className="form-input"
                  required
                />
              </label>
              <label className="form-label">
                Password
                <input
                  name="password"
                  type="password"
                  className="form-input"
                  defaultValue="minilikha"
                  required
                />
              </label>
              <label className="form-label">
                Role
                <select name="role" className="form-input" defaultValue="staff">
                  <option value="staff">Staff</option>
                </select>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="rounded-xl border border-[#f5bfd8] px-4 py-2 text-xs font-bold text-[#6b274e]"
                >
                  Cancel
                </button>
                <button type="submit" className="primary-button">
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Logout Confirmation Modal */}
      {logoutOpen && (
        <div
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/65 p-4"
          role="dialog"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-2xl">
            <img
              alt="Minilikha"
              className="mx-auto h-14 w-40 object-contain"
              src="/assets/32708.png"
            />
            <h2 className="mt-5 text-lg font-bold text-[#4a1936]">
              Are you sure you want to log out?
            </h2>
            <p className="mx-auto mt-3 max-w-sm text-xs leading-5 text-[#9d5b7f]">
              Logging out will end your current MiniLikha Admin session.
            </p>
            <button
              className="primary-button mt-6 w-full"
              onClick={() => {
                setLogoutOpen(false)
                onSignOut()
              }}
            >
              Yes, Log Out
            </button>
            <button
              className="mt-3 w-full rounded-xl border border-[#f5bfd8] py-3 text-xs font-bold text-[#6b274e]"
              onClick={() => setLogoutOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {/* Customer Credentials & Shipping Profile Modal */}
      {selectedCustomer && (
        <div
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 backdrop-blur-sm p-4"
          role="dialog"
        >
          <div className="w-full max-w-lg rounded-2xl border border-white/85 bg-white/88 p-6 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl">
            <div className="flex items-start justify-between border-b border-[#fce4f1] pb-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                  Customer Credentials · #USR-
                  {String(selectedCustomer.id).padStart(4, "0")}
                </p>
                <h2 className="text-lg font-bold text-[#4a1936]">
                  {selectedCustomer.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="rounded-lg bg-[#fff5fa] px-3 py-1.5 text-xs font-bold text-[#6b274e]"
              >
                Close
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-[#fff5fa] p-3">
                  <p className="font-bold text-[#4a1936]">Contact Info</p>
                  <p className="mt-1">Email: {selectedCustomer.email}</p>
                  <p>Phone: {selectedCustomer.phone || "—"}</p>
                  <p>Status: {selectedCustomer.status}</p>
                </div>
                <div className="rounded-xl bg-[#fff5fa] p-3">
                  <p className="font-bold text-[#4a1936]">Identity Credential</p>
                  <p className="mt-1">
                    ID Type: {selectedCustomer.id_type || "Not provided"}
                  </p>
                  <p>ID No: {selectedCustomer.id_number || "—"}</p>
                  <p>
                    Joined:{" "}
                    {new Date(selectedCustomer.created_at).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-[#fff5fa] p-3">
                <p className="font-bold text-[#4a1936]">
                  Registered Shipping Address
                </p>
                <p className="mt-1">
                  Street: {selectedCustomer.street || "—"}
                </p>
                <p>Barangay: {selectedCustomer.barangay || "—"}</p>
                <p>
                  City / Province:{" "}
                  {[
                    selectedCustomer.city,
                    selectedCustomer.province,
                    selectedCustomer.postal_code,
                  ]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </p>
                <p>Landmark / Notes: {selectedCustomer.landmark || "—"}</p>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-[#fce4f1] px-4 py-3">
                <span>
                  Total Orders: <strong>{selectedCustomer.order_count}</strong>
                </span>
                <span>
                  Total Spent:{" "}
                  <strong className="text-[#be185d]">
                    ₱{selectedCustomer.total_spent.toFixed(2)}
                  </strong>
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
