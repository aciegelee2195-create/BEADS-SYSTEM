import { subscribeLiveStream } from "../live-stream.js"
import { matchesDateRange } from "../report-dates.js"
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react"
import {
  type BucketImage,
  DEFAULT_PRODUCT_IMAGE,
  api,
  getLiveStreamUrl,
  resolveProductImage,
} from "../api"
import { GlassPagination } from "./GlassPagination"
import {
  CANONICAL_ORG,
  CUSTOM_MATERIAL_OPTIONS,
  deliveryStages,
  type DeliveryProgress,
  type CustomerSummary,
  type DashboardData,
  type LiveStockEvent,
  type Order,
  type OrderStatus,
  type PaymentStatus,
  type Product,
  type RawMaterial,
  type Supplier,
  type User,
} from "../types"

const allNavItems = [
  { name: "Dashboard", icon: "7cc3d.svg", adminOnly: false },
  { name: "Products", icon: "3e72a.svg", adminOnly: false },
  { name: "Raw Materials", icon: "06c17.svg", adminOnly: false },
  { name: "Suppliers", icon: "5b1d6.svg", adminOnly: false },
  { name: "Customers", icon: "5b1d6.svg", adminOnly: false },
  { name: "Sales Management", icon: "43093.svg", adminOnly: false },
  { name: "Transaction History", icon: "716d5.svg", adminOnly: false },
  { name: "Inventory", icon: "06c17.svg", adminOnly: false },
  { name: "Reports", icon: "b5d1e.svg", adminOnly: false },
  { name: "Staff", icon: "80030.svg", adminOnly: true },
  { name: "Settings", icon: "bfdd1.svg", adminOnly: false },
] as const

type NavName = (typeof allNavItems)[number]["name"]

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

const rawMaterialCategories = [
  "Plastic & Acrylic",
  "Glass",
  "Wood",
  "Natural & Organic",
  "Metal",
  "Recycled",
  "Cords & Wire",
  "Paints & Sealers",
  "Studio Tools",
  "Packaging",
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

function stockBadge(stock: number, reorderLevel: number) {
  const minThreshold = Math.max(10, reorderLevel || 10)
  if (stock <= 0) {
    return {
      label: `Critical (0 / Min ${minThreshold})`,
      shortLabel: "Out of Stock",
      cls: "product-status product-status-out-of-stock",
    }
  }
  if (stock <= minThreshold) {
    return {
      label: `Low (${stock} / Min ${minThreshold})`,
      shortLabel: "Low Stock",
      cls: "product-status product-status-low-stock",
    }
  }
  return {
    label: `Healthy (${stock} / Min ${minThreshold})`,
    shortLabel: "In Stock",
    cls: "product-status product-status-in-stock",
  }
}

function triggerCsvDownload(filename: string, headers: string[], rows: (string | number)[][]) {
  const csv = [headers, ...rows]
    .map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n")
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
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
  const isOwnerAdmin = user.role === "admin"
  const navItems = useMemo(
    () => allNavItems.filter((item) => !item.adminOnly || isOwnerAdmin),
    [isOwnerAdmin],
  )

  const [active, setActive] = useState<NavName>("Dashboard")
  const [selectedBranch, setSelectedBranch] = useState<string>("All")
  const [mobileOpen, setMobileOpen] = useState(false)
  const [logoutOpen, setLogoutOpen] = useState(false)

  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [orders, setOrders] = useState<Order[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [materials, setMaterials] = useState<RawMaterial[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [customers, setCustomers] = useState<CustomerSummary[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [notice, setNotice] = useState("")
  const [liveConnected, setLiveConnected] = useState(false)
  const [, setLiveStockEvents] = useState<LiveStockEvent[]>([])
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
  const [savingDelivery, setSavingDelivery] = useState<number | null>(null)
  const [savedDeliveryId, setSavedDeliveryId] = useState<number | null>(null)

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

  // Raw Material modal & filters
  const [materialModalOpen, setMaterialModalOpen] = useState(false)
  const [materialImageData, setMaterialImageData] = useState("")
  const [materialImageName, setMaterialImageName] = useState("")
  const [materialImageError, setMaterialImageError] = useState("")
  const [editingMaterial, setEditingMaterial] = useState<RawMaterial | null>(
    null,
  )
  const [savingMaterial, setSavingMaterial] = useState(false)
  const [materialQuery, setMaterialQuery] = useState("")
  const [materialCategoryFilter, setMaterialCategoryFilter] = useState("All")

  // Supplier modal & filters
  const [supplierModalOpen, setSupplierModalOpen] = useState(false)
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null)
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(
    null,
  )
  const [savingSupplier, setSavingSupplier] = useState(false)
  const [supplierQuery, setSupplierQuery] = useState("")

  // Inventory sub-tab (Finished Products vs Raw Materials)
  const [inventoryView, setInventoryView] = useState<"finished" | "raw">(
    "finished",
  )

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

  // Reports analytics period filter (supports 2023-2026 years!) & table pagination states
  const [reportRange, setReportRange] = useState("all")
  const [reportMonth, setReportMonth] = useState("all")
  const [reportStart, setReportStart] = useState("")
  const [reportEnd, setReportEnd] = useState("")
  const [salesPage, setSalesPage] = useState(1)
  const [productsPage, setProductsPage] = useState(1)
  const [materialsPage, setMaterialsPage] = useState(1)
  const [suppliersPage, setSuppliersPage] = useState(1)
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
  const [editingStaff, setEditingStaff] = useState<User | null>(null)
  const [deletingStaff, setDeletingStaff] = useState<User | null>(null)
  const [staffError, setStaffError] = useState("")
  const [savingStaff, setSavingStaff] = useState(false)
  const [showStaffPassword, setShowStaffPassword] = useState(false)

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
      vatRatePercent: 12,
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
    window.setTimeout(() => setNotice(""), 3200)
  }

  const loadingAllRef = useRef(false)
  const apiDownBackoffUntilRef = useRef(0)
  const selectedBranchRef = useRef(selectedBranch)
  selectedBranchRef.current = selectedBranch

  const loadAll = async (silent = false, branchOverride?: string) => {
    if (loadingAllRef.current) return
    if (silent && Date.now() < apiDownBackoffUntilRef.current) return
    loadingAllRef.current = true
    const orgParam = branchOverride ?? selectedBranchRef.current
    try {
      const [dashRes, ordRes, prodRes, matRes, supRes, custRes, usrRes] =
        await Promise.all([
          api.getAdminDashboard(orgParam),
          api.getAllOrders(),
          api.getProducts(),
          api.getMaterials(),
          api.getSuppliers(),
          api.getAdminCustomers(),
          api.getAdminUsers(),
        ])
      apiDownBackoffUntilRef.current = 0
      setDashboard(dashRes)
      setOrders((previous) => ordRes.orders.map((incoming) => {
        const current = previous.find((order) => order.id === incoming.id)
        return current && Date.parse(current.updated_at) > Date.parse(incoming.updated_at)
          ? current
          : incoming
      }))
      setProducts(prodRes.products)
      setMaterials(matRes.materials)
      setSuppliers(supRes.suppliers)
      setCustomers(custRes.customers)
      setUsers(usrRes.users)
    } catch (err) {
      apiDownBackoffUntilRef.current = Date.now() + 20000
      if (!silent) {
        flash(err instanceof Error ? err.message : "Failed to load studio data")
      }
    } finally {
      loadingAllRef.current = false
    }
  }

  useEffect(() => {
    api
      .getAdminDashboard(selectedBranch)
      .then((res) => setDashboard(res))
      .catch(() => {})
  }, [selectedBranch])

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

    const stopLiveStream = subscribeLiveStream(getLiveStreamUrl(), {
    onOpen: () => {
      apiDownBackoffUntilRef.current = 0
      setLiveConnected(true)
      loadAll(true)
    },
    onMessage: (msg) => {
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
    },
    onError: () => {
      setLiveConnected(false)
    },
    })

    const timer = window.setInterval(() => {
      if (!document.hidden) loadAll(true)
    }, 25000)
    return () => {
      stopLiveStream()
      window.removeEventListener("focus", onFocus)
      window.clearInterval(timer)
    }
  }, [])

  const availableBranches = useMemo(() => ["All"], [])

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

  const handleDeliveryChange = async (order: Order, stage: DeliveryProgress) => {
    setSavedDeliveryId(null)
    setSavingDelivery(order.id)
    try {
      const result = stage === "Cancelled"
        ? await api.updateOrderStatus(order.id, { order_status: "Cancelled" })
        : await api.updateDeliveryProgress(order.id, stage)
      setOrders((previous) => previous.map((item) => item.id === order.id ? result.order : item))
      if (selectedOrder?.id === order.id) {
        setSelectedOrder(result.order)
        setEditOrderStatus(result.order.order_status)
      }
      setSavedDeliveryId(order.id)
      flash(`Delivery progress saved: ${result.order.delivery_progress}`)
    } catch (error) {
      flash(error instanceof Error ? error.message : "Could not save delivery progress")
    } finally {
      setSavingDelivery(null)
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
      if (isOwnerAdmin) {
        localStorage.setItem(
          "minilikha_system_settings",
          JSON.stringify(systemSettings),
        )
      }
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
      category: String(form.get("category") || "Bracelets"),
      org_name: CANONICAL_ORG,
      price: Number(form.get("price") || 0),
      cost: Number(form.get("cost") || 0),
      stock: Number(form.get("stock") || 0),
      reorder_level: Math.max(10, Number(form.get("reorder_level") || 10)),
      material_type: String(
        form.get("material_type") || CUSTOM_MATERIAL_OPTIONS[0].name,
      ),
      size_dimensions: String(
        form.get("size_dimensions") || "16.5cm Standard",
      ).trim(),
      color_design: String(
        form.get("color_design") || "Blush Pink & Gold",
      ).trim(),
      raw_material_sku: String(form.get("raw_material_sku") || "").trim(),
      customizable: true,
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
        flash(`Added ${payload.name} to catalog`)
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

  const handleDeleteProduct = async (product: Product) => {
    if (!isOwnerAdmin) return
    try {
      const res = await api.deleteProduct(product.id)
      flash(
        res.archived
          ? `${product.name} archived (linked to historical orders)`
          : `Deleted ${product.name}`,
      )
      await loadAll()
    } catch (err) {
      flash(err instanceof Error ? err.message : "Delete failed")
    }
  }

  const handleCraftBatch = async (product: Product, qty = 5) => {
    try {
      const res = await api.craftProductBatch(product.id, {
        quantity: qty,
        materialUnitsUsed: Math.max(1, Math.ceil(qty / 2)),
      })
      flash(res.message)
      await loadAll()
    } catch (err) {
      flash(err instanceof Error ? err.message : "Crafting batch failed")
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

  const adjustMaterialStock = async (mat: RawMaterial, delta: number) => {
    const nextStock = Math.max(0, mat.stock + delta)
    try {
      await api.updateMaterial(mat.id, { stock: nextStock })
      flash(
        `${mat.name}: ${mat.stock} → ${nextStock} ${mat.unit}`,
      )
      await loadAll()
    } catch (err) {
      flash(err instanceof Error ? err.message : "Material restock failed")
    }
  }

  const handleSaveMaterial = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const payload: Partial<RawMaterial> & { imageDataUrl?: string; imageFileName?: string } = {
      name: String(form.get("name") || "").trim(),
      sku: editingMaterial ? String(form.get("sku") || "").trim() : "",
      category: String(form.get("category") || "Glass"),
      org_name: CANONICAL_ORG,
      supplier: String(form.get("supplier") || ""),
      stock: Number(form.get("stock") || 0),
      reorder: Math.max(10, Number(form.get("reorder") || 10)),
      unit: String(form.get("unit") || "packs").trim(),
      unit_cost: Number(form.get("unit_cost") || 100),
      imageDataUrl: materialImageData || undefined,
      imageFileName: materialImageName || undefined,
    }
    setSavingMaterial(true)
    try {
      let saved: RawMaterial
      if (editingMaterial) {
        const result = await api.updateMaterial(editingMaterial.id, payload)
        saved = result.material
        flash(`Updated raw material: ${payload.name}`)
      } else {
        const result = await api.createMaterial(payload)
        saved = result.material
        flash(`Added raw material: ${saved.name} (${saved.sku})`)
      }
      setMaterialModalOpen(false)
      setMaterialImageData("")
      setMaterialImageName("")
      setMaterialImageError("")
      setEditingMaterial(null)
      await loadAll()
      setMaterials((previous) => [saved, ...previous.filter((item) => item.id !== saved.id)])
      setMaterialQuery("")
      setMaterialCategoryFilter("All")
      setMaterialsPage(1)
    } catch (err) {
      setMaterialImageError(err instanceof Error ? err.message : "Failed to save raw material")
      flash(err instanceof Error ? err.message : "Failed to save raw material")
    } finally {
      setSavingMaterial(false)
    }
  }

  const handleDeleteMaterial = async (mat: RawMaterial) => {
    if (!isOwnerAdmin) return
    try {
      await api.deleteMaterial(mat.id)
      flash(`Removed raw material ${mat.name}`)
      await loadAll()
    } catch (err) {
      flash(err instanceof Error ? err.message : "Delete failed")
    }
  }

  const handleSaveSupplier = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const materialFocus = String(
      form.get("material_focus") || form.get("materials_supplied") || "",
    ).trim()
    const payload: Partial<Supplier> = {
      code: String(form.get("code") || "").trim(),
      name: String(form.get("name") || "").trim(),
      contact_person: String(form.get("contact_person") || "").trim(),
      email: String(form.get("email") || "").trim(),
      phone: String(form.get("phone") || "").trim(),
      address: String(form.get("address") || "").trim(),
      platform_link: String(form.get("platform_link") || "").trim(),
      material_focus: materialFocus,
      materials_supplied: materialFocus,
      payment_terms: String(
        form.get("payment_terms") || "GCash / Bank Transfer / COD",
      ).trim(),
      org_name: CANONICAL_ORG,
      lead_time_days: Number(form.get("lead_time_days") || 3),
      status:
        form.get("status") === "On Hold"
          ? ("On Hold" as const)
          : ("Active" as const),
      notes: String(form.get("notes") || "").trim(),
    }
    setSavingSupplier(true)
    try {
      if (editingSupplier) {
        await api.updateSupplier(editingSupplier.id, payload)
        flash(`Updated supplier: ${payload.name}`)
      } else {
        await api.createSupplier(payload)
        flash(`Added supplier: ${payload.name}`)
      }
      setSupplierModalOpen(false)
      setEditingSupplier(null)
      await loadAll()
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to save supplier")
    } finally {
      setSavingSupplier(false)
    }
  }

  const handleDeleteSupplier = async (sup: Supplier) => {
    if (!isOwnerAdmin) return
    try {
      await api.deleteSupplier(sup.id)
      flash(`Removed supplier ${sup.name}`)
      await loadAll()
    } catch (err) {
      flash(err instanceof Error ? err.message : "Delete failed")
    }
  }

  const branchOrders = useMemo(() => orders, [orders])

  const branchProducts = useMemo(
    () => products.filter((p) => p.status !== "Draft"),
    [products],
  )

  const branchMaterials = useMemo(() => materials, [materials])

  const branchSuppliers = useMemo(() => suppliers, [suppliers])

  const filteredOrders = useMemo(() => {
    const q = salesQuery.trim().toLowerCase()
    return branchOrders.filter((order) => {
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
  }, [branchOrders, salesQuery, salesStatusFilter])

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase()
    return branchProducts.filter(
      (p) =>
        (productCategory === "All" || p.category === productCategory) &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.material_type.toLowerCase().includes(q)),
    )
  }, [branchProducts, productQuery, productCategory])

  const filteredMaterials = useMemo(() => {
    const q = materialQuery.trim().toLowerCase()
    return branchMaterials.filter(
      (m) =>
        (materialCategoryFilter === "All" ||
          m.category === materialCategoryFilter) &&
        (!q ||
          m.name.toLowerCase().includes(q) ||
          m.sku.toLowerCase().includes(q) ||
          m.supplier.toLowerCase().includes(q)),
    ).sort((a, b) => Date.parse(b.created_at || "") - Date.parse(a.created_at || ""))
  }, [branchMaterials, materialQuery, materialCategoryFilter])

  const filteredSuppliers = useMemo(() => {
    const q = supplierQuery.trim().toLowerCase()
    return branchSuppliers.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.contact_person.toLowerCase().includes(q) ||
        s.materials_supplied.toLowerCase().includes(q),
    )
  }, [branchSuppliers, supplierQuery])

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase()
    return customers.filter((c) => {
      return (
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
      )
    })
  }, [customers, customerQuery])

  const filteredInventoryProducts = useMemo(() => {
    const q = inventoryQuery.trim().toLowerCase()
    return branchProducts.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.material_type.toLowerCase().includes(q),
    )
  }, [branchProducts, inventoryQuery])

  const filteredInventoryMaterials = useMemo(() => {
    const q = inventoryQuery.trim().toLowerCase()
    return branchMaterials.filter(
      (m) =>
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.sku.toLowerCase().includes(q) ||
        m.supplier.toLowerCase().includes(q),
    )
  }, [branchMaterials, inventoryQuery])

  useEffect(() => {
    setSalesPage(1)
  }, [salesQuery, salesStatusFilter, selectedBranch])

  useEffect(() => {
    setProductsPage(1)
  }, [productQuery, productCategory, selectedBranch])

  useEffect(() => {
    setMaterialsPage(1)
  }, [materialQuery, materialCategoryFilter, selectedBranch])

  useEffect(() => {
    setSuppliersPage(1)
  }, [supplierQuery, selectedBranch])

  useEffect(() => {
    setCustomersPage(1)
  }, [customerQuery, selectedBranch])

  useEffect(() => {
    setInventoryPage(1)
  }, [inventoryQuery, inventoryView, selectedBranch])

  useEffect(() => {
    setReportLedgerPage(1)
  }, [reportRange, reportMonth, reportStart, reportEnd, selectedBranch])

  useEffect(() => {
    setTxHistoryPage(1)
  }, [txFilter, txQuery, selectedBranch])

  // Build Transaction History strictly from real transactions (never add-to-cart)
  const transactionHistory = useMemo(() => {
    type TxEntry = {
      id: string
      badge: "SOLD" | "VERIFIED / PAID" | "COMPLETED" | "CANCELLED"
      filterGroup: "sold" | "completed" | "cancelled"
      title: string
      detail: string
      amount: number
      vat: number
      timestamp: string
      order: Order
    }

    const entries: TxEntry[] = []
    for (const o of branchOrders) {
      const itemsText = o.items
        .map((i) => `${i.quantity}× ${i.product_name}`)
        .join(", ")

      entries.push({
        id: `tx-placed-${o.id}`,
        badge: "SOLD",
        filterGroup: "sold",
        title: `Order ${o.order_number} by ${o.customer_name}: ${itemsText}`,
        detail: `${o.payment_method}${o.bank_name ? ` (${o.bank_name})` : ""} · ${o.shipping_method}${o.tracking_number ? ` · Trk ${o.tracking_number}` : ""} · 12% VAT ₱${o.vat_amount.toFixed(2)}`,
        amount: o.total,
        vat: o.vat_amount,
        timestamp: o.placed_at,
        order: o,
      })

      if (o.order_status === "Cancelled") {
        entries.push({
          id: `tx-cancel-${o.id}`,
          badge: "CANCELLED",
          filterGroup: "cancelled",
          title: `Order ${o.order_number} cancelled by ${o.customer_name} — stock restored${o.cancel_reason ? ` (${o.cancel_reason})` : ""}`,
          detail: `${itemsText} returned to studio inventory`,
          amount: o.total,
          vat: o.vat_amount,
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
          vat: o.vat_amount,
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
          vat: o.vat_amount,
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
  }, [branchOrders, txFilter, txQuery])

  const slicePage = <T,>(items: T[], page: number) => {
    const totalPages = Math.max(1, Math.ceil(items.length / ADMIN_PAGE_SIZE))
    const safe = Math.min(Math.max(1, page), totalPages)
    const start = (safe - 1) * ADMIN_PAGE_SIZE
    return items.slice(start, start + ADMIN_PAGE_SIZE)
  }

  const reportYears = useMemo(() => Array.from(new Set([
    ...branchOrders.map((order) => new Date(order.placed_at).getFullYear()).filter(Number.isFinite),
    new Date().getFullYear(),
  ])).sort((a, b) => b - a), [branchOrders])
  const reportOrders = useMemo(() => branchOrders.filter((order) => {
    const date = new Date(order.placed_at)
    if (Number.isNaN(date.getTime())) return false
    if (reportRange === "custom") return matchesDateRange(order.placed_at, reportStart, reportEnd)
    if (reportRange === "30d") return date.getTime() >= Date.now() - 30 * 24 * 60 * 60 * 1000 && date.getTime() <= Date.now()
    return (reportRange === "all" || String(date.getFullYear()) === reportRange) &&
      (reportMonth === "all" || String(date.getMonth() + 1) === reportMonth)
  }), [branchOrders, reportRange, reportMonth, reportStart, reportEnd])

  const paymentBreakdown = useMemo(() => {
    const map: Record<string, { count: number; total: number; vat: number }> = {
      "Bank transfer": { count: 0, total: 0, vat: 0 },
      GCash: { count: 0, total: 0, vat: 0 },
      "Cash on delivery": { count: 0, total: 0, vat: 0 },
    }
    for (const o of reportOrders) {
      if (o.order_status === "Cancelled") continue
      if (!map[o.payment_method]) {
        map[o.payment_method] = { count: 0, total: 0, vat: 0 }
      }
      map[o.payment_method].count += 1
      map[o.payment_method].total += o.total
      map[o.payment_method].vat += o.vat_amount
    }
    return map
  }, [reportOrders])

  const reportAnalytics = useMemo(() => {
    const validOrders = reportOrders.filter((o) => o.order_status !== "Cancelled")
    const cancelledOrders = reportOrders.filter(
      (o) => o.order_status === "Cancelled",
    )
    const netRevenue = +validOrders.reduce((s, o) => s + o.total, 0).toFixed(2)
    const vatableSubtotal = +validOrders
      .reduce((s, o) => s + o.subtotal, 0)
      .toFixed(2)
    const vatCollected = +validOrders
      .reduce((s, o) => s + o.vat_amount, 0)
      .toFixed(2)
    const paidRevenue = +validOrders
      .filter((o) => o.payment_status === "Paid")
      .reduce((s, o) => s + o.total, 0)
      .toFixed(2)
    const pendingRevenue = Math.max(0, +(netRevenue - paidRevenue).toFixed(2))
    const shippingCollected = +validOrders
      .reduce((s, o) => s + o.shipping_fee, 0)
      .toFixed(2)
    const unitsSold = validOrders.reduce(
      (s, o) => s + o.items.reduce((is, i) => is + i.quantity, 0),
      0,
    )
    const avgOrderValue = validOrders.length ? netRevenue / validOrders.length : 0
    const completedCount = reportOrders.filter(
      (o) => o.order_status === "Completed" || o.order_status === "Shipped",
    ).length

    // Group trend chart by Year (when All Years) or by Month (when specific year)
    const seriesMap = new Map<
      string,
      { label: string; revenue: number; vat: number; orders: number }
    >()
    if (reportRange === "all" && reportMonth === "all") {
      for (const y of ["2023", "2024", "2025", "2026"]) {
        seriesMap.set(y, { label: y, revenue: 0, vat: 0, orders: 0 })
      }
      for (const o of validOrders) {
        const y = String(new Date(o.placed_at).getFullYear())
        const cur = seriesMap.get(y) || {
          label: y,
          revenue: 0,
          vat: 0,
          orders: 0,
        }
        cur.revenue = +(cur.revenue + o.total).toFixed(2)
        cur.vat = +(cur.vat + o.vat_amount).toFixed(2)
        cur.orders += 1
        seriesMap.set(y, cur)
      }
    } else {
      for (const o of [...validOrders].reverse()) {
        const d = new Date(o.placed_at)
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
        const label = d.toLocaleDateString("en-US", {
          month: "short",
          year: "2-digit",
        })
        const cur = seriesMap.get(key) || {
          label,
          revenue: 0,
          vat: 0,
          orders: 0,
        }
        cur.revenue = +(cur.revenue + o.total).toFixed(2)
        cur.vat = +(cur.vat + o.vat_amount).toFixed(2)
        cur.orders += 1
        seriesMap.set(key, cur)
      }
    }
    const trendSeries = Array.from(seriesMap.values()).slice(-12)
    const maxTrendRevenue = Math.max(
      1,
      ...trendSeries.map((d) => d.revenue),
    )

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
        const baseName = liveProd?.name || item.product_name.split(" [Material:")[0]
        const cat = liveProd?.category || "Beadwork"
        const pEntry = prodSales.get(item.product_id) || {
          id: item.product_id,
          name: baseName,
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

    const reasonMap = new Map<string, number>()
    for (const o of cancelledOrders) {
      const r = o.cancel_reason || "Cancelled by Studio / No reason specified"
      reasonMap.set(r, (reasonMap.get(r) || 0) + 1)
    }
    const cancelReasons = Array.from(reasonMap.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count)

    const totalStockUnits = branchProducts.reduce((s, p) => s + p.stock, 0)
    const inventoryRetailValue = branchProducts.reduce(
      (s, p) => s + p.stock * p.price,
      0,
    )
    const rawMaterialsValue = branchMaterials.reduce(
      (s, m) => s + m.stock * m.unit_cost,
      0,
    )
    const lowOrOutCount = branchProducts.filter(
      (p) => p.stock <= p.reorder_level,
    ).length

    return {
      validOrders,
      cancelledOrders,
      netRevenue,
      vatableSubtotal,
      vatCollected,
      paidRevenue,
      pendingRevenue,
      shippingCollected,
      unitsSold,
      avgOrderValue,
      completedCount,
      trendSeries,
      maxTrendRevenue,
      statusCounts,
      topProducts,
      categoriesRanked,
      couriers,
      cancelReasons,
      totalStockUnits,
      inventoryRetailValue,
      rawMaterialsValue,
      lowOrOutCount,
      prodSales,
    }
  }, [reportOrders, reportRange, reportMonth, products, branchProducts, branchMaterials])

  // ============================================================================
  // 5 Comprehensive Working CSV Exports (Matching Filtered Period & Branch!)
  // ============================================================================
  const exportSalesVatCsv = () => {
    const dateTag = new Date().toISOString().slice(0, 10)
    triggerCsvDownload(
      `minilikha-sales-vat-${reportRange}-${reportMonth}-${dateTag}.csv`,
      [
        "Order Number",
        "Placed Date",
        "Year",
        "Customer Name",
        "Customer Email",
        "Customized Items",
        "Courier",
        "Tracking Number",
        "Payment Method",
        "Payment Status",
        "Order Status",
        "VATable Subtotal (PHP)",
        "12% VAT Amount (PHP)",
        "Shipping Fee (PHP)",
        "Grand Total (PHP)",
        "Cancel Reason",
      ],
      reportOrders.map((o) => [
        o.order_number,
        o.placed_at,
        new Date(o.placed_at).getFullYear(),
        o.customer_name,
        o.customer_email,
        o.items.map((i) => `${i.quantity}x ${i.product_name}`).join(" | "),
        o.shipping_method,
        o.tracking_number || "",
        `${o.payment_method}${o.bank_name ? ` (${o.bank_name})` : ""}`,
        o.payment_status,
        o.order_status,
        o.subtotal.toFixed(2),
        o.vat_amount.toFixed(2),
        o.shipping_fee.toFixed(2),
        o.total.toFixed(2),
        o.cancel_reason || "",
      ]),
    )
  }

  const exportProductsCsv = () => {
    const dateTag = new Date().toISOString().slice(0, 10)
    triggerCsvDownload(
      `minilikha-products-catalog-${dateTag}.csv`,
      [
        "SKU",
        "Product Name",
        "Category",
        "Base Bead Material",
        "Size / Dimensions",
        "Color / Design",
        "Linked Raw Material SKU",
        "Unit Cost (PHP)",
        "Retail Price Excl VAT (PHP)",
        "Price Incl 12% VAT (PHP)",
        "Current Stock",
        "Min Stock Threshold",
        "Stock Alert Status",
      ],
      branchProducts.map((p) => [
        p.sku,
        p.name,
        p.category,
        p.material_type,
        p.size_dimensions,
        p.color_design,
        p.raw_material_sku || "",
        p.cost.toFixed(2),
        p.price.toFixed(2),
        (p.price * 1.12).toFixed(2),
        p.stock,
        p.reorder_level,
        stockBadge(p.stock, p.reorder_level).label,
      ]),
    )
  }

  const exportMaterialsSuppliersCsv = () => {
    const dateTag = new Date().toISOString().slice(0, 10)
    triggerCsvDownload(
      `minilikha-raw-materials-suppliers-${dateTag}.csv`,
      [
        "Material SKU",
        "Raw Material Name",
        "Material Category",
        "Supplier Name",
        "Stock Quantity",
        "Unit",
        "Min Reorder Level",
        "Unit Cost (PHP)",
        "Total Material Valuation (PHP)",
        "Alert Status",
        "Last Audited",
      ],
      branchMaterials.map((m) => [
        m.sku,
        m.name,
        m.category,
        m.supplier,
        m.stock,
        m.unit,
        m.reorder,
        m.unit_cost.toFixed(2),
        (m.stock * m.unit_cost).toFixed(2),
        stockBadge(m.stock, m.reorder).label,
        m.audited,
      ]),
    )
  }

  const exportCustomersCsv = () => {
    const dateTag = new Date().toISOString().slice(0, 10)
    triggerCsvDownload(
      `minilikha-customers-report-${dateTag}.csv`,
      [
        "Customer ID",
        "Full Name",
        "Email",
        "Phone",
        "Address",
        "Orders Placed",
        "Total Lifetime Spent (PHP)",
        "Last Order Date",
        "Joined Date",
      ],
      filteredCustomers.map((c) => [
        `USR-${String(c.id).padStart(4, "0")}`,
        c.name,
        c.email,
        c.phone || "",
        [c.street, c.barangay, c.city, c.province, c.postal_code]
          .filter(Boolean)
          .join(", "),
        c.order_count,
        c.total_spent.toFixed(2),
        c.last_order_at || "",
        c.created_at,
      ]),
    )
  }

  const exportInventoryValuationCsv = () => {
    const dateTag = new Date().toISOString().slice(0, 10)
    const rows: (string | number)[][] = [
      ...branchProducts.map((p) => {
        const sold = reportAnalytics.prodSales.get(p.id)
        return [
          "Finished Product",
          p.sku,
          p.name,
          p.material_type,
          p.stock,
          "pcs",
          p.reorder_level,
          p.price.toFixed(2),
          (p.price * p.stock).toFixed(2),
          sold?.units || 0,
          stockBadge(p.stock, p.reorder_level).label,
        ]
      }),
      ...branchMaterials.map((m) => [
        "Raw Material",
        m.sku,
        m.name,
        m.supplier,
        m.stock,
        m.unit,
        m.reorder,
        m.unit_cost.toFixed(2),
        (m.unit_cost * m.stock).toFixed(2),
        "—",
        stockBadge(m.stock, m.reorder).label,
      ]),
    ]
    triggerCsvDownload(
      `minilikha-full-inventory-valuation-${dateTag}.csv`,
      [
        "Inventory Type",
        "SKU",
        "Item Name",
        "Material / Supplier",
        "Current Stock",
        "Unit",
        "Min Threshold",
        "Unit Value (PHP)",
        "Total Valuation (PHP)",
        "Units Sold (Period)",
        "Threshold Status",
      ],
      rows,
    )
  }

  const maxYearlyRevenue = Math.max(
    1,
    ...(dashboard?.yearlySales || []).map((y) => y.revenue),
  )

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
        className={`brand-sidebar admin-sidebar-shell fixed inset-y-0 left-0 z-40 flex w-[256px] max-w-[84vw] flex-col justify-between overflow-y-auto p-3.5 text-white transition-transform duration-200 sm:p-4 lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div>
          <div className="flex items-center justify-between px-2 pb-5">
            <img
              src="/assets/32708.png"
              alt="MiniLikha"
              className="h-10 w-auto object-contain brightness-0 invert"
            />
            <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
              {isOwnerAdmin ? "Admin · Head" : "Staff"}
            </span>
          </div>
          <nav className="space-y-1" aria-label="Admin navigation">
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
      <div className="admin-main-shell min-h-dvh w-full min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-white/80 bg-white/60 px-3 shadow-[0_6px_24px_rgba(219,39,119,0.07)] backdrop-blur-2xl sm:h-15 sm:px-5 xl:px-7">
          <div className="flex items-center gap-2.5">
            <button
              aria-label="Open navigation"
              className="flex size-10 items-center justify-center rounded-xl bg-white text-[#ec4899] shadow-sm lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              ☰
            </button>
            {active !== "Dashboard" && (
              <button
                type="button"
                onClick={() => setActive("Dashboard")}
                className="inline-flex items-center gap-1 rounded-full border border-[#f5bfd8] bg-white/85 px-3 py-1 text-xs font-bold text-[#6b274e] transition hover:bg-white hover:text-[#be185d]"
              >
                ← Back
              </button>
            )}
            <p className="text-sm font-bold text-[#4a1936]">{active}</p>
            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/90 px-2.5 py-1 text-[11px] font-bold text-emerald-700 md:inline-flex">
              <span
                className={`size-2 rounded-full ${
                  liveConnected
                    ? "animate-pulse bg-emerald-500"
                    : "bg-amber-400"
                }`}
              />
              {liveConnected ? "Live Sync" : "Live sync reconnecting"}
            </span>
            {notice && (
              <span className="max-w-xs truncate rounded-full bg-[#e5f5ee] px-3 py-1 text-xs font-bold text-[#2f7a5d]">
                {notice}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              aria-label="Open logout confirmation"
              className="flex items-center gap-2.5 rounded-xl p-1.5 pr-3 text-left transition-colors hover:bg-white"
              onClick={() => setLogoutOpen(true)}
            >
              <img
                alt=""
                className="size-9 rounded-xl object-cover"
                src={user.avatar || "/assets/angel-lou-castro.png"}
                onError={(e) => {
                  e.currentTarget.src = "/assets/angel-lou-castro.png"
                }}
              />
              <span className="hidden sm:block">
                <span className="block text-xs font-bold text-[#6b274e]">
                  {user.name}
                </span>
                <span className="mt-0.5 block text-[10px] font-bold uppercase text-[#be185d]">
                  {isOwnerAdmin ? "ADMIN · HEAD" : "STUDIO STAFF"}
                </span>
              </span>
            </button>
          </div>
        </header>

        <main className="w-full min-w-0 p-3 sm:p-5 xl:p-7">
          {/* ================================================================
              1. DASHBOARD & ANALYTICS (Primary Landing View)
              ================================================================ */}
          {active === "Dashboard" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Primary Studio Landing &amp; Live Fact Overview
                  </p>
                  <h1 className="text-xl font-bold text-[#4a1936] sm:text-2xl">
                    MiniLikha Bead Charms Overview
                  </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActive("Reports")}
                    className="rounded-xl border border-[#f5bfd8] bg-white/85 px-3.5 py-2 text-xs font-bold text-[#be185d] transition hover:bg-[#fde7f3]"
                  >
                    2023–2026 Reports &amp; Exports
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setActive("Sales Management")}
                  >
                    Process Orders &amp; Receipts
                  </button>
                </div>
              </div>

              {/* 4 Fact-Mapped KPI Cards */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="panel p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#9d5b7f]">
                      Gross Sales Revenue (2023–2026)
                    </p>
                    <span className="rounded bg-[#fde7f3] px-1.5 py-0.5 text-[9px] font-bold text-[#be185d]">
                      Fact: orders
                    </span>
                  </div>
                  <p className="mt-2 text-xl font-bold text-[#4a1936] sm:text-2xl">
                    ₱
                    {(dashboard?.metrics.totalSales || 0).toLocaleString(
                      "en-PH",
                      { minimumFractionDigits: 2 },
                    )}
                  </p>
                  <p className="mt-1 text-xs text-[#41aa84]">
                    VATable Subtotal: ₱
                    {(dashboard?.metrics.totalSubtotal || 0).toLocaleString()} ·{" "}
                    {dashboard?.metrics.completedOrders || 0} completed
                  </p>
                </div>

                <div className="panel p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#9d5b7f]">
                      12% VAT Collected &amp; Active Orders
                    </p>
                    <span className="rounded bg-[#fde7f3] px-1.5 py-0.5 text-[9px] font-bold text-[#be185d]">
                      Fact: 12% VAT
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-[#be185d]">
                    ₱
                    {(dashboard?.metrics.totalVat || 0).toLocaleString("en-PH", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                  <p className="mt-1 text-xs text-[#9d5b7f]">
                    {dashboard?.metrics.totalOrders || 0} total orders ·{" "}
                    {dashboard?.metrics.pendingVerification || 0} awaiting verify
                  </p>
                </div>

                <div className="panel p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#9d5b7f]">
                      Finished Products &amp; Raw Materials
                    </p>
                    <span className="rounded bg-[#fde7f3] px-1.5 py-0.5 text-[9px] font-bold text-[#be185d]">
                      Fact: inventory
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    {dashboard?.metrics.totalProducts || 0}{" "}
                    <span className="text-sm font-semibold text-[#9d5b7f]">
                      products · {dashboard?.metrics.totalRawMaterials || 0} raw
                      mats
                    </span>
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#d63a5f]">
                    {(dashboard?.metrics.lowStockCount || 0) +
                      (dashboard?.metrics.lowRawMaterialsCount || 0)}{" "}
                    items at or below min threshold
                  </p>
                </div>

                <div className="panel p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#9d5b7f]">
                      Registered Customers
                    </p>
                    <span className="rounded bg-[#fde7f3] px-1.5 py-0.5 text-[9px] font-bold text-[#be185d]">
                      Fact: customers
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    {dashboard?.metrics.totalCustomers || 0}
                  </p>
                  <p className="mt-1 text-xs text-[#9d5b7f]">
                    Active customer accounts
                  </p>
                </div>
              </div>

              {/* Multi-Year 2023–2026 Annual Performance + Threshold Low-Stock Alerts */}
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
                    <div>
                      <h2 className="text-sm font-bold text-[#4a1936]">
                        Multi-Year Successful Sales &amp; 12% VAT (2023–2026)
                      </h2>
                      <p className="text-[11px] text-[#9d5b7f]">
                        Real historical fact records from Supabase (click any year to open detailed report)
                      </p>
                    </div>
                    <span className="rounded-full bg-[#fff5fa] px-3 py-1 text-[11px] font-bold text-[#be185d]">
                      2023–2026 Live Sync
                    </span>
                  </div>

                  <div className="grid h-52 grid-cols-4 items-end gap-4 rounded-2xl bg-[#fff5fa]/80 px-5 pt-8 pb-3">
                    {(dashboard?.yearlySales || []).map((yr) => {
                      const heightPct = Math.max(
                        12,
                        Math.round((yr.revenue / maxYearlyRevenue) * 100),
                      )
                      return (
                        <button
                          key={yr.year}
                          type="button"
                          onClick={() => {
                            setReportRange(
                              yr.year as "2023" | "2024" | "2025" | "2026",
                            )
                            setReportMonth("all")
                            setActive("Reports")
                          }}
                          className="flex h-full flex-col items-center justify-end gap-1.5 text-center transition hover:scale-[1.02]"
                        >
                          <span className="text-xs font-bold text-[#be185d]">
                            ₱
                            {yr.revenue.toLocaleString("en-PH", {
                              maximumFractionDigits: 0,
                            })}
                          </span>
                          <span className="text-[10px] font-semibold text-[#9d5b7f]">
                            VAT ₱
                            {yr.vat.toLocaleString("en-PH", {
                              maximumFractionDigits: 0,
                            })}
                          </span>
                          <div className="flex w-full max-w-[68px] flex-1 items-end">
                            <div
                              className="w-full rounded-t-xl bg-gradient-to-t from-[#be185d] via-[#ec4899] to-[#f9a8d4] shadow-md shadow-pink-500/20"
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span className="text-xs font-bold text-[#4a1936]">
                            {yr.year}
                          </span>
                          <span className="text-[10px] font-semibold text-[#6b274e]">
                            {yr.orders} orders
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Clear Threshold-Defined Low-Stock Alerts (Products & Raw Materials) */}
                <div className="panel p-5">
                  <div className="flex items-center justify-between pb-2">
                    <div>
                      <h2 className="text-sm font-bold text-[#4a1936]">
                        Low-Stock Threshold Alerts (Min 10)
                      </h2>
                      <p className="text-[10px] text-[#9d5b7f]">
                        Rule: Stock ≤ Minimum 10 Reorder Threshold
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActive("Inventory")}
                      className="text-xs font-bold text-[#ec4899] hover:underline"
                    >
                      Restock / Craft
                    </button>
                  </div>
                  <div className="mt-2 max-h-60 space-y-2.5 overflow-y-auto pr-1">
                    {(dashboard?.lowStockProducts || []).length === 0 &&
                    (dashboard?.lowStockMaterials || []).length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#9d5b7f]">
                        All finished products &amp; raw materials are above their
                        minimum thresholds.
                      </p>
                    ) : (
                      <>
                        {(dashboard?.lowStockProducts || []).map((p) => {
                          const b = stockBadge(p.stock, p.reorder_level)
                          return (
                            <div
                              key={`lp-${p.id}`}
                              className="flex items-center justify-between gap-2.5 rounded-xl border border-[#fdf0f7] bg-white/75 p-2.5"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <img
                                  src={resolveProductImage(p.image)}
                                  alt={p.name}
                                  className="size-10 shrink-0 rounded-lg object-cover"
                                  onError={(e) => {
                                    if (
                                      e.currentTarget.src !==
                                      DEFAULT_PRODUCT_IMAGE
                                    ) {
                                      e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                    }
                                  }}
                                />
                                <div className="min-w-0">
                                  <span className="rounded bg-[#fde7f3] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#be185d]">
                                    Product
                                  </span>
                                  <p className="mt-0.5 truncate text-xs font-bold text-[#4a1936]">
                                    {p.name}
                                  </p>
                                  <p className="truncate text-[10px] text-[#9d5b7f]">
                                    {p.sku} · {p.category}
                                  </p>
                                </div>
                              </div>
                              <span className={`${b.cls} shrink-0`}>
                                {b.label}
                              </span>
                            </div>
                          )
                        })}
                        {(dashboard?.lowStockMaterials || []).map((m) => {
                          const b = stockBadge(m.stock, m.reorder)
                          return (
                            <div
                              key={`lm-${m.id}`}
                              className="flex items-center justify-between gap-2.5 rounded-xl border border-amber-200/70 bg-amber-50/50 p-2.5"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <img
                                  src={resolveProductImage(m.image)}
                                  alt={m.name}
                                  className="size-10 shrink-0 rounded-lg object-cover"
                                  onError={(e) => {
                                    if (
                                      e.currentTarget.src !==
                                      DEFAULT_PRODUCT_IMAGE
                                    ) {
                                      e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                    }
                                  }}
                                />
                                <div className="min-w-0">
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">
                                    Raw Material
                                  </span>
                                  <p className="mt-0.5 truncate text-xs font-bold text-[#4a1936]">
                                    {m.name}
                                  </p>
                                  <p className="truncate text-[10px] text-[#9d5b7f]">
                                    Supplier: {m.supplier}
                                  </p>
                                </div>
                              </div>
                              <span className={`${b.cls} shrink-0`}>
                                {b.label}
                              </span>
                            </div>
                          )
                        })}
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Recent Sales & Transaction Activity Table */}
              <div className="panel overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#fce4f1] px-5 py-4">
                  <div>
                    <h2 className="text-sm font-bold text-[#4a1936]">
                      Recent Sales &amp; Customized Order Activity
                    </h2>
                    <p className="text-[11px] text-[#9d5b7f]">
                      Includes customized bead material choice and 12% VAT totals
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActive("Sales Management")}
                    className="text-xs font-bold text-[#ec4899] hover:underline"
                  >
                    View all orders
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="table-cell">Order #</th>
                        <th className="table-cell">Customer</th>
                        <th className="table-cell">Customized Items</th>
                        <th className="table-cell">Subtotal + 12% VAT</th>
                        <th className="table-cell">Total</th>
                        <th className="table-cell">Status</th>
                        <th className="table-cell">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {(dashboard?.recentOrders || []).map((order) => (
                        <tr key={order.id} className="hover:bg-[#fff8fc]">
                          <td className="table-cell whitespace-nowrap">
                            <div className="font-bold text-[#4a1936]">
                              {order.order_number}
                            </div>
                          </td>
                          <td className="table-cell whitespace-nowrap">
                            <div className="font-semibold">
                              {order.customer_name}
                            </div>
                            <div className="text-[10px] text-[#9d5b7f]">
                              {new Date(order.placed_at).toLocaleDateString()}
                            </div>
                          </td>
                          <td className="table-cell max-w-[240px]">
                            <div className="flex items-center gap-2">
                              {order.items[0] && (
                                <img
                                  src={resolveProductImage(
                                    order.items[0].product_image,
                                  )}
                                  alt={order.items[0].product_name}
                                  className="size-9 shrink-0 rounded-lg object-cover"
                                  onError={(e) => {
                                    if (
                                      e.currentTarget.src !==
                                      DEFAULT_PRODUCT_IMAGE
                                    ) {
                                      e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                    }
                                  }}
                                />
                              )}
                              <div className="min-w-0">
                                <div className="line-clamp-2 font-semibold text-[#4a1936]">
                                  {order.items
                                    .map(
                                      (i) => `${i.quantity}× ${i.product_name}`,
                                    )
                                    .join(", ")}
                                </div>
                                {order.items[0]?.material_choice && (
                                  <div className="line-clamp-1 text-[10px] text-[#be185d]">
                                    Material: {order.items[0].material_choice}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="table-cell text-[#7c385e]">
                            ₱{order.subtotal.toFixed(2)} +{" "}
                            <span className="font-semibold text-[#be185d]">
                              ₱{order.vat_amount.toFixed(2)} VAT
                            </span>
                          </td>
                          <td className="table-cell font-bold text-[#4a1936]">
                            ₱{order.total.toFixed(2)}
                          </td>
                          <td className="table-cell">
                            <span className={orderBadgeClass(order.order_status)}>{order.order_status}</span>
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
            </div>
          )}

          {/* ================================================================
              2. FINISHED PRODUCTS CATALOG (With Clay/Bead Material Attributes)
              ================================================================ */}
          {active === "Products" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Finished Beadwork Catalog (Woods · Plastic · Glass · Acrylic · Natural Organic · Metal · Recycled)
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Finished Products
                  </h1>
                </div>
                <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
                  <input
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Search name, SKU, bead..."
                    className="form-input w-full sm:w-52"
                  />
                  <select
                    value={productCategory}
                    onChange={(e) => setProductCategory(e.target.value)}
                    className="form-input w-full sm:w-36"
                  >
                    {[
                      "All",
                      "Bracelets",
                      "Necklaces",
                      "Charms",
                    ].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={exportProductsCsv}
                    className="rounded-xl border border-[#f5bfd8] bg-white/85 px-3 py-2 text-xs font-bold text-[#be185d] hover:bg-[#fde7f3]"
                  >
                    Export CSV
                  </button>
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
                        <th className="product-cell">Finished Product</th>
                        <th className="product-cell">Category</th>
                        <th className="product-cell">Made Of, Size &amp; Color</th>
                        <th className="product-cell">Cost / Price</th>
                        <th className="product-cell">Stock &amp; Threshold</th>
                        <th className="product-cell">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {slicePage(filteredProducts, productsPage).map((p) => {
                        const b = stockBadge(p.stock, p.reorder_level)
                        return (
                          <tr key={p.id} className="hover:bg-[#fff8fc]">
                            <td className="product-cell">
                              <div className="flex items-center gap-3">
                                <img
                                  src={resolveProductImage(p.image)}
                                  alt=""
                                  className="size-11 rounded-lg object-cover"
                                  onError={(e) => {
                                    if (
                                      e.currentTarget.src !==
                                      DEFAULT_PRODUCT_IMAGE
                                    ) {
                                      e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                    }
                                  }}
                                />
                                <div>
                                  <span className="block font-bold text-[#4a1936]">
                                    {p.name}
                                  </span>
                                  <span className="text-[11px] text-[#9d5b7f]">
                                    {p.sku}{" "}
                                    {p.raw_material_sku
                                      ? `· Linked Raw: ${p.raw_material_sku}`
                                      : ""}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="product-cell">
                              <div className="font-semibold text-[#be185d]">
                                {p.category}
                              </div>
                            </td>
                            <td className="product-cell">
                              <div className="font-semibold text-[#4a1936]">
                                {p.material_type}
                              </div>
                              <div className="text-[11px] text-[#9d5b7f]">
                                {p.size_dimensions} · {p.color_design}
                              </div>
                            </td>
                            <td className="product-cell">
                              <div className="font-bold text-[#4a1936]">
                                ₱{p.price.toFixed(2)}{" "}
                                <span className="text-[10px] font-normal text-[#9d5b7f]">
                                  (+12% VAT)
                                </span>
                              </div>
                              <div className="text-[11px] text-[#9d5b7f]">
                                Cost: ₱{p.cost.toFixed(2)}
                              </div>
                            </td>
                            <td className="product-cell">
                              <span className={b.cls}>{b.label}</span>
                            </td>
                            <td className="product-cell">
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingProduct(p)
                                    setProductModalOpen(true)
                                  }}
                                  className="rounded-lg bg-[#fde7f3] px-2.5 py-1 text-[11px] font-bold text-[#be185d] hover:bg-[#fbcfe8]"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  title="Craft +5 finished units using linked raw material"
                                  onClick={() => handleCraftBatch(p, 5)}
                                  className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                                >
                                  Craft +5
                                </button>
                                {isOwnerAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteProduct(p)}
                                    className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-100"
                                  >
                                    Delete
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <GlassPagination
                  currentPage={productsPage}
                  totalItems={filteredProducts.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="finished products"
                  onPageChange={setProductsPage}
                />
              </div>
            </div>
          )}

          {/* ================================================================
              3. RAW MATERIALS & SUPPLIES (Separated from Finished Products!)
              ================================================================ */}
          {active === "Raw Materials" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Studio Crafting Supplies (`materials` Table · Linked to Suppliers &amp; Production)
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Raw Bead Materials &amp; Studio Supplies
                  </h1>
                </div>
                <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
                  <input
                    value={materialQuery}
                    onChange={(e) => setMaterialQuery(e.target.value)}
                    placeholder="Search material, supplier..."
                    className="form-input w-full sm:w-52"
                  />
                  <select
                    value={materialCategoryFilter}
                    onChange={(e) => setMaterialCategoryFilter(e.target.value)}
                    className="form-input w-full sm:w-40"
                  >
                    <option value="All">All Material Types</option>
                    {rawMaterialCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={exportMaterialsSuppliersCsv}
                    className="rounded-xl border border-[#f5bfd8] bg-white/85 px-3 py-2 text-xs font-bold text-[#be185d] hover:bg-[#fde7f3]"
                  >
                    Export CSV
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      setEditingMaterial(null)
                      setMaterialImageData("")
                      setMaterialImageName("")
                      setMaterialImageError("")
                      setMaterialModalOpen(true)
                    }}
                  >
                    + Add Raw Material
                  </button>
                </div>
              </div>

              <div className="panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="table-cell">Raw Material &amp; SKU</th>
                        <th className="table-cell">Material Type</th>
                        <th className="table-cell">Supplier</th>
                        <th className="table-cell">Unit Cost</th>
                        <th className="table-cell">Threshold Status</th>
                        <th className="table-cell">Replenish / Usage</th>
                        <th className="table-cell">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {slicePage(filteredMaterials, materialsPage).map((m) => {
                        const b = stockBadge(m.stock, m.reorder)
                        return (
                          <tr key={m.id} className="hover:bg-[#fff8fc]">
                            <td className="table-cell">
                              <div className="flex items-center gap-3">
                                <img
                                  src={resolveProductImage(m.image)}
                                  alt={m.name}
                                  className="size-10 shrink-0 rounded-lg object-cover"
                                  onError={(e) => {
                                    if (
                                      e.currentTarget.src !==
                                      DEFAULT_PRODUCT_IMAGE
                                    ) {
                                      e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                    }
                                  }}
                                />
                                <div>
                                  <div className="font-bold text-[#4a1936]">
                                    {m.name}
                                  </div>
                                  <div className="text-[11px] text-[#9d5b7f]">
                                    {m.sku} · Audited {m.audited}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="table-cell">
                              <div className="font-semibold text-[#4a1936]">
                                {m.category}
                              </div>
                            </td>
                            <td className="table-cell font-semibold text-[#6b274e]">
                              {m.supplier}
                            </td>
                            <td className="table-cell font-bold text-[#4a1936]">
                              ₱{m.unit_cost.toFixed(2)} / {m.unit}
                            </td>
                            <td className="table-cell">
                              <span className={b.cls}>{b.label}</span>
                            </td>
                            <td className="table-cell">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  className="quantity-button"
                                  title="Record 1 unit used in crafting"
                                  onClick={() => adjustMaterialStock(m, -1)}
                                >
                                  -
                                </button>
                                <span className="min-w-[56px] text-center font-bold text-[#4a1936]">
                                  {m.stock} {m.unit}
                                </span>
                                <button
                                  type="button"
                                  className="quantity-button"
                                  onClick={() => adjustMaterialStock(m, 1)}
                                >
                                  +
                                </button>
                                <button
                                  type="button"
                                  onClick={() => adjustMaterialStock(m, 10)}
                                  className="rounded-lg bg-[#fde7f3] px-2 py-1 text-[10px] font-bold text-[#be185d] hover:bg-[#fbcfe8]"
                                >
                                  +10 Restock
                                </button>
                              </div>
                            </td>
                            <td className="table-cell">
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMaterial(m)
                                    setMaterialImageData("")
                                    setMaterialImageName("")
                                    setMaterialImageError("")
                                    setMaterialModalOpen(true)
                                  }}
                                  className="rounded-lg bg-[#fde7f3] px-2.5 py-1 text-[11px] font-bold text-[#be185d]"
                                >
                                  Edit
                                </button>
                                {isOwnerAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMaterial(m)}
                                    className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-600"
                                  >
                                    Delete
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <GlassPagination
                  currentPage={materialsPage}
                  totalItems={filteredMaterials.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="raw materials"
                  onPageChange={setMaterialsPage}
                />
              </div>
            </div>
          )}

          {/* ================================================================
              4. SUPPLIERS DIRECTORY
              ================================================================ */}
          {active === "Suppliers" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Verified Bead, Clay, Pearl &amp; Packaging Partners (`suppliers` Table)
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Suppliers Directory
                  </h1>
                </div>
                <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
                  <input
                    value={supplierQuery}
                    onChange={(e) => setSupplierQuery(e.target.value)}
                    placeholder="Search supplier, contact, material focus..."
                    className="form-input w-full sm:w-56"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const dateTag = new Date().toISOString().slice(0, 10)
                      triggerCsvDownload(
                        `minilikha-suppliers-directory-${dateTag}.csv`,
                        [
                          "Code",
                          "Supplier Name",
                          "Organization",
                          "Contact Person",
                          "Email",
                          "Phone",
                          "Address",
                          "Platform / Link",
                          "Material Focus",
                          "Payment Terms",
                          "Lead Time (days)",
                          "Status",
                          "Notes",
                        ],
                        filteredSuppliers.map((s) => [
                          s.code,
                          s.name,
                          s.org_name,
                          s.contact_person,
                          s.email,
                          s.phone,
                          s.address,
                          s.platform_link || "",
                          s.material_focus || s.materials_supplied,
                          s.payment_terms || "",
                          s.lead_time_days,
                          s.status,
                          s.notes || "",
                        ]),
                      )
                    }}
                    className="rounded-xl border border-[#f5bfd8] bg-white/85 px-3 py-2 text-xs font-bold text-[#be185d] hover:bg-[#fde7f3]"
                  >
                    Export Suppliers CSV
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      setEditingSupplier(null)
                      setSupplierModalOpen(true)
                    }}
                  >
                    + Add Supplier
                  </button>
                </div>
              </div>

              <div className="panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="table-cell">Code &amp; Supplier</th>
                        <th className="table-cell">Contact &amp; Platform</th>
                        <th className="table-cell">Material Focus</th>
                        <th className="table-cell">Payment Terms</th>
                        <th className="table-cell">Lead Time</th>
                        <th className="table-cell">Status</th>
                        <th className="table-cell">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {slicePage(filteredSuppliers, suppliersPage).map((s) => (
                        <tr key={s.id} className="hover:bg-[#fff8fc]">
                          <td className="table-cell max-w-[210px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-[#fde7f3] px-1.5 py-0.5 text-[10px] font-bold text-[#be185d]">
                                {s.code}
                              </span>
                              <span className="text-[10px] font-semibold text-[#9d5b7f]">
                                {s.org_name}
                              </span>
                            </div>
                            <div className="mt-1 font-bold text-[#4a1936]">
                              {s.name}
                            </div>
                            <div className="text-[11px] leading-snug text-[#9d5b7f]">
                              {s.address || "—"}
                            </div>
                          </td>
                          <td className="table-cell max-w-[200px]">
                            <div className="font-semibold text-[#4a1936]">
                              {s.contact_person || "—"}
                            </div>
                            <div className="text-[11px] leading-snug text-[#9d5b7f] break-words">
                              {s.phone || "—"} · {s.email || "—"}
                            </div>
                            {s.platform_link && (
                              <a
                                href={s.platform_link}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-block break-all text-[11px] font-semibold text-[#be185d] hover:underline"
                              >
                                {s.platform_link}
                              </a>
                            )}
                          </td>
                          <td className="table-cell max-w-[220px]">
                            <div className="font-medium leading-snug text-[#4a1936]">
                              {s.material_focus || s.materials_supplied || "—"}
                            </div>
                            <div className="mt-1 text-[10px] font-bold text-[#ec4899]">
                              {s.linked_materials_count || 0} linked raw
                              material(s)
                            </div>
                          </td>
                          <td className="table-cell max-w-[180px] leading-snug text-[#6b274e]">
                            {s.payment_terms || "—"}
                          </td>
                          <td className="table-cell whitespace-nowrap font-semibold text-[#6b274e]">
                            {s.lead_time_days} days
                          </td>
                          <td className="table-cell whitespace-nowrap">
                            <span
                              className={
                                s.status === "Active"
                                  ? "product-status product-status-in-stock"
                                  : "product-status product-status-low-stock"
                              }
                            >
                              {s.status}
                            </span>
                          </td>
                          <td className="table-cell">
                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                onClick={() => setSelectedSupplier(s)}
                                className="rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-[#4a1936] ring-1 ring-[#f5bfd8] hover:bg-[#fff5fa]"
                              >
                                View Info
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSupplier(s)
                                  setSupplierModalOpen(true)
                                }}
                                className="rounded-lg bg-[#fde7f3] px-2 py-1 text-[11px] font-bold text-[#be185d]"
                              >
                                Edit
                              </button>
                              {isOwnerAdmin && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSupplier(s)}
                                  className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-600"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <GlassPagination
                  currentPage={suppliersPage}
                  totalItems={filteredSuppliers.length}
                  pageSize={ADMIN_PAGE_SIZE}
                  itemLabel="suppliers"
                  onPageChange={setSuppliersPage}
                />
              </div>
            </div>
          )}

          {/* ================================================================
              5. SALES MANAGEMENT (Order & VAT Receipt Processing)
              ================================================================ */}
          {active === "Sales Management" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Order, Customization &amp; 12% VAT Receipt Processing
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Sales Management
                  </h1>
                </div>
                <input
                  value={salesQuery}
                  onChange={(e) => setSalesQuery(e.target.value)}
                  placeholder="Search order #, customer, material, ref #..."
                  className="form-input w-full sm:max-w-xs"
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
                        <th className="table-cell">Customized Items</th>
                        <th className="table-cell">Payment &amp; Ref</th>
                        <th className="table-cell">12% VAT / Total</th>
                        <th className="table-cell">Order Status</th>
                        <th className="table-cell">Delivery Progress</th>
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
                              <div className="text-[10px] text-[#9d5b7f]">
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
                          <td className="table-cell max-w-[220px]">
                            <div className="flex items-center gap-2">
                              {order.items[0] && (
                                <img
                                  src={resolveProductImage(
                                    order.items[0].product_image,
                                  )}
                                  alt={order.items[0].product_name}
                                  className="size-9 shrink-0 rounded-lg object-cover"
                                  onError={(e) => {
                                    if (
                                      e.currentTarget.src !==
                                      DEFAULT_PRODUCT_IMAGE
                                    ) {
                                      e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                    }
                                  }}
                                />
                              )}
                              <div className="min-w-0">
                                <div className="line-clamp-2 font-semibold text-[#4a1936]">
                                  {order.items
                                    .map(
                                      (i) => `${i.quantity}× ${i.product_name}`,
                                    )
                                    .join(", ")}
                                </div>
                                <div
                                  className="line-clamp-1 text-[10px] text-[#be185d]"
                                  title={order.items
                                    .map(
                                      (i) =>
                                        i.material_choice || i.product_name,
                                    )
                                    .join(", ")}
                                >
                                  {order.items.reduce(
                                    (s, i) => s + i.quantity,
                                    0,
                                  )}{" "}
                                  pcs ·{" "}
                                  {order.items
                                    .map(
                                      (i) =>
                                        i.material_choice || "Studio Craft",
                                    )
                                    .join(", ")}
                                </div>
                              </div>
                            </div>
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
                          <td className="table-cell">
                            <div className="font-bold text-[#4a1936]">
                              ₱{order.total.toFixed(2)}
                            </div>
                            <div className="text-[10px] font-semibold text-[#be185d]">
                              VAT: ₱{order.vat_amount.toFixed(2)}
                            </div>
                          </td>
                          <td className="table-cell">
                            <span className={orderBadgeClass(order.order_status)}>{order.order_status}</span>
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
                            <select
                              aria-label={`Delivery progress for ${order.order_number}`}
                              value={order.delivery_progress || "Order Placed"}
                              disabled={savingDelivery !== null || savingOrder || ["Cancelled", "Completed"].includes(order.order_status)}
                              onChange={(event) => handleDeliveryChange(order, event.target.value as DeliveryProgress)}
                              className="min-w-44 rounded-full border border-[#f5bfd8] bg-[#fff5fa] px-3 py-2 font-semibold text-[#be185d] outline-none focus:ring-2 focus:ring-pink-400 disabled:opacity-60"
                            >
                              {deliveryStages.filter((stage) => order.shipping_method === "Store pickup"
                                ? !["Picked Up by Courier", "In Transit", "Out for Delivery", "Delivered"].includes(stage)
                                : stage !== "Collected").map((stage) => <option key={stage} value={stage}>{stage}</option>)}
                            </select>
                            {savingDelivery === order.id && <p className="mt-1 text-[10px] text-[#9d5b7f]" role="status">Saving…</p>}
                            {savingDelivery !== order.id && savedDeliveryId === order.id && <p className="mt-1 text-[10px] text-emerald-700" role="status">Saved to database</p>}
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
                                Inspect &amp; Process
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

          {/* ================================================================
              6. TRANSACTION HISTORY (Strictly Read-Only Audit Records)
              ================================================================ */}
          {active === "Transaction History" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    <span className="size-2 animate-pulse rounded-full bg-emerald-500" />
                    Read-Only Verified Order &amp; VAT Audit Log (2023–2026)
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Transaction History
                  </h1>
                </div>
                <input
                  value={txQuery}
                  onChange={(e) => setTxQuery(e.target.value)}
                  placeholder="Search order #, customer, item..."
                  className="form-input w-full sm:max-w-xs"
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
                      Immutable Transaction Ledger
                    </h2>
                  </div>
                  <span className="text-[11px] font-semibold text-[#9d5b7f]">
                    Transactions only (excludes cart activity) · Locked read-only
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
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          {tx.order.items[0] && (
                            <img
                              src={resolveProductImage(
                                tx.order.items[0].product_image,
                              )}
                              alt={tx.order.items[0].product_name}
                              className="size-11 shrink-0 rounded-xl object-cover"
                              onError={(e) => {
                                if (
                                  e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE
                                ) {
                                  e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                }
                              }}
                            />
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                  tx.badge === "SOLD"
                                    ? "bg-[#fde7f3] text-[#be185d]"
                                    : tx.badge === "CANCELLED"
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
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <p className="font-bold text-[#be185d]">
                              ₱
                              {tx.amount.toLocaleString("en-PH", {
                                minimumFractionDigits: 2,
                              })}
                            </p>
                            <p className="text-[11px] text-[#9d5b7f]">
                              {new Date(tx.timestamp).toLocaleDateString()}{" "}
                              {new Date(tx.timestamp).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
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

          {/* ================================================================
              7. CUSTOMERS DIRECTORY (With Branch Context & CSV Export)
              ================================================================ */}
          {active === "Customers" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Registered Customer Accounts (`customers` Table)
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Customers
                  </h1>
                </div>
                <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
                  <input
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder="Search name, email, phone..."
                    className="form-input w-full sm:max-w-xs"
                  />
                  <button
                    type="button"
                    onClick={exportCustomersCsv}
                    className="rounded-xl border border-[#f5bfd8] bg-white/85 px-3.5 py-2 text-xs font-bold text-[#be185d] hover:bg-[#fde7f3]"
                  >
                    Export Customers CSV
                  </button>
                </div>
              </div>

              <div className="panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="table-cell">Account ID</th>
                        <th className="table-cell">Customer</th>
                        <th className="table-cell">Phone &amp; Address</th>
                        <th className="table-cell">Orders</th>
                        <th className="table-cell">Total Spent (incl. VAT)</th>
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
                          <td className="table-cell max-w-[240px]">
                            <div className="font-semibold text-[#4a1936]">
                              {c.phone || "—"}
                            </div>
                            <div className="text-[11px] leading-snug text-[#9d5b7f]">
                              {[c.street, c.barangay, c.city, c.province]
                                .filter(Boolean)
                                .join(", ") || "—"}
                            </div>
                          </td>
                          <td className="table-cell font-bold">
                            {c.order_count}
                          </td>
                          <td className="table-cell font-bold text-[#be185d]">
                            ₱
                            {c.total_spent.toLocaleString("en-PH", {
                              minimumFractionDigits: 2,
                            })}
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

          {/* ================================================================
              8. INVENTORY & PRODUCTION CONTROL (Finished vs Raw Materials)
              ================================================================ */}
          {active === "Inventory" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    <span className="size-2 animate-pulse rounded-full bg-emerald-500" />
                    Separated Finished Goods &amp; Raw Material Stock Control
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Inventory &amp; Crafting Stock
                  </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex rounded-xl border border-white/80 bg-white/75 p-1">
                    <button
                      type="button"
                      onClick={() => setInventoryView("finished")}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                        inventoryView === "finished"
                          ? "bg-[#ec4899] text-white"
                          : "text-[#6b274e]"
                      }`}
                    >
                      Finished Products ({filteredInventoryProducts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setInventoryView("raw")}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                        inventoryView === "raw"
                          ? "bg-[#ec4899] text-white"
                          : "text-[#6b274e]"
                      }`}
                    >
                      Raw Materials ({filteredInventoryMaterials.length})
                    </button>
                  </div>
                  <input
                    value={inventoryQuery}
                    onChange={(e) => setInventoryQuery(e.target.value)}
                    placeholder="Search SKU, item, supplier..."
                    className="form-input w-full sm:max-w-xs"
                  />
                </div>
              </div>

              {inventoryView === "finished" ? (
                <div className="panel overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                        <tr>
                          <th className="table-cell">Finished Item</th>
                          <th className="table-cell">Base Bead Material</th>
                          <th className="table-cell">Min Threshold</th>
                          <th className="table-cell">Threshold Status</th>
                          <th className="table-cell">Stock &amp; Production Run</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#fdf0f7]">
                        {slicePage(
                          filteredInventoryProducts,
                          inventoryPage,
                        ).map((p) => {
                          const isLiveFlash = liveTouchedIds.includes(p.id)
                          const lastDelta = liveProductDeltas[p.id]
                          const b = stockBadge(p.stock, p.reorder_level)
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
                                <div className="flex items-center gap-2.5">
                                  <img
                                    src={resolveProductImage(p.image)}
                                    alt={p.name}
                                    className="size-10 shrink-0 rounded-lg object-cover"
                                    onError={(e) => {
                                      if (
                                        e.currentTarget.src !==
                                        DEFAULT_PRODUCT_IMAGE
                                      ) {
                                        e.currentTarget.src =
                                          DEFAULT_PRODUCT_IMAGE
                                      }
                                    }}
                                  />
                                  <div>
                                    <span>{p.name}</span>{" "}
                                    <span className="text-[11px] font-normal text-[#9d5b7f]">
                                      ({p.sku})
                                    </span>
                                  </div>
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
                              <td className="table-cell">
                                <div className="font-semibold text-[#be185d]">
                                  {p.material_type}
                                </div>
                              </td>
                              <td className="table-cell font-semibold text-[#6b274e]">
                                Min {p.reorder_level} pcs
                              </td>
                              <td className="table-cell">
                                <span className={b.cls}>{b.label}</span>
                              </td>
                              <td className="table-cell">
                                <div className="flex flex-wrap items-center gap-2">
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
                                    className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                                    onClick={() => handleCraftBatch(p, 5)}
                                  >
                                    Craft +5 (Uses Raw Mat)
                                  </button>
                                  <button
                                    type="button"
                                    className="rounded-lg bg-[#fde7f3] px-2.5 py-1 text-[11px] font-bold text-[#be185d]"
                                    onClick={() => adjustStock(p, 10)}
                                  >
                                    +10 Restock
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
                    totalItems={filteredInventoryProducts.length}
                    pageSize={ADMIN_PAGE_SIZE}
                    itemLabel="finished items"
                    onPageChange={setInventoryPage}
                  />
                </div>
              ) : (
                <div className="panel overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                        <tr>
                          <th className="table-cell">Raw Material</th>
                          <th className="table-cell">Supplier</th>
                          <th className="table-cell">Min Threshold</th>
                          <th className="table-cell">Threshold Status</th>
                          <th className="table-cell">Replenish from Supplier</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#fdf0f7]">
                        {slicePage(
                          filteredInventoryMaterials,
                          inventoryPage,
                        ).map((m) => {
                          const b = stockBadge(m.stock, m.reorder)
                          return (
                            <tr key={m.id} className="hover:bg-[#fff8fc]">
                              <td className="table-cell font-bold text-[#4a1936]">
                                <div className="flex items-center gap-2.5">
                                  <img
                                    src={resolveProductImage(m.image)}
                                    alt={m.name}
                                    className="size-10 shrink-0 rounded-lg object-cover"
                                    onError={(e) => {
                                      if (
                                        e.currentTarget.src !==
                                        DEFAULT_PRODUCT_IMAGE
                                      ) {
                                        e.currentTarget.src =
                                          DEFAULT_PRODUCT_IMAGE
                                      }
                                    }}
                                  />
                                  <div>
                                    {m.name}{" "}
                                    <span className="font-normal text-[#9d5b7f]">
                                      ({m.sku})
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td className="table-cell">
                                <div className="font-semibold text-[#be185d]">
                                  {m.supplier}
                                </div>
                              </td>
                              <td className="table-cell font-semibold text-[#6b274e]">
                                Min {m.reorder} {m.unit}
                              </td>
                              <td className="table-cell">
                                <span className={b.cls}>{b.label}</span>
                              </td>
                              <td className="table-cell">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    className="quantity-button"
                                    onClick={() => adjustMaterialStock(m, -1)}
                                  >
                                    -
                                  </button>
                                  <span className="min-w-[60px] text-center font-bold">
                                    {m.stock} {m.unit}
                                  </span>
                                  <button
                                    type="button"
                                    className="quantity-button"
                                    onClick={() => adjustMaterialStock(m, 1)}
                                  >
                                    +
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => adjustMaterialStock(m, 15)}
                                    className="rounded-lg bg-[#fde7f3] px-2.5 py-1 text-[11px] font-bold text-[#be185d]"
                                  >
                                    +15 Supplier Delivery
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
                    totalItems={filteredInventoryMaterials.length}
                    pageSize={ADMIN_PAGE_SIZE}
                    itemLabel="raw materials"
                    onPageChange={setInventoryPage}
                  />
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              9. ANALYTICS, 2023–2026 REPORTS & 5 CSV EXPORTS
              ================================================================ */}
          {active === "Reports" && (
            <div className="reports-page space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Multi-Year Business Insights, 12% VAT &amp; Data Exports (2023–2026)
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Analytics &amp; Official Reports
                  </h1>
                  <p className="mt-0.5 text-xs text-[#9d5b7f]">
                    Period:{" "}
                    <strong>
                      {reportRange === "all"
                        ? "All Years"
                        : reportRange === "30d"
                          ? "Last 30 Days"
                          : reportRange === "custom"
                            ? `${reportStart || "Any start"} to ${reportEnd || "Any end"}`
                            : `Year ${reportRange}`}{reportRange !== "30d" && reportRange !== "custom" && reportMonth !== "all" ? ` · ${new Date(2000, Number(reportMonth) - 1, 1).toLocaleString("en-US", { month: "long" })}` : ""}
                    </strong>
                  </p>
                </div>

                <div className="no-print flex flex-wrap items-end gap-3 rounded-xl border border-white/80 bg-white/75 p-2 backdrop-blur-md">
                  <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b274e]">Year
                    <select value={reportRange} onChange={(event) => { setReportRange(event.target.value); if (["30d", "custom"].includes(event.target.value)) setReportMonth("all") }} className="rounded-lg border border-[#f5bfd8] bg-white px-3 py-2 text-xs text-[#6b274e]">
                      <option value="all">All years</option>
                      {reportYears.map((year) => <option key={year} value={year}>{year}</option>)}
                      <option value="30d">Last 30 days</option>
                      <option value="custom">Custom dates</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b274e]">Month
                    <select value={reportMonth} disabled={reportRange === "30d" || reportRange === "custom"} onChange={(event) => setReportMonth(event.target.value)} className="rounded-lg border border-[#f5bfd8] bg-white px-3 py-2 text-xs text-[#6b274e] disabled:opacity-50">
                      <option value="all">All months</option>
                      {Array.from({ length: 12 }, (_, index) => <option key={index} value={index + 1}>{new Date(2000, index, 1).toLocaleString("en-US", { month: "long" })}</option>)}
                    </select>
                  </label>
                  {reportRange === "custom" && <>
                    <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b274e]">From date<input type="date" value={reportStart} max={reportEnd || undefined} onChange={(event) => setReportStart(event.target.value)} className="rounded-lg border border-[#f5bfd8] bg-white px-3 py-2 text-xs text-[#6b274e]" /></label>
                    <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b274e]">To date<input type="date" value={reportEnd} min={reportStart || undefined} onChange={(event) => setReportEnd(event.target.value)} className="rounded-lg border border-[#f5bfd8] bg-white px-3 py-2 text-xs text-[#6b274e]" /></label>
                  </>}
                </div>
              </div>

              {/* All 5 Downloadable CSV Export Actions + Print PDF */}
              <div className="no-print panel flex flex-wrap items-center justify-between gap-2.5 p-4">
                <span className="text-xs font-bold text-[#4a1936]">
                  Download Matching CSV / Spreadsheet Reports:
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="primary-button py-2 text-xs"
                    onClick={exportSalesVatCsv}
                  >
                    1. Sales &amp; 12% VAT CSV
                  </button>
                  <button
                    type="button"
                    onClick={exportProductsCsv}
                    className="rounded-xl border border-[#f5bfd8] bg-white px-3 py-2 text-xs font-bold text-[#be185d] hover:bg-[#fde7f3]"
                  >
                    2. Products CSV
                  </button>
                  <button
                    type="button"
                    onClick={exportMaterialsSuppliersCsv}
                    className="rounded-xl border border-[#f5bfd8] bg-white px-3 py-2 text-xs font-bold text-[#be185d] hover:bg-[#fde7f3]"
                  >
                    3. Raw Materials &amp; Suppliers CSV
                  </button>
                  <button
                    type="button"
                    onClick={exportCustomersCsv}
                    className="rounded-xl border border-[#f5bfd8] bg-white px-3 py-2 text-xs font-bold text-[#be185d] hover:bg-[#fde7f3]"
                  >
                    4. Customers CSV
                  </button>
                  <button
                    type="button"
                    onClick={exportInventoryValuationCsv}
                    className="rounded-xl border border-[#f5bfd8] bg-white px-3 py-2 text-xs font-bold text-[#be185d] hover:bg-[#fde7f3]"
                  >
                    5. Full Inventory CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="rounded-xl border border-[#4a1936]/20 bg-[#fff5fa] px-3 py-2 text-xs font-bold text-[#4a1936] hover:bg-[#fde7f3]"
                  >
                    Print / PDF
                  </button>
                </div>
              </div>

              {/* 4 Executive Summary KPI Cards */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="panel p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9d5b7f]">
                    Gross Revenue (VAT Inclusive)
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    ₱
                    {reportAnalytics.netRevenue.toLocaleString("en-PH", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-[#be185d]">
                    VATable Sales: ₱
                    {reportAnalytics.vatableSubtotal.toLocaleString("en-PH", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                </div>

                <div className="panel p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9d5b7f]">
                    12% Value-Added Tax (VAT)
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#be185d]">
                    ₱
                    {reportAnalytics.vatCollected.toLocaleString("en-PH", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-[#6b274e]">
                    Shipping Collected: ₱
                    {reportAnalytics.shippingCollected.toLocaleString()}
                  </p>
                </div>

                <div className="panel p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9d5b7f]">
                    Avg Order Value &amp; Volume
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    ₱
                    {reportAnalytics.avgOrderValue.toLocaleString("en-PH", {
                      maximumFractionDigits: 0,
                    })}
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-[#ec4899]">
                    {reportAnalytics.validOrders.length} successful order(s) ·{" "}
                    {reportAnalytics.unitsSold} pcs sold
                  </p>
                </div>

                <div className="panel p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9d5b7f]">
                    Finished + Raw Stock Valuation
                  </p>
                  <p className="mt-2 text-2xl font-bold text-[#4a1936]">
                    ₱
                    {(
                      reportAnalytics.inventoryRetailValue +
                      reportAnalytics.rawMaterialsValue
                    ).toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-[#9d5b7f]">
                    Products ₱
                    {reportAnalytics.inventoryRetailValue.toLocaleString()} · Raw
                    ₱{reportAnalytics.rawMaterialsValue.toLocaleString()}
                  </p>
                </div>
              </div>

              {/* Payment Channel Cards */}
              <div className="grid gap-4 md:grid-cols-3">
                {Object.entries(paymentBreakdown).map(([method, stats]) => {
                  const share = reportAnalytics.netRevenue
                    ? Math.round(
                        (stats.total / reportAnalytics.netRevenue) * 100,
                      )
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
                        ₱
                        {stats.total.toLocaleString("en-PH", {
                          minimumFractionDigits: 2,
                        })}
                      </p>
                      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#fce4f1]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#f472b6] to-[#db2777]"
                          style={{
                            width: `${Math.max(share, stats.count ? 6 : 0)}%`,
                          }}
                        />
                      </div>
                      <p className="mt-2 text-xs font-semibold text-[#ec4899]">
                        {stats.count} order(s) · 12% VAT ₱
                        {stats.vat.toLocaleString("en-PH", {
                          minimumFractionDigits: 2,
                        })}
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
                        {reportRange === "all" && reportMonth === "all"
                          ? "Annual Sales & VAT Growth"
                          : reportRange === "custom" ? "Monthly Sales Revenue Trend (custom dates)" : `Monthly Sales Revenue Trend (${reportRange})`}
                      </h2>
                      <p className="text-[11px] text-[#9d5b7f]">
                        Gross sales &amp; 12% VAT (excluding cancelled orders)
                      </p>
                    </div>
                    <span className="rounded-full bg-[#fff5fa] px-3 py-1 text-[11px] font-bold text-[#be185d]">
                      12% VAT Total: ₱
                      {reportAnalytics.vatCollected.toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>

                  {reportAnalytics.trendSeries.length === 0 ? (
                    <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-[#f5bfd8] bg-[#fff5fa]/60 text-xs text-[#9d5b7f]">
                      No sales recorded in this date range yet.
                    </div>
                  ) : (
                    <div className="flex h-52 items-end gap-2.5 overflow-x-auto rounded-2xl bg-[#fff5fa]/70 px-4 pt-8 pb-3">
                      {reportAnalytics.trendSeries.map((pt) => {
                        const heightPct = Math.max(
                          10,
                          Math.round(
                            (pt.revenue / reportAnalytics.maxTrendRevenue) * 100,
                          ),
                        )
                        return (
                          <div
                            key={pt.label}
                            className="flex h-full min-w-[46px] flex-1 flex-col items-center justify-end gap-1"
                          >
                            <span className="text-[10px] font-bold text-[#be185d]">
                              ₱
                              {pt.revenue.toLocaleString("en-PH", {
                                maximumFractionDigits: 0,
                              })}
                            </span>
                            <div className="flex w-full max-w-[54px] flex-1 items-end">
                              <div
                                title={`${pt.label}: ₱${pt.revenue.toLocaleString()} (VAT ₱${pt.vat.toLocaleString()}, ${pt.orders} orders)`}
                                className="w-full rounded-t-xl bg-gradient-to-t from-[#be185d] via-[#ec4899] to-[#f9a8d4] shadow-md shadow-pink-500/20 transition-all"
                                style={{ height: `${heightPct}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-bold text-[#4a1936]">
                              {pt.label}
                            </span>
                            <span className="text-[9px] text-[#9d5b7f]">
                              {pt.orders} ord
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
                    {reportOrders.length} total order(s) in selected scope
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
                              style={{
                                width: `${Math.max(pct, count ? 6 : 0)}%`,
                              }}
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
                        Top-Selling Customizable Products
                      </h2>
                      <p className="text-[11px] text-[#9d5b7f]">
                        Ranked by item revenue &amp; units sold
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
                                if (
                                  e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE
                                ) {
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
                              ₱
                              {item.revenue.toLocaleString("en-PH", {
                                minimumFractionDigits: 2,
                              })}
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
                      Revenue by Category &amp; Courier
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
                              {c.name}: <strong>{c.count}</strong> (₱
                              {c.total.toLocaleString()})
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

              {/* Detailed Sales & VAT Financial Report Ledger */}
              <div className="panel overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#fce4f1] px-5 py-4">
                  <div>
                    <h2 className="text-sm font-bold text-[#4a1936]">
                      Detailed Sales &amp; 12% VAT Financial Ledger
                    </h2>
                    <p className="text-[11px] text-[#9d5b7f]">
                      Complete order audit log for the selected year/period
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
                        <th className="table-cell">Order #</th>
                        <th className="table-cell">Date</th>
                        <th className="table-cell">Customer</th>
                        <th className="table-cell">Subtotal</th>
                        <th className="table-cell">12% VAT</th>
                        <th className="table-cell">Status</th>
                        <th className="table-cell text-right">Total</th>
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
                              <div className="flex items-center gap-2.5">
                                {o.items[0] && (
                                  <img
                                    src={resolveProductImage(
                                      o.items[0].product_image,
                                    )}
                                    alt={o.items[0].product_name}
                                    className="size-9 shrink-0 rounded-lg object-cover"
                                    onError={(e) => {
                                      if (
                                        e.currentTarget.src !==
                                        DEFAULT_PRODUCT_IMAGE
                                      ) {
                                        e.currentTarget.src =
                                          DEFAULT_PRODUCT_IMAGE
                                      }
                                    }}
                                  />
                                )}
                                <div>
                                  <div className="font-bold text-[#4a1936]">
                                    {o.order_number}
                                  </div>
                                  <div className="text-[10px] font-semibold text-[#be185d]">
                                    {o.items[0]?.product_name || o.org_name}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="table-cell text-[#9d5b7f]">
                              {new Date(o.placed_at).toLocaleDateString()}
                            </td>
                            <td className="table-cell font-semibold text-[#4a1936]">
                              {o.customer_name}
                            </td>
                            <td className="table-cell">
                              ₱{o.subtotal.toFixed(2)}
                            </td>
                            <td className="table-cell font-semibold text-[#be185d]">
                              ₱{o.vat_amount.toFixed(2)}
                            </td>
                            <td className="table-cell">
                              <span className={orderBadgeClass(o.order_status)}>
                                {o.order_status}
                              </span>
                            </td>
                            <td className="table-cell text-right font-bold text-[#4a1936]">
                              ₱
                              {o.total.toLocaleString("en-PH", {
                                minimumFractionDigits: 2,
                              })}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {reportOrders.length > 0 && (
                      <tfoot className="border-t-2 border-[#f5bfd8] bg-[#fff5fa] font-bold text-[#4a1936]">
                        <tr>
                          <td colSpan={4} className="table-cell text-right">
                            Active Totals (excl. Cancelled):
                          </td>
                          <td className="table-cell text-[#be185d]">
                            ₱
                            {reportAnalytics.vatCollected.toLocaleString(
                              "en-PH",
                              { minimumFractionDigits: 2 },
                            )}
                          </td>
                          <td className="table-cell text-right">Gross:</td>
                          <td className="table-cell text-right text-sm text-[#be185d]">
                            ₱
                            {reportAnalytics.netRevenue.toLocaleString("en-PH", {
                              minimumFractionDigits: 2,
                            })}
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

          {/* ================================================================
              10. STAFF ACCOUNTS (Restricted to Studio Owner / Admin Only)
              ================================================================ */}
          {active === "Staff" && isOwnerAdmin && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                    Role-Gated Studio Administration (`staff` Table)
                  </p>
                  <h1 className="text-2xl font-bold text-[#4a1936]">
                    Admin &amp; Studio Staff
                  </h1>
                </div>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => { setEditingStaff(null); setStaffError(""); setShowStaffPassword(false); setInviteOpen(true) }}
                >
                  + Add Staff Member
                </button>
              </div>
              <div className="panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fff5fa] text-[#9d5b7f]">
                      <tr>
                        <th className="table-cell">Name</th>
                        <th className="table-cell">Email</th>
                        <th className="table-cell">Phone &amp; Address</th>
                        <th className="table-cell">Role &amp; Permissions</th>
                        <th className="table-cell">Status</th>
                        <th className="table-cell">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#fdf0f7]">
                      {slicePage(users, usersPage).map((u) => (
                        <tr key={u.id}>
                          <td className="table-cell font-bold text-[#4a1936]">
                            {u.name}
                          </td>
                          <td className="table-cell">{u.email}</td>
                          <td className="table-cell"><div>{u.phone || "—"}</div><div className="mt-1 text-[#9d5b7f]">{[u.street, u.barangay, u.city, u.province, u.postal_code].filter(Boolean).join(", ") || "—"}</div></td>
                          <td className="table-cell">
                            <span className="rounded-full bg-[#fde7f3] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#be185d]">
                              {u.role}
                            </span>
                            <span className="ml-2 text-[11px] text-[#9d5b7f]">
                              {u.role === "admin"
                                ? "Full Owner Access (Staff, Deletes, System Config)"
                                : "Operational Access (Orders, Crafting, Stock, Reports)"}
                            </span>
                          </td>
                          <td className="table-cell">{u.status}</td>
                          <td className="table-cell">
                            {u.role === "staff" && <div className="flex gap-2">
                              <button type="button" onClick={() => { setEditingStaff(u); setStaffError(""); setInviteOpen(true) }} className="rounded-lg bg-[#fde7f3] px-3 py-1.5 font-bold text-[#be185d]">Edit</button>
                              <button type="button" onClick={() => { setStaffError(""); setDeletingStaff(u) }} className="rounded-lg bg-rose-50 px-3 py-1.5 font-bold text-rose-700">Delete</button>
                            </div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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

          {/* ================================================================
              11. SETTINGS (System Settings Tab Restricted to Owner Admin)
              ================================================================ */}
          {active === "Settings" && (
            <div className="mx-auto max-w-4xl space-y-6">
              <div className="relative overflow-hidden rounded-3xl border border-white/40 bg-gradient-to-br from-[#be185d] via-[#db2777] to-[#f472b6] p-6 text-white shadow-[0_18px_44px_rgba(190,24,93,0.28)] sm:p-8">
                <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/15 blur-2xl" />
                <div className="pointer-events-none absolute -bottom-20 left-1/3 size-48 rounded-full bg-white/10 blur-2xl" />
                <p className="relative text-[11px] font-bold uppercase tracking-[0.22em] text-white/85">
                  Portal Control · {isOwnerAdmin ? "Owner Admin" : "Studio Staff"}
                </p>
                <h1 className="relative mt-1 text-2xl font-bold sm:text-3xl">Settings</h1>
                <p className="relative mt-1 text-sm text-white/85">
                  Manage your identity, password credentials, and alerts.
                </p>
                <div className="relative mt-6 flex flex-wrap gap-2">
                  {(isOwnerAdmin
                    ? (["Profile", "System Settings", "Notifications"] as const)
                    : (["Profile", "Notifications"] as const)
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
                        <span
                          className={
                            isActive ? "text-[#f472b6]" : "text-white/70"
                          }
                        >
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
                      placeholder="09171234567"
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

              {settingsTab === "System Settings" && isOwnerAdmin && (
                <div className="panel mx-auto max-w-2xl space-y-5 p-6 sm:p-7">
                  <h2 className="text-base font-bold text-[#4a1936]">
                    Platform &amp; Tax Defaults (Admin Only)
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
                      Standard PH VAT Rate (%)
                      <input
                        type="number"
                        className="form-input h-11"
                        value={12}
                        readOnly
                      />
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
                      </select>
                    </label>
                    <div className="form-label">Shipping rates
                      <p className="mt-1 rounded-xl bg-[#fff5fa] px-3 py-2 text-xs font-semibold text-[#6b274e]">Luzon ₱55 · Visayas ₱85 · Mindanao ₱100</p>
                    </div>
                    <label className="form-label">
                      Default Low-Stock Alert Level (Min 10)
                      <input
                        type="number"
                        min="10"
                        className="form-input h-11"
                        value={Math.max(10, systemSettings.lowStockThreshold)}
                        onChange={(e) =>
                          setSystemSettings((s: typeof systemSettings) => ({
                            ...s,
                            lowStockThreshold: Math.max(
                              10,
                              Number(e.target.value) || 10,
                            ),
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
                        [
                          "newOrders",
                          "New customer orders",
                          "Alert when a customer places a customized order.",
                        ],
                        [
                          "paymentVerification",
                          "Payment verification",
                          "Bank / GCash receipts waiting for review.",
                        ],
                        [
                          "orderCancellations",
                          "Order cancellations",
                          "When a customer cancels with a reason.",
                        ],
                        [
                          "lowStock",
                          "Low stock & raw material alerts",
                          "Products or clay/bead supplies at or below reorder threshold.",
                        ],
                        [
                          "newCustomers",
                          "New customer sign-ups",
                          "When a new customer creates an account.",
                        ],
                        [
                          "weeklyReport",
                          "Weekly VAT & sales summary",
                          "Summary of sales every Monday.",
                        ],
                      ] as const
                    ).map(([key, title, desc]) => {
                      const on = Boolean(
                        notificationSettings[
                          key as keyof typeof notificationSettings
                        ],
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

      {/* ====================================================================
          MODAL 1: Order Receipt Inspection & Processing (With 12% VAT & Branch)
          ==================================================================== */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-[min(94vw,42rem)] overflow-y-auto rounded-2xl border border-white/85 bg-white/90 p-4 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl sm:p-6">
            <div className="flex items-start justify-between border-b border-[#fce4f1] pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#ec4899]">
                  Official Order Receipt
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
                ← Back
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
              <div className="space-y-1 rounded-xl bg-[#fff5fa] p-4 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-[#4a1936]">
                    Customer Details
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
              <p className="mb-2 font-bold text-[#4a1936]">
                Ordered &amp; Customized Items
              </p>
              <div className="space-y-2">
                {selectedOrder.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5">
                      <img
                        src={resolveProductImage(item.product_image)}
                        alt={item.product_name}
                        className="size-10 shrink-0 rounded-lg object-cover"
                        onError={(e) => {
                          if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                            e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                          }
                        }}
                      />
                      <div>
                        <span className="block font-bold text-[#4a1936]">
                          {item.product_name} × {item.quantity}
                        </span>
                        {item.material_choice && (
                          <span className="text-[11px] font-semibold text-[#be185d]">
                            Material: {item.material_choice}
                            {item.size_choice ? ` · ${item.size_choice}` : ""}
                            {item.color_note ? ` · ${item.color_note}` : ""}
                          </span>
                        )}
                      </div>
                    </div>
                    <strong>₱{item.line_total.toFixed(2)}</strong>
                  </div>
                ))}
              </div>
              <div className="mt-3 space-y-1 border-t border-[#fce4f1] pt-3">
                <div className="flex justify-between text-[#9d5b7f]">
                  <span>VATable Subtotal</span>
                  <span>₱{selectedOrder.subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-semibold text-[#be185d]">
                  <span>VAT ({selectedOrder.vat_rate || 12}%)</span>
                  <span>₱{selectedOrder.vat_amount.toFixed(2)}</span>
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
                    ? "Cancelled transactions are permanently locked and cannot be edited."
                    : "Transactions opened from Transaction History are read-only audit records."}
                </p>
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
                    Process Order &amp; Payment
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
                      Verify Payment &amp; Mark Processing
                    </button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="form-label">
                    Order Status
                    <select
                      className="form-input"
                      value={editOrderStatus}
                      disabled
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
                    Studio Notes
                    <input
                      className="form-input"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="Verified payment..."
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

      {/* ====================================================================
          MODAL 2: Add / Edit Finished Product (With Material, Size, Branch, Raw Material Link)
          ==================================================================== */}
      {productModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-[min(94vw,36rem)] overflow-y-auto rounded-2xl border border-white/85 bg-white/92 p-4 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl sm:p-6">
            <h2 className="text-lg font-bold text-[#4a1936]">
              {editingProduct
                ? "Edit Finished Product"
                : "Add Customizable Product to Store"}
            </h2>
            <p className="mt-0.5 text-xs text-[#9d5b7f]">
              Captures bead material specs, dimensions, and linked raw
              material.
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
                    <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#ec4899] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#be185d]">
                      <span>
                        {productImagePreview
                          ? "Change Picture"
                          : "Choose Picture"}
                      </span>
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
                      Or Select Picture from Supabase Storage Bucket:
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
                            className={`h-11 w-11 shrink-0 overflow-hidden rounded-lg border-2 transition ${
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
                    placeholder="ML-CL-017"
                  />
                </label>
              </div>

              <div>
                <label className="form-label">
                  Category
                  <select
                    name="category"
                    className="form-input"
                    defaultValue={editingProduct?.category || "Bracelets"}
                  >
                    {[
                      "Bracelets",
                      "Necklaces",
                      "Charms",
                    ].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="form-label">
                  Made Of (Base Bead Material)
                  <select
                    name="material_type"
                    className="form-input"
                    defaultValue={
                      editingProduct?.material_type ||
                      CUSTOM_MATERIAL_OPTIONS[0].name
                    }
                  >
                    {CUSTOM_MATERIAL_OPTIONS.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name} — {m.subtitle}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-label">
                  Linked Raw Material Supply
                  <select
                    name="raw_material_sku"
                    className="form-input"
                    defaultValue={editingProduct?.raw_material_sku || ""}
                  >
                    <option value="">Auto-match by material type</option>
                    {materials.map((m) => (
                      <option key={m.id} value={m.sku}>
                        {m.sku} · {m.name} ({m.stock} {m.unit})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="form-label">
                  Size / Dimensions
                  <input
                    name="size_dimensions"
                    className="form-input"
                    defaultValue={
                      editingProduct?.size_dimensions || "16.5cm Standard"
                    }
                    placeholder="e.g. 16.5cm Wrist / 42cm Choker"
                  />
                </label>
                <label className="form-label">
                  Color / Design Finish
                  <input
                    name="color_design"
                    className="form-input"
                    defaultValue={
                      editingProduct?.color_design || "Blush Pink & Gold"
                    }
                    placeholder="e.g. Terracotta Sunset & Pearl"
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <label className="form-label">
                  Cost (₱)
                  <input
                    name="cost"
                    type="number"
                    min="0"
                    step="0.01"
                    className="form-input"
                    defaultValue={editingProduct?.cost ?? 85}
                  />
                </label>
                <label className="form-label">
                  Price (₱)
                  <input
                    name="price"
                    type="number"
                    min="1"
                    step="0.01"
                    className="form-input"
                    defaultValue={editingProduct?.price || 195}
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
                <label className="form-label">
                  Min Stock (≥ 10)
                  <input
                    name="reorder_level"
                    type="number"
                    min="10"
                    className="form-input"
                    defaultValue={Math.max(
                      10,
                      editingProduct?.reorder_level ?? 10,
                    )}
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="form-label">
                  Badge (optional)
                  <input
                    name="badge"
                    className="form-input"
                    defaultValue={editingProduct?.badge || "Customizable"}
                  />
                </label>
                <label className="form-label">
                  Description
                  <input
                    name="description"
                    className="form-input"
                    defaultValue={editingProduct?.description || ""}
                    placeholder="Hand-sculpted clay & glass bead craft..."
                  />
                </label>
              </div>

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
                  {savingProduct ? "Saving..." : "Save Finished Product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 3: Add / Edit Raw Material (`materials` Table)
          ==================================================================== */}
      {materialModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-[min(94vw,32rem)] overflow-y-auto rounded-2xl border border-white/85 bg-white/92 p-4 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl sm:p-6">
            <h2 className="text-lg font-bold text-[#4a1936]">
              {editingMaterial ? "Edit Raw Material" : "Add Raw Material Supply"}
            </h2>
            <form onSubmit={handleSaveMaterial} className="mt-4 space-y-3">
              <label className="form-label">
                Material picture
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="form-input"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (!file) return
                    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 8 * 1024 * 1024) {
                      setMaterialImageData("")
                      setMaterialImageName("")
                      setMaterialImageError("Choose a JPG, PNG, WebP or GIF image up to 8 MB.")
                      event.target.value = ""
                      return
                    }
                    setMaterialImageError("")
                    const reader = new FileReader()
                    reader.onload = () => { setMaterialImageData(String(reader.result)); setMaterialImageName(file.name) }
                    reader.onerror = () => setMaterialImageError("Could not read the picture. Please choose it again.")
                    reader.readAsDataURL(file)
                  }}
                />
              </label>
              {(materialImageData || editingMaterial?.image) && <img src={materialImageData || resolveProductImage(editingMaterial?.image)} alt="Material picture preview" className="h-24 w-24 rounded-xl object-cover" />}
              {materialImageError && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{materialImageError}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="form-label">
                  Raw Material Name *
                  <input
                    name="name"
                    className="form-input"
                    defaultValue={editingMaterial?.name || ""}
                    placeholder="e.g. Terracotta Clay Block"
                    required
                  />
                </label>
                <label className="form-label">
                  Material SKU
                  {editingMaterial ? <input name="sku" className="form-input" defaultValue={editingMaterial.sku} required /> : <input className="form-input" value="Assigned automatically" readOnly />}
                </label>
              </div>
              <div>
                <label className="form-label">
                  Material Category (Made Of)
                  <select
                    name="category"
                    className="form-input"
                    defaultValue={editingMaterial?.category || "Glass"}
                  >
                    {rawMaterialCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="form-label">
                Linked Supplier
                <select
                  name="supplier"
                  className="form-input"
                  defaultValue={
                    editingMaterial?.supplier || suppliers[0]?.name || ""
                  }
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid gap-3 sm:grid-cols-4">
                <label className="form-label">
                  Stock Qty
                  <input
                    name="stock"
                    type="number"
                    min="0"
                    className="form-input"
                    defaultValue={editingMaterial?.stock ?? 20}
                    required
                  />
                </label>
                <label className="form-label">
                  Unit
                  <input
                    name="unit"
                    className="form-input"
                    defaultValue={editingMaterial?.unit || "packs"}
                    required
                  />
                </label>
                <label className="form-label">
                  Min Reorder (≥ 10)
                  <input
                    name="reorder"
                    type="number"
                    min="10"
                    className="form-input"
                    defaultValue={Math.max(10, editingMaterial?.reorder ?? 10)}
                    required
                  />
                </label>
                <label className="form-label">
                  Unit Cost (₱)
                  <input
                    name="unit_cost"
                    type="number"
                    min="0"
                    step="0.01"
                    className="form-input"
                    defaultValue={editingMaterial?.unit_cost ?? 120}
                    required
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setMaterialModalOpen(false)
                    setEditingMaterial(null)
                  }}
                  className="rounded-xl border border-[#f5bfd8] px-4 py-2 text-xs font-bold text-[#6b274e]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMaterial}
                  className="primary-button"
                >
                  {savingMaterial ? "Saving..." : "Save Raw Material"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 4: Add / Edit Supplier (Full Fields Matching Sync Schema)
          ==================================================================== */}
      {supplierModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-[min(94vw,36rem)] overflow-y-auto rounded-2xl border border-white/85 bg-white/92 p-4 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl sm:p-6">
            <h2 className="text-lg font-bold text-[#4a1936]">
              {editingSupplier ? "Edit Supplier" : "Add Craft & Bead Supplier"}
            </h2>
            <form onSubmit={handleSaveSupplier} className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="form-label sm:col-span-2">
                  Supplier Company Name *
                  <input
                    name="name"
                    className="form-input"
                    defaultValue={editingSupplier?.name || ""}
                    required
                  />
                </label>
                <label className="form-label">
                  Code
                  <input
                    name="code"
                    className="form-input"
                    defaultValue={editingSupplier?.code || ""}
                    placeholder="SUP-008"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="form-label">
                  Contact Person *
                  <input
                    name="contact_person"
                    className="form-input"
                    defaultValue={editingSupplier?.contact_person || ""}
                    required
                  />
                </label>
                <label className="form-label">
                  Phone Number *
                  <input
                    name="phone"
                    className="form-input"
                    defaultValue={editingSupplier?.phone || ""}
                    placeholder="(0917) 192-2329"
                    required
                  />
                </label>
              </div>
              <div>
                <label className="form-label">
                  Email Address *
                  <input
                    name="email"
                    type="email"
                    className="form-input"
                    defaultValue={editingSupplier?.email || ""}
                    required
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="form-label">
                  Address *
                  <input
                    name="address"
                    className="form-input"
                    defaultValue={editingSupplier?.address || ""}
                    placeholder="704 Sto. Cristo St., San Nicolas, Manila"
                    required
                  />
                </label>
                <label className="form-label">
                  Platform / Link
                  <input
                    name="platform_link"
                    className="form-input"
                    defaultValue={editingSupplier?.platform_link || ""}
                    placeholder="https://www.tintinbazar.com"
                  />
                </label>
              </div>
              <label className="form-label">
                Material Focus *
                <input
                  name="material_focus"
                  className="form-input"
                  defaultValue={
                    editingSupplier?.material_focus ||
                    editingSupplier?.materials_supplied ||
                    ""
                  }
                  placeholder="e.g. Glitter, Keychains, Decorative Accessories, Clay, Glue"
                  required
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="form-label sm:col-span-2">
                  Payment Terms *
                  <input
                    name="payment_terms"
                    className="form-input"
                    defaultValue={
                      editingSupplier?.payment_terms ||
                      "Bank Transfer / GCash / COD"
                    }
                    placeholder="GCash / Bank Transfer / COD"
                    required
                  />
                </label>
                <label className="form-label">
                  Lead Time (Days)
                  <input
                    name="lead_time_days"
                    type="number"
                    min="1"
                    className="form-input"
                    defaultValue={editingSupplier?.lead_time_days ?? 3}
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="form-label">
                  Status
                  <select
                    name="status"
                    className="form-input"
                    defaultValue={editingSupplier?.status || "Active"}
                  >
                    <option value="Active">Active</option>
                    <option value="On Hold">On Hold</option>
                  </select>
                </label>
                <label className="form-label sm:col-span-2">
                  Notes
                  <input
                    name="notes"
                    className="form-input"
                    defaultValue={editingSupplier?.notes || ""}
                    placeholder="Wholesale minimum order & delivery notes..."
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSupplierModalOpen(false)
                    setEditingSupplier(null)
                  }}
                  className="rounded-xl border border-[#f5bfd8] px-4 py-2 text-xs font-bold text-[#6b274e]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSupplier}
                  className="primary-button"
                >
                  {savingSupplier ? "Saving..." : "Save Supplier"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supplier Information Detail Card Modal (Matches Multi-Org Sync Card Layout) */}
      {selectedSupplier && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-[min(94vw,36rem)] overflow-y-auto rounded-3xl border border-white/90 bg-white/95 p-4 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-[#4a1936]">
                  {selectedSupplier.name}
                </h2>
                <p className="mt-0.5 font-mono text-xs font-semibold text-[#be185d]">
                  {selectedSupplier.code || selectedSupplier.id}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[#f5bfd8] bg-[#fff5fa] px-3 py-0.5 text-xs font-bold text-[#be185d]">
                    Bead Charms
                  </span>
                  <span
                    className={
                      selectedSupplier.status === "Active"
                        ? "product-status product-status-in-stock"
                        : "product-status product-status-low-stock"
                    }
                  >
                    {selectedSupplier.status}
                  </span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close supplier details"
                onClick={() => setSelectedSupplier(null)}
                className="rounded-xl bg-[#fff5fa] px-3 py-1.5 text-xs font-bold text-[#6b274e] hover:bg-[#fde7f3]"
              >
                ← Back
              </button>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  Contact Person
                </p>
                <p className="mt-1 text-sm font-semibold text-[#4a1936]">
                  {selectedSupplier.contact_person || "—"}
                </p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">Email</p>
                <p className="mt-1 break-all text-sm font-semibold text-[#4a1936]">
                  {selectedSupplier.email || "—"}
                </p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">Phone</p>
                <p className="mt-1 text-sm font-semibold text-[#4a1936]">
                  {selectedSupplier.phone || "—"}
                </p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  Address
                </p>
                <p className="mt-1 text-sm font-semibold text-[#4a1936]">
                  {selectedSupplier.address || "—"}
                </p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  Platform / Link
                </p>
                {selectedSupplier.platform_link ? (
                  <a
                    href={selectedSupplier.platform_link}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 block truncate text-sm font-semibold text-[#be185d] underline"
                  >
                    {selectedSupplier.platform_link}
                  </a>
                ) : (
                  <p className="mt-1 text-sm font-semibold text-[#4a1936]">—</p>
                )}
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  Material Focus
                </p>
                <p className="mt-1 text-sm font-semibold text-[#4a1936]">
                  {selectedSupplier.material_focus ||
                    selectedSupplier.materials_supplied ||
                    "—"}
                </p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  Payment Terms
                </p>
                <p className="mt-1 text-sm font-semibold text-[#4a1936]">
                  {selectedSupplier.payment_terms || "—"}
                </p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  Lead Time (days)
                </p>
                <p className="mt-1 text-sm font-semibold text-[#4a1936]">
                  {selectedSupplier.lead_time_days}
                </p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  External Source
                </p>
                <p className="mt-1 text-sm font-semibold text-[#4a1936]">bead</p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  External ID
                </p>
                <p className="mt-1 break-all text-xs font-semibold text-[#4a1936]">
                  bead:supplier:{selectedSupplier.id}
                </p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  Last Synced
                </p>
                <p className="mt-1 text-xs font-semibold text-[#4a1936]">
                  {new Date(
                    selectedSupplier.updated_at || selectedSupplier.created_at,
                  ).toLocaleString()}
                </p>
              </div>
              <div className="rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
                <p className="text-[11px] font-semibold text-[#9d5b7f]">
                  Created
                </p>
                <p className="mt-1 text-xs font-semibold text-[#4a1936]">
                  {new Date(selectedSupplier.created_at).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="mt-3 rounded-2xl border border-[#fce4f1] bg-[#fffafd] p-3.5">
              <p className="text-[11px] font-semibold text-[#9d5b7f]">Notes</p>
              <p className="mt-1 text-sm text-[#4a1936]">
                {selectedSupplier.notes || "—"}
              </p>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const s = selectedSupplier
                  setSelectedSupplier(null)
                  setEditingSupplier(s)
                  setSupplierModalOpen(true)
                }}
                className="primary-button"
              >
                Edit Supplier Info
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invite Staff Modal (Owner Admin Only) */}
      {inviteOpen && isOwnerAdmin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-[min(94vw,28rem)] overflow-y-auto rounded-2xl border border-white/85 bg-white/88 p-5 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl sm:p-6">
            <h2 className="text-lg font-bold text-[#4a1936]">
              {editingStaff ? "Edit Staff Account" : "Add Studio Staff Account"}
            </h2>
            <form
              className="mt-4 space-y-3"
              onSubmit={async (e) => {
                e.preventDefault()
                const form = new FormData(e.currentTarget)
                setStaffError("")
                setSavingStaff(true)
                try {
                  const name = String(form.get("name")).trim()
                  const email = String(form.get("email")).trim()
                  const contact = Object.fromEntries(["phone", "street", "barangay", "city", "province", "postal_code"].map((field) => [field, String(form.get(field) || "").trim()]))
                  if (editingStaff) {
                    await api.updateStaff(editingStaff.id, { name, email, status: String(form.get("status")), ...contact })
                  } else await api.createAdminUser({
                    name,
                    email,
                    ...contact,
                    password: String(form.get("password")),
                    role: "staff",
                  })
                  setInviteOpen(false)
                  await loadAll()
                  flash(editingStaff ? "Staff account updated" : "Studio staff account created")
                } catch (err) {
                  setStaffError(err instanceof Error ? err.message : "Could not save staff account")
                  flash(
                    err instanceof Error
                      ? err.message
                      : "Could not add staff account",
                  )
                } finally { setSavingStaff(false) }
              }}
            >
              <label className="form-label">
                Full Name
                <input name="name" className="form-input" defaultValue={editingStaff?.name || ""} required />
              </label>
              <label className="form-label">
                Email
                <input
                  name="email"
                  type="email"
                  defaultValue={editingStaff?.email || ""}
                  className="form-input"
                  required
                />
              </label>
              <label className="form-label">Phone Number<input name="phone" type="tel" autoComplete="tel" className="form-input" defaultValue={editingStaff?.phone || ""} placeholder="09171234567" /></label>
              <label className="form-label">Street / House No.<input name="street" autoComplete="street-address" className="form-input" defaultValue={editingStaff?.street || ""} /></label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="form-label">Barangay<input name="barangay" className="form-input" defaultValue={editingStaff?.barangay || ""} /></label>
                <label className="form-label">City<input name="city" autoComplete="address-level2" className="form-input" defaultValue={editingStaff?.city || ""} /></label>
                <label className="form-label">Province<input name="province" autoComplete="address-level1" className="form-input" defaultValue={editingStaff?.province || ""} /></label>
                <label className="form-label">Postal Code<input name="postal_code" autoComplete="postal-code" className="form-input" defaultValue={editingStaff?.postal_code || ""} /></label>
              </div>
              {editingStaff ? <label className="form-label">Status<select name="status" className="form-input" defaultValue={editingStaff.status}><option>Active</option><option>Inactive</option></select></label> : <div>
                <label className="form-label" htmlFor="staff-temporary-password">Temporary Password</label>
                <div className="relative">
                  <input
                    id="staff-temporary-password"
                    name="password"
                    type={showStaffPassword ? "text" : "password"}
                    className="form-input w-full pr-12"
                    minLength={6}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowStaffPassword((visible) => !visible)}
                    aria-label={showStaffPassword ? "Hide password" : "Show password"}
                    aria-pressed={showStaffPassword}
                    aria-controls="staff-temporary-password"
                    title={showStaffPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-[#9d5b7f] hover:text-[#be185d] focus-visible:outline-2 focus-visible:outline-[#be185d]"
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                      <circle cx="12" cy="12" r="3" />
                      {!showStaffPassword && <path d="m3 3 18 18" />}
                    </svg>
                  </button>
                </div>
              </div>}
              {staffError && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{staffError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="rounded-xl border border-[#f5bfd8] px-4 py-2 text-xs font-bold text-[#6b274e]"
                >
                  Cancel
                </button>
                <button type="submit" className="primary-button" disabled={savingStaff}>
                  {savingStaff ? "Saving…" : editingStaff ? "Save Changes" : "Create Staff Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingStaff && isOwnerAdmin && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 p-4" role="dialog" aria-modal="true" aria-labelledby="delete-staff-title">
        <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
          <h2 id="delete-staff-title" className="text-lg font-bold text-[#4a1936]">Delete staff account?</h2>
          <p className="mt-2 text-sm text-[#6b274e]">{deletingStaff.name} will no longer be able to sign in.</p>
          {staffError && <p role="alert" className="mt-2 text-xs text-rose-700">{staffError}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="rounded-xl border px-4 py-2 text-xs font-bold" disabled={savingStaff} onClick={() => setDeletingStaff(null)}>Cancel</button>
            <button type="button" className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white" disabled={savingStaff} onClick={async () => {
              setSavingStaff(true); setStaffError("")
              try { await api.deleteStaff(deletingStaff.id); setDeletingStaff(null); await loadAll(); flash("Staff account deleted") }
              catch (error) { setStaffError(error instanceof Error ? error.message : "Could not delete staff account") }
              finally { setSavingStaff(false) }
            }}>{savingStaff ? "Deleting…" : "Delete Staff"}</button>
          </div>
        </div>
      </div>}

      {/* Logout Confirmation Modal */}
      {logoutOpen && (
        <div
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/65 p-4"
          role="dialog"
        >
          <div className="max-h-[90dvh] w-full max-w-[min(94vw,28rem)] overflow-y-auto rounded-2xl bg-white p-6 text-center shadow-2xl sm:p-8">
            <img
              alt="Minilikha"
              className="mx-auto h-14 w-40 object-contain"
              src="/assets/32708.png"
            />
            <h2 className="mt-5 text-lg font-bold text-[#4a1936]">
              Are you sure you want to log out?
            </h2>
            <p className="mx-auto mt-3 max-w-sm text-xs leading-5 text-[#9d5b7f]">
              Logging out will end your current MiniLikha{" "}
              {isOwnerAdmin ? "Admin" : "Staff"} session.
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#4a1936]/40 p-4 backdrop-blur-sm"
          role="dialog"
        >
          <div className="max-h-[90dvh] w-full max-w-[min(94vw,32rem)] overflow-y-auto rounded-2xl border border-white/85 bg-white/88 p-5 shadow-[0_24px_64px_rgba(190,24,93,0.22)] backdrop-blur-2xl sm:p-6">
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
                ← Back
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-[#fff5fa] p-3">
                  <p className="font-bold text-[#4a1936]">Contact Details</p>
                  <p className="mt-1">Email: {selectedCustomer.email}</p>
                  <p>Phone: {selectedCustomer.phone || "—"}</p>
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
                  Total Spent (incl. 12% VAT):{" "}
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
