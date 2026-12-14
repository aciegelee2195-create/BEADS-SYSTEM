import { subscribeLiveStream } from "../live-stream.js"
import { PasswordField } from "./PasswordField"
import { ChangeEvent, FormEvent, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"
import {
  DEFAULT_PRODUCT_IMAGE,
  HERO_BUCKET_IMAGE,
  api,
  getLiveStreamUrl,
  getStoredToken,
  resolveProductImage,
} from "../api"
import { GlassPagination } from "./GlassPagination"
import { DeliveryProgress } from "./DeliveryProgress"
import { allocateItemTotals, calculateOrderPricing, SHIPPING_BY_AREA, type ShippingArea } from "../pricing.js"
import { BAG_STORAGE_KEY, readSavedBag, saveBag } from "../bag-storage.js"
import {
  CANONICAL_ORG,
  CUSTOM_MATERIAL_OPTIONS,
  type Order,
  type OrderStatus,
  type PaymentMethod,
  type Product,
  type ShippingMethod,
  type User,
} from "../types"

const PhilippineAddressFields = lazy(() => import("./PhilippineAddressFields"))

type CartLine = {
  key: string
  productId: number
  quantity: number
  materialChoice: string
  priceDelta: number
  sizeChoice: string
  colorNote: string
  snapshot?: Product
}

function readStored<T>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback } catch { return fallback }
}
function checkoutStorageKey(user: User | null) { return `minilikha_checkout_v1_${user?.id ?? "guest"}` }

const shippingOptions: Record<
  Exclude<ShippingMethod, "Store pickup">,
  { fee: number; estimate: string }
> = {
  "SPX Express": { fee: 85, estimate: "2–5 business days" },
  "J&T Express": { fee: 95, estimate: "2–4 business days" },
  "LBC Express": { fee: 120, estimate: "1–3 business days" },
}

const banks = ["BDO", "BPI", "Metrobank", "UnionBank", "Security Bank"]

const categories = [
  "All",
  "Bracelets",
  "Necklaces",
  "Charms",
]

const colorPresets = [
  "Blush Pink & Gold Clasp",
  "Sakura Rose & Ivory",
  "Lavender Cream Pastel",
  "Warm Terracotta Sunset",
  "Mint & Buttercream",
]

const orderTabs: ("All" | OrderStatus)[] = [
  "All",
  "Pending",
  "Processing",
  "Shipped",
  "Completed",
  "Cancelled",
]

const cancellationReasons = [
  "Need to change delivery address or phone number",
  "Want to change payment method",
  "Want to modify items or material customization",
  "Ordered by mistake / duplicate order",
  "Changed my mind",
  "Other reason",
]

function getSizeChoicesForCategory(category: string, fallback: string): string[] {
  if (category === "Necklaces") {
    return ["38cm Choker", "42cm Standard", "46cm Relaxed"]
  }
  if (category === "Bracelets") {
    return ["15cm Petite", "16.5cm Standard", "18cm Relaxed"]
  }
  if (category === "Charms") {
    return ["3.5cm Gold Clasp", "4.5cm Keyring Clasp", "Phone Strap Loop"]
  }
  return Array.from(new Set([fallback || "Standard Studio Pack", "Gift Box Upgrade"]))
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? "brand brand--compact" : "brand"}>
      <img src="/assets/brand/minilikha-logo.png" alt="MiniLikha" />
    </div>
  )
}

function Icon({
  name,
  size = 24,
}: {
  name:
    | "search"
    | "bag"
    | "user"
    | "menu"
    | "close"
    | "plus"
    | "minus"
    | "arrow"
  size?: number
}) {
  const props = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    className: "icon",
    "aria-hidden": true as const,
  }
  return (
    <svg {...props}>
      {name === "search" && (
        <>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </>
      )}
      {name === "bag" && (
        <>
          <path d="M6 8h12l1 12H5L6 8Z" />
          <path d="M9 8V6a3 3 0 0 1 6 0v2" />
        </>
      )}
      {name === "user" && (
        <>
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 19.5c1.5-3.2 4-4.5 7-4.5s5.5 1.3 7 4.5" />
        </>
      )}
      {name === "menu" && <path d="M4 7h16M4 12h16M4 17h16" />}
      {name === "close" && <path d="M6 6l12 12M18 6 6 18" />}
      {name === "plus" && <path d="M12 5v14M5 12h14" />}
      {name === "minus" && <path d="M5 12h14" />}
      {name === "arrow" && <path d="M5 12h14m-5-5 5 5-5 5" />}
    </svg>
  )
}

function normalizeStatusLabel(status: string | OrderStatus): OrderStatus {
  const s = String(status || "").trim().toLowerCase()
  if (s === "processing") return "Processing"
  if (s === "shipped") return "Shipped"
  if (s === "completed") return "Completed"
  if (s === "cancelled" || s === "canceled") return "Cancelled"
  return "Pending"
}

function isOrderCancellable(status: string | OrderStatus): boolean {
  const normalized = normalizeStatusLabel(status)
  return normalized === "Pending" || normalized === "Processing"
}

function statusPillClass(status: string | OrderStatus) {
  switch (normalizeStatusLabel(status)) {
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

export function Storefront({
  user,
  onAuthSuccess,
  onSignOut,
}: {
  user: User | null
  onAuthSuccess: (user: User, token: string) => void
  onSignOut: () => void
}) {
  const [products, setProducts] = useState<Product[]>([])
  const [loadingProducts, setLoadingProducts] = useState(true)
  const [myOrders, setMyOrders] = useState<Order[]>([])
  const [ordersOpen, setOrdersOpen] = useState(false)
  const [orderTab, setOrderTab] = useState<"All" | OrderStatus>("All")

  const [activeCategory, setActiveCategory] = useState("All")
  const [query, setQuery] = useState("")
  const [shopPage, setShopPage] = useState(1)
  const [ordersPage, setOrdersPage] = useState(1)
  const [showSearch, setShowSearch] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [checkoutOpen, setCheckoutOpen] = useState(() => readStored(checkoutStorageKey(user), { open: false }).open === true)
  const [checkoutStep, setCheckoutStep] = useState<"details" | "review">(() => readStored(checkoutStorageKey(user), { step: "details" }).step === "review" ? "review" : "details")
  const [submittingOrder, setSubmittingOrder] = useState(false)
  const [checkoutError, setCheckoutError] = useState("")

  // Product Material Customizer Modal
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(
    null,
  )
  const [selectedMaterial, setSelectedMaterial] = useState<string>(
    CUSTOM_MATERIAL_OPTIONS[0].name,
  )
  const [selectedSize, setSelectedSize] = useState<string>("16.5cm Standard")
  const [selectedColor, setSelectedColor] = useState<string>(colorPresets[0])
  const [customCharmText, setCustomCharmText] = useState<string>("")
  const [customQty, setCustomQty] = useState<number>(1)

  const [checkoutDetails, setCheckoutDetails] = useState(() => ({
    name: user?.name || "",
    street: user?.street || "",
    barangay: user?.barangay || "",
    city: user?.city || "",
    province: user?.province || "",
    postalCode: user?.postal_code || "",
    landmark: user?.landmark || "",
    phone: user?.phone || "",
    org_name: CANONICAL_ORG as string,
    payment: "GCash" as PaymentMethod,
    bank: "BDO",
    paymentReference: "",
    paymentProof: "",
    shipping: "SPX Express" as Exclude<ShippingMethod, "Store pickup">,
    shippingArea: "" as ShippingArea | "",
    ...readStored(checkoutStorageKey(user), { details: {} }).details,
  }))
  const [profileOpen, setProfileOpen] = useState(false)
  const [profilePhoto, setProfilePhoto] = useState("")
  const [savingProfile, setSavingProfile] = useState(false)

  const [receipt, setReceipt] = useState<Order | null>(null)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [receiptRestoreId, setReceiptRestoreId] = useState(() => {
    try { return user ? sessionStorage.getItem(`minilikha_receipt_${user.id}`) : null } catch { return null }
  })
  const [cancellingOrder, setCancellingOrder] = useState<Order | null>(null)
  const [cancelledOrderConfirm, setCancelledOrderConfirm] =
    useState<Order | null>(null)
  const [cancelReasonChoice, setCancelReasonChoice] = useState(
    cancellationReasons[0],
  )
  const [cancelCustomNote, setCancelCustomNote] = useState("")
  const [submittingCancel, setSubmittingCancel] = useState(false)
  const [cancelError, setCancelError] = useState("")
  const [menuOpen, setMenuOpen] = useState(false)
  const [cartLines, setCartLines] = useState<CartLine[]>(() => {
    try { return readSavedBag<CartLine>(localStorage) } catch { return [] }
  })
  const [bagSaveError, setBagSaveError] = useState("")
  const [checkoutSaveError, setCheckoutSaveError] = useState("")
  const draftSaveError = bagSaveError || checkoutSaveError
  const [pendingOrder, setPendingOrder] = useState(() => readStored(checkoutStorageKey(user), { pending: false }).pending === true)
  const [liveConnected, setLiveConnected] = useState(false)
  const [buyerSessionId] = useState(() => {
    const existing = sessionStorage.getItem("minilikha_buyer_session")
    if (existing) return existing
    const created = `buyer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    sessionStorage.setItem("minilikha_buyer_session", created)
    return created
  })
  const [toast, setToast] = useState("")

  useEffect(() => {
    try { saveBag(localStorage, cartLines); setBagSaveError("") }
    catch { setBagSaveError("Your browser could not save your bag. Check browser storage before refreshing.") }
  }, [cartLines])

  useEffect(() => {
    try { localStorage.setItem(checkoutStorageKey(user), JSON.stringify({ details: checkoutDetails, open: checkoutOpen, step: checkoutStep, pending: pendingOrder })); setCheckoutSaveError("") }
    catch { setCheckoutSaveError("Your browser could not save checkout details. Check browser storage before refreshing.") }
  }, [checkoutDetails, checkoutOpen, checkoutStep, pendingOrder, user?.id])

  // Inline auth modal when a guest tries to checkout or view orders
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [authMode, setAuthMode] = useState<"login" | "register" | "reset">(
    "login",
  )
  const [authEmail, setAuthEmail] = useState("")
  const [authPassword, setAuthPassword] = useState("")
  const [authName, setAuthName] = useState("")
  const [authPhone, setAuthPhone] = useState("")
  const [authStreet, setAuthStreet] = useState("")
  const [authBarangay, setAuthBarangay] = useState("")
  const [authCity, setAuthCity] = useState("")
  const [authProvince, setAuthProvince] = useState("")
  const [authPostalCode, setAuthPostalCode] = useState("")
  const [authVerification, setAuthVerification] = useState("")
  const [authError, setAuthError] = useState("")
  const [authSuccess, setAuthSuccess] = useState("")
  const [authLoading, setAuthLoading] = useState(false)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(""), 3000)
  }

  // Aggregated quantity per productId across all customized lines in bag
  const cartQtyByProduct = useMemo(() => {
    const map: Record<number, number> = {}
    for (const line of cartLines) {
      map[line.productId] = (map[line.productId] || 0) + line.quantity
    }
    return map
  }, [cartLines])

  const refreshingRef = useRef(false)
  const backoffUntilRef = useRef(0)

  const refreshProducts = async () => {
    if (refreshingRef.current || Date.now() < backoffUntilRef.current) return
    refreshingRef.current = true
    try {
      const data = await api.getProducts()
      backoffUntilRef.current = 0
      const activeList = data.products.filter((p) => p.status !== "Draft")
      setProducts(activeList)

    } catch {
      backoffUntilRef.current = Date.now() + 20000
    } finally {
      refreshingRef.current = false
      setLoadingProducts(false)
    }
  }

  const refreshMyOrders = async () => {
    if (!user) {
      setMyOrders([])
      return
    }
    try {
      const data = await api.getMyOrders()
      setMyOrders(data.orders)
      if (receiptRestoreId) {
        const restored = data.orders.find((order) => String(order.id) === receiptRestoreId)
        if (restored) { setReceipt(restored); setReceiptOpen(true); setReceiptRestoreId(null) }
      }
      setReceipt((previous) => previous ? data.orders.find((order) => order.id === previous.id) || previous : previous)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!user || !receipt) return
    try {
      const key = `minilikha_receipt_${user.id}`
      if (receiptOpen) sessionStorage.setItem(key, String(receipt.id))
      else sessionStorage.removeItem(key)
    } catch { /* Order history remains available from the database. */ }
  }, [user?.id, receipt?.id, receiptOpen])

  const refreshMyOrdersRef = useRef(refreshMyOrders)
  refreshMyOrdersRef.current = refreshMyOrders

  useEffect(() => {
    refreshProducts()
    const onFocus = () => {
      backoffUntilRef.current = 0
      refreshProducts()
    }
    window.addEventListener("focus", onFocus)

    const stopLiveStream = subscribeLiveStream(getLiveStreamUrl(), {
    onOpen: () => {
      backoffUntilRef.current = 0
      setLiveConnected(true)
      refreshProducts()
      refreshMyOrdersRef.current()
    },
    onMessage: (message) => {
      setLiveConnected(true)
      refreshProducts()
      try {
        const event = JSON.parse(message.data)
        if (event.type === "stock_update" && event.event?.type !== "buying") refreshMyOrdersRef.current()
      } catch { /* Periodic order refresh remains available if an event is malformed. */ }
    },
    onError: () => {
      setLiveConnected(false)
    },
    })

    const timer = window.setInterval(() => {
      if (!document.hidden) refreshProducts()
    }, 25000)
    return () => {
      stopLiveStream()
      window.removeEventListener("focus", onFocus)
      window.clearInterval(timer)
    }
  }, [])

  // Sync active customer bag / checkout items to live stock monitor
  useEffect(() => {
    api
      .syncActiveCart({
        sessionId: buyerSessionId,
        buyerName: user?.name || "Customer",
        stage: checkoutOpen ? "checkout" : "bag",
        items: cartQtyByProduct,
      })
      .catch(() => {})
  }, [cartQtyByProduct, checkoutOpen, user?.name, buyerSessionId])

  useEffect(() => {
    const clearHold = () => {
      navigator.sendBeacon?.(
        "/api/stock/cart-sync",
        new Blob(
          [
            JSON.stringify({
              sessionId: buyerSessionId,
              buyerName: user?.name || "Customer",
              stage: "idle",
              items: {},
            }),
          ],
          { type: "application/json" },
        ),
      )
    }
    window.addEventListener("beforeunload", clearHold)
    return () => window.removeEventListener("beforeunload", clearHold)
  }, [buyerSessionId, user?.name])

  const categoryList = useMemo(() => {
    const extra = Array.from(
      new Set(
        products
          .map((p) => p.category)
          .filter((c) => c && !categories.includes(c)),
      ),
    )
    return [...categories, ...extra]
  }, [products])

  useEffect(() => {
    refreshMyOrders()
    if (user) {
      setCheckoutDetails((prev) => ({
        ...prev,
        name: prev.name || user.name,
        street: prev.street || user.street,
        barangay: prev.barangay || user.barangay,
        city: prev.city || user.city,
        province: prev.province || user.province,
        postalCode: prev.postalCode || user.postal_code,
        landmark: prev.landmark || user.landmark,
        phone: prev.phone || user.phone,
      }))
    }
  }, [user])

  useEffect(() => {
    if (!user) return
    const refresh = () => { if (!document.hidden) refreshMyOrders() }
    const timer = window.setInterval(refresh, 15000)
    window.addEventListener("focus", refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [user?.id])

  const visibleProducts = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return products.filter(
      (product) =>
        (activeCategory === "All" || product.category === activeCategory) &&
        (!normalized ||
          product.name.toLowerCase().includes(normalized) ||
          product.category.toLowerCase().includes(normalized) ||
          (product.material_type || "").toLowerCase().includes(normalized) ||
          (product.description || "").toLowerCase().includes(normalized)),
    )
  }, [products, activeCategory, query])

  const SHOP_PAGE_SIZE = 6
  useEffect(() => {
    setShopPage(1)
  }, [activeCategory, query])

  const paginatedProducts = useMemo(() => {
    const totalPages = Math.max(
      1,
      Math.ceil(visibleProducts.length / SHOP_PAGE_SIZE),
    )
    const safe = Math.min(shopPage, totalPages)
    const start = (safe - 1) * SHOP_PAGE_SIZE
    return visibleProducts.slice(start, start + SHOP_PAGE_SIZE)
  }, [visibleProducts, shopPage])

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  )

  const resolvedCartLines = useMemo(
    () =>
      cartLines
        .map((line) => {
          const currentProduct = productById.get(line.productId)
          const product = currentProduct || line.snapshot
          if (!product) return null
          const material = CUSTOM_MATERIAL_OPTIONS.find((option) => option.name === line.materialChoice)
          const unitPrice = +(product.price + (material?.priceDelta ?? 0)).toFixed(2)
          const lineTotal = +(unitPrice * line.quantity).toFixed(2)
          return { ...line, product, unitPrice, lineTotal, unavailable: !currentProduct || currentProduct.stock < (cartQtyByProduct[line.productId] || 0) }
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    [cartLines, productById, cartQtyByProduct],
  )

  const itemCount = resolvedCartLines.reduce(
    (sum, line) => sum + line.quantity,
    0,
  )
  const subtotal = +resolvedCartLines
    .reduce((sum, line) => sum + line.lineTotal, 0)
    .toFixed(2)
  const vatAmount = calculateOrderPricing(subtotal, "Luzon").vat
  const cartItemTotals = allocateItemTotals(resolvedCartLines.map((line) => line.lineTotal), vatAmount)
  const pricing = checkoutDetails.shippingArea ? calculateOrderPricing(subtotal, checkoutDetails.shippingArea) : null
  const discountAmount = (pricing || calculateOrderPricing(subtotal, "Luzon")).discount
  const shippingFee = pricing?.shipping ?? 0
  const orderTotal = pricing?.total ?? +(subtotal + vatAmount - discountAmount).toFixed(2)
  const isPickup = false

  const openCustomizer = (product: Product) => {
    const inBag = cartQtyByProduct[product.id] || 0
    if (product.stock - inBag <= 0) {
      showToast(`${product.name} has no remaining stock available`)
      return
    }
    const matchedOption =
      CUSTOM_MATERIAL_OPTIONS.find((m) => m.name === product.material_type) ||
      CUSTOM_MATERIAL_OPTIONS[0]
    const sizeChoices = getSizeChoicesForCategory(
      product.category,
      product.size_dimensions,
    )
    setCustomizingProduct(product)
    setSelectedMaterial(matchedOption.name)
    setSelectedSize(sizeChoices[0] || product.size_dimensions || "Standard")
    setSelectedColor(product.color_design || colorPresets[0])
    setCustomCharmText("")
    setCustomQty(1)
  }

  const handleConfirmCustomizedAdd = (event: FormEvent) => {
    event.preventDefault()
    if (!customizingProduct) return
    const inBag = cartQtyByProduct[customizingProduct.id] || 0
    const remaining = Math.max(0, customizingProduct.stock - inBag)
    if (remaining <= 0) {
      showToast(`Only ${customizingProduct.stock} left in stock`)
      return
    }
    const qtyToAdd = Math.min(Math.max(1, customQty), remaining)
    const matObj =
      CUSTOM_MATERIAL_OPTIONS.find((m) => m.name === selectedMaterial) ||
      CUSTOM_MATERIAL_OPTIONS[0]
    const finalColorNote = customCharmText.trim()
      ? `${selectedColor} (${customCharmText.trim()})`
      : selectedColor
    const lineKey = `${customizingProduct.id}::${matObj.name}::${selectedSize}::${finalColorNote}`

    setCartLines((prev) => {
      const idx = prev.findIndex((l) => l.key === lineKey)
      if (idx >= 0) {
        const copy = [...prev]
        copy[idx] = {
          ...copy[idx],
          quantity: copy[idx].quantity + qtyToAdd,
        }
        return copy
      }
      return [
        ...prev,
        {
          key: lineKey,
          productId: customizingProduct.id,
          quantity: qtyToAdd,
          materialChoice: matObj.name,
          priceDelta: matObj.priceDelta,
          sizeChoice: selectedSize,
          colorNote: finalColorNote,
          snapshot: customizingProduct,
        },
      ]
    })

    if (customizingProduct.org_name) {
      setCheckoutDetails((prev) => ({
        ...prev,
        org_name: customizingProduct.org_name,
      }))
    }
    showToast(
      `Added ${qtyToAdd}× ${customizingProduct.name} (${matObj.name}) to bag`,
    )
    setCustomizingProduct(null)
  }

  const changeLineQuantity = (lineKey: string, delta: number) => {
    setCartLines((prev) => {
      const target = prev.find((l) => l.key === lineKey)
      if (!target) return prev
      const prod = productById.get(target.productId)
      const otherLinesQty = prev
        .filter((l) => l.productId === target.productId && l.key !== lineKey)
        .reduce((s, l) => s + l.quantity, 0)
      const maxForLine = prod ? Math.max(0, prod.stock - otherLinesQty) : 99
      const nextQty = Math.min(maxForLine, target.quantity + delta)
      if (nextQty <= 0) {
        return prev.filter((l) => l.key !== lineKey)
      }
      return prev.map((l) =>
        l.key === lineKey ? { ...l, quantity: nextQty } : l,
      )
    })
  }

  const handleProofUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      setCheckoutError("Receipt image must be under 2 MB.")
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setCheckoutDetails((prev) => ({
        ...prev,
        paymentProof: String(reader.result || ""),
      }))
      setCheckoutError("")
    }
    reader.readAsDataURL(file)
  }

  const handlePlaceOrder = async () => {
    if (!user) {
      setAuthModalOpen(true)
      return
    }
    if (!checkoutDetails.shippingArea) { setCheckoutError("Select Luzon, Visayas, or Mindanao for your delivery address."); return }
    if (pendingOrder) { setCheckoutError("Check My Orders before placing another order. Your previous submission may have succeeded."); return }
    if (loadingProducts || resolvedCartLines.length !== cartLines.length || resolvedCartLines.some((line) => line.unavailable)) { setCheckoutError("Some items are unavailable or have insufficient stock. Update your bag before ordering."); return }
    setSubmittingOrder(true)
    setCheckoutError("")
    try {
      const latest = await api.getProducts()
      const latestById = new Map(latest.products.map((product) => [product.id, product]))
      const changed = resolvedCartLines.some((line) => {
        const product = latestById.get(line.productId)
        return !product || product.status === "Draft" || product.stock < (cartQtyByProduct[line.productId] || 0) || product.price !== line.product.price
      })
      if (changed) { setProducts(latest.products.filter((product) => product.status !== "Draft")); setCheckoutError("Prices or availability changed. Review your bag before placing the order."); return }
      try {
        localStorage.setItem(checkoutStorageKey(user), JSON.stringify({ details: checkoutDetails, open: true, step: "review", pending: true }))
      } catch { setCheckoutError("Checkout could not be saved in this browser. Free storage space and try again."); return }
      setPendingOrder(true)
      const shippingAddress = isPickup
        ? "MiniLikha Studio Pickup"
        : [
            checkoutDetails.street,
            checkoutDetails.barangay,
            checkoutDetails.city,
            checkoutDetails.province,
            checkoutDetails.postalCode,
          ]
            .filter(Boolean)
            .join(", ")

      const { order } = await api.placeOrder({
        sessionId: buyerSessionId,
        org_name: checkoutDetails.org_name,
        items: resolvedCartLines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          material_choice: line.materialChoice,
          size_choice: line.sizeChoice,
          color_note: line.colorNote,
          price_delta: line.priceDelta,
        })),
        customer_name: checkoutDetails.name,
        customer_phone: checkoutDetails.phone,
        shipping_method: checkoutDetails.shipping,
        shipping_area: checkoutDetails.shippingArea,
        shipping_address: shippingAddress,
        delivery_notes: checkoutDetails.landmark,
        address_parts: {
          street: checkoutDetails.street,
          barangay: checkoutDetails.barangay,
          city: checkoutDetails.city,
          province: checkoutDetails.province,
          postalCode: checkoutDetails.postalCode,
          landmark: checkoutDetails.landmark,
        },
        payment_method: checkoutDetails.payment,
        bank_name:
          checkoutDetails.payment === "Bank transfer"
            ? checkoutDetails.bank
            : "",
        payment_reference: checkoutDetails.paymentReference,
        payment_proof: checkoutDetails.paymentProof,
      })

      try { sessionStorage.setItem(`minilikha_receipt_${user.id}`, String(order.id)) } catch { /* The order is still saved in My Orders. */ }
      localStorage.removeItem(BAG_STORAGE_KEY)
      localStorage.removeItem(checkoutStorageKey(user))
      setPendingOrder(false)
      setReceipt(order)
      setReceiptOpen(true)
      setCartLines([])
      setCheckoutOpen(false)
      setCheckoutStep("details")
      setCheckoutDetails((prev) => ({
        ...prev,
        paymentReference: "",
        paymentProof: "",
      }))
      await Promise.all([refreshMyOrders(), refreshProducts()])
      showToast(
        `Order placed! Tracking #: ${order.tracking_number} · Receipt ready.`,
      )
    } catch (err) {
      setCheckoutError(
        err instanceof Error ? err.message : "Failed to place order.",
      )
    } finally {
      setSubmittingOrder(false)
    }
  }

  const openCancelModal = (order: Order) => {
    setCancellingOrder(order)
    setCancelReasonChoice(cancellationReasons[0])
    setCancelCustomNote("")
    setCancelError("")
  }

  const handleConfirmCancelOrder = async (event: FormEvent) => {
    event.preventDefault()
    if (!cancellingOrder) return
    const extra = cancelCustomNote.trim()
    if (cancelReasonChoice === "Other reason" && !extra) {
      setCancelError("Please specify your reason for cancelling.")
      return
    }
    const finalReason =
      cancelReasonChoice === "Other reason"
        ? extra
        : extra
          ? `${cancelReasonChoice} — ${extra}`
          : cancelReasonChoice

    setSubmittingCancel(true)
    setCancelError("")
    try {
      const { order: updated } = await api.cancelOrder(
        cancellingOrder.id,
        finalReason,
      )
      setMyOrders((prev) =>
        prev.map((o) => (o.id === updated.id ? updated : o)),
      )
      if (receipt && receipt.id === updated.id) {
        setReceipt(updated)
      }
      setCancellingOrder(null)
      setCancelledOrderConfirm(updated)
      await Promise.all([refreshMyOrders(), refreshProducts()])
      showToast(
        `Order ${updated.order_number} cancelled. Stock has been restored.`,
      )
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : "Failed to cancel order.",
      )
    } finally {
      setSubmittingCancel(false)
    }
  }

  const handleInlineAuth = async (event: FormEvent) => {
    event.preventDefault()
    setAuthError("")
    setAuthSuccess("")
    setAuthLoading(true)
    try {
      if (authMode === "login") {
        const res = await api.login(authEmail, authPassword)
        if (res.user.role !== "customer") {
          throw new Error(
            "Admin and staff accounts must sign in on the Admin Portal (/admin).",
          )
        }
        onAuthSuccess(res.user, res.token)
        setAuthModalOpen(false)
        showToast("Signed in! Your orders will be saved to your account.")
      } else if (authMode === "register") {
        const res = await api.register({
          name: authName,
          email: authEmail,
          password: authPassword,
          phone: authPhone,
          street: authStreet,
          barangay: authBarangay,
          city: authCity,
          province: authProvince,
          postal_code: authPostalCode,
        })
        onAuthSuccess(res.user, res.token)
        setAuthModalOpen(false)
        showToast("Account created! You are now signed in.")
      } else {
        const res = await api.resetPassword({
          email: authEmail,
          verification: authVerification,
          newPassword: authPassword,
          scope: "customer",
        })
        setAuthSuccess(res.message)
        setAuthVerification("")
        setAuthMode("login")
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed")
    } finally {
      setAuthLoading(false)
    }
  }

  const filteredOrders = useMemo(() => {
    if (orderTab === "All") return myOrders
    return myOrders.filter(
      (o) => normalizeStatusLabel(o.order_status) === orderTab,
    )
  }, [myOrders, orderTab])

  const ORDERS_PAGE_SIZE = 4
  useEffect(() => {
    setOrdersPage(1)
  }, [orderTab])

  const paginatedMyOrders = useMemo(() => {
    const totalPages = Math.max(
      1,
      Math.ceil(filteredOrders.length / ORDERS_PAGE_SIZE),
    )
    const safe = Math.min(ordersPage, totalPages)
    const start = (safe - 1) * ORDERS_PAGE_SIZE
    return filteredOrders.slice(start, start + ORDERS_PAGE_SIZE)
  }, [filteredOrders, ordersPage])

  const initials = (user?.name || "Guest")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()

  const activeMaterialOption =
    CUSTOM_MATERIAL_OPTIONS.find((m) => m.name === selectedMaterial) ||
    CUSTOM_MATERIAL_OPTIONS[0]

  return (
    <div className="store-page">
      <div className="announcement">
        Handmade Custom Beadwork (Plastic &amp; Acrylic · Glass · Wood · Natural &amp; Organic: Coconut Shell, Seeds, Bamboo &amp; Pearls) · 5% off orders of ₱1,000 or more
      </div>
      <header className="site-header">
        <button
          className="icon-button mobile-menu-button"
          type="button"
          aria-label="Open menu"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <Icon name={menuOpen ? "close" : "menu"} />
        </button>
        <a className="header-brand" href="#top" aria-label="MiniLikha home">
          <Brand compact />
        </a>
        <nav
          className={menuOpen ? "nav nav--open" : "nav"}
          aria-label="Main navigation"
        >
          <a href="#shop" onClick={() => setMenuOpen(false)}>
            Shop
          </a>
          <a
            href="#shop"
            onClick={() => {
              setActiveCategory("All")
              setMenuOpen(false)
            }}
          >
            Products
          </a>
          <a href="#faq" onClick={() => setMenuOpen(false)}>
            FAQs
          </a>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false)
              if (!user) {
                setAuthModalOpen(true)
              } else {
                refreshMyOrders()
                setOrdersOpen(true)
              }
            }}
          >
            My Orders{myOrders.length ? ` (${myOrders.length})` : ""}
          </button>
          <button type="button" onClick={onSignOut}>
            {user ? "Sign out" : "Sign in"}
          </button>
        </nav>
        <div className="header-actions">
          <button
            className="icon-button"
            type="button"
            aria-label="Search"
            onClick={() => setShowSearch(!showSearch)}
          >
            <Icon name="search" />
          </button>
          <button
            className="icon-button account-button"
            type="button"
            aria-label="Account"
            onClick={() => setAccountOpen(true)}
          >
            <Icon name="user" />
          </button>
          <button
            className="icon-button cart-button"
            type="button"
            aria-label={`Shopping bag with ${itemCount} items`}
            onClick={() => setCartOpen(true)}
          >
            <Icon name="bag" />
            {itemCount > 0 && <span>{itemCount}</span>}
          </button>
        </div>
        {showSearch && (
          <div className="search-panel">
            <Icon name="search" size={20} />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search woods, plastic, glass, acrylic, natural organic, metal, recycled..."
              aria-label="Search products"
            />
            <button
              type="button"
              aria-label="Close search"
              onClick={() => setShowSearch(false)}
            >
              <Icon name="close" size={20} />
            </button>
          </div>
        )}
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">Handmade with happy thoughts</p>
            <h1>
              Little beads,
              <br />
              big joy.
            </h1>
            <p className="hero-text">
              handmade custom beadwork and artisan charms-choose your favorite
              glass beads,freshwater pearls,rose quartz and many choices to pick
              from
            </p>
            <a className="primary-button hero-button" href="#shop">
              Customize &amp; shop <Icon name="arrow" size={19} />
            </a>
          </div>
          <div className="hero-image">
            <img
              src={HERO_BUCKET_IMAGE}
              alt="A colorful collection of beads"
              onError={(e) => {
                e.currentTarget.src = "/assets/products/bead-mix.jpg"
              }}
            />
            <div className="hero-sticker">
              <span>custom</span>
              <strong>materials</strong>
            </div>
          </div>
          <svg
            className="hero-squiggle"
            viewBox="0 0 210 70"
            aria-hidden="true"
          >
            <path d="M3 45c25-44 48 22 74-12s44 22 70-5 38 10 60-21" />
          </svg>
        </section>

        <section className="shop-section" id="shop">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Customizable Beadwork Studio</p>
              <h2>Pick your piece &amp; choose what it&apos;s made of</h2>
            </div>
          </div>

          <div
            className="category-tabs"
            role="list"
            aria-label="Product categories"
          >
            {categoryList.map((category) => (
              <button
                className={activeCategory === category ? "active" : ""}
                type="button"
                key={category}
                onClick={() => setActiveCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>

          {loadingProducts ? (
            <div className="empty-results">
              <h3>Loading MiniLikha treasures...</h3>
            </div>
          ) : visibleProducts.length ? (
            <>
              <div className="product-grid">
                {paginatedProducts.map((product) => {
                  const inMyBag = cartQtyByProduct[product.id] || 0
                  const remainingForMe = Math.max(0, product.stock - inMyBag)
                  const othersBuying = Math.max(
                    0,
                    (product.in_carts || 0) - inMyBag,
                  )
                  return (
                    <article className="product-card" key={product.id}>
                      <div className="product-image">
                        <img
                          src={resolveProductImage(product.image)}
                          alt={product.name}
                          onError={(e) => {
                            if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                              e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                            }
                          }}
                        />
                        {product.stock <= 0 ? (
                          <span className="product-badge bg-rose-600 text-white">
                            Sold out
                          </span>
                        ) : remainingForMe <= 0 ? (
                          <span className="product-badge bg-[#be185d] text-white">
                            All {product.stock} in your bag
                          </span>
                        ) : remainingForMe <= Math.max(10, product.reorder_level || 10) ? (
                          <span className="product-badge border-rose-200 bg-rose-50/95 text-rose-600">
                            ● Low stock: {remainingForMe} left!
                          </span>
                        ) : (
                          <span className="product-badge">
                            {product.badge || "Customizable"}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={remainingForMe <= 0}
                          onClick={() => openCustomizer(product)}
                        >
                          <Icon name="plus" size={18} />{" "}
                          {product.stock <= 0
                            ? "Out of stock"
                            : remainingForMe <= 0
                              ? "Max stock in bag"
                              : "Customize & Add"}
                        </button>
                      </div>
                      <div className="product-info">
                        <div>
                          <p className="flex flex-wrap items-center gap-1.5">
                            <span>
                              {product.category} · {remainingForMe} left
                            </span>
                            {inMyBag > 0 && (
                              <span className="rounded-full bg-[#fde7f3] px-2 py-0.5 text-[10px] font-bold text-[#be185d]">
                                {inMyBag} in bag
                              </span>
                            )}
                            {othersBuying > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/90 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
                                {othersBuying} buying now
                              </span>
                            )}
                          </p>
                          <h3>{product.name}</h3>
                          <p className="mt-1 text-[11px] font-medium text-[#9d5b7f]">
                            Made of: <strong className="text-[#6b274e]">{product.material_type}</strong> · {product.size_dimensions}
                          </p>
                        </div>
                        <div className="text-right">
                          <strong>₱{product.price.toFixed(2)}</strong>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
              <GlassPagination
                currentPage={shopPage}
                totalItems={visibleProducts.length}
                pageSize={SHOP_PAGE_SIZE}
                itemLabel="customizable pieces"
                className="glass-pagination-standalone"
                onPageChange={(next) => {
                  setShopPage(next)
                  document
                    .getElementById("shop")
                    ?.scrollIntoView({ behavior: "smooth" })
                }}
              />
            </>
          ) : (
            <div className="empty-results">
              <h3>No tiny treasures found</h3>
              <p>Try another search or product category.</p>
              <button
                className="primary-button"
                type="button"
                onClick={() => {
                  setQuery("")
                  setActiveCategory("All")
                }}
              >
                View all
              </button>
            </div>
          )}
        </section>

        <section className="store-benefits" aria-label="Why shop with MiniLikha">
          <article>
            <strong>Custom bead materials</strong>
            <span>Plastic &amp; Acrylic, Glass, Wood, Coconut Shell, Seeds, Bamboo &amp; Pearls</span>
          </article>
          <article>
            <strong>Order receipts</strong>
            <span>View your receipt and order history anytime</span>
          </article>
          <article>
            <strong>Secure checkout</strong>
            <span>Bank transfer, GCash, and COD options</span>
          </article>
          <article>
            <strong>Auto courier tracking</strong>
            <span>Instant tracking number &amp; live order history</span>
          </article>
        </section>

        <section className="store-guide" id="faq">
          <div>
            <p className="eyebrow">Frequently Asked Questions</p>
            <h2>Frequently Asked Questions</h2>
            <p className="mt-3 text-sm text-[#7c385e]">
              Everything you need to customize &amp; shop MiniLikha handmade
              beadwork with confidence.
            </p>
          </div>
          <div className="faq-list">
            <details open>
              <summary>What types of beads are MiniLikha products made of?</summary>
              <p>
                Every MiniLikha piece can be crafted in{" "}
                <strong>Plastic &amp; Acrylic</strong>, <strong>Glass</strong>{" "}
                (Japanese Miyuki seed &amp; lampwork glass),{" "}
                <strong>Wood</strong> (carved acacia &amp; cocoa wood),{" "}
                <strong>Natural &amp; Organic</strong> (coconut shell, seeds,
                bamboo, freshwater pearls &amp; rose quartz),{" "}
                <strong>Metal</strong>, or <strong>Recycled</strong> sea-glass
                beads.
              </p>
            </details>
            <details>
              <summary>How do I customize my bracelet, necklace, or charm?</summary>
              <p>
                Click “Customize &amp; Add” on any product to choose your bead
                material, size, color palette, and optional custom letter or
                charm note before adding it to your shopping bag.
              </p>
            </details>
            <details>
              <summary>Where can I track my order or view receipts?</summary>
              <p>
                Open “My Orders” in the top menu or inside your Account drawer
                to view your automatic courier tracking number, order status,
                and printable order receipts.
              </p>
            </details>
          </div>
        </section>

        <section className="customer-note">
          <p>“Beading is like a little piece of happiness you can hold in your hands.”</p>
        </section>
      </main>

      <footer id="footer">
        <Brand compact />
        <p>Small things, made with a whole lot of heart.</p>
        <div>
          <a href="#shop">Shop</a>
          <a href="#shop" onClick={() => setActiveCategory("All")}>
            Products
          </a>
          <a href="mailto:hello@minilikha.com">hello@minilikha.com</a>
        </div>
        <small>© 2026 MiniLikha Handmade Beadwork. All rights reserved.</small>
      </footer>

      {/* Product Material Customization Modal */}
      {customizingProduct && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close material customizer"
            onClick={() => setCustomizingProduct(null)}
          />
          <section
            className="checkout-dialog checkout-dialog--wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="customize-modal-title"
          >
            <div className="checkout-heading">
              <div>
                <button
                  type="button"
                  onClick={() => setCustomizingProduct(null)}
                  className="mb-2 inline-flex min-h-0 w-auto items-center gap-1 rounded-full border border-[#f5bfd8] bg-white/80 px-2.5 py-1 text-[11px] font-bold text-[#6b274e] hover:bg-white hover:text-[#be185d]"
                >
                  ← Back
                </button>
                <p className="eyebrow">{customizingProduct.category}</p>
                <h2 id="customize-modal-title">
                  Customize {customizingProduct.name}
                </h2>
              </div>
              <button
                className="icon-button"
                type="button"
                onClick={() => setCustomizingProduct(null)}
              >
                <Icon name="close" />
              </button>
            </div>

            <form onSubmit={handleConfirmCustomizedAdd} className="space-y-3.5">
              <div className="flex items-center gap-3.5 rounded-2xl border border-[#f5bfd8] bg-[#fff5fa] p-3">
                <img
                  src={resolveProductImage(customizingProduct.image)}
                  alt={customizingProduct.name}
                  className="h-16 w-16 rounded-xl object-cover"
                  onError={(e) => {
                    if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                      e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                    }
                  }}
                />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="font-bold text-[#4a1936]">
                    {customizingProduct.category} ·{" "}
                    {Math.max(
                      0,
                      customizingProduct.stock -
                        (cartQtyByProduct[customizingProduct.id] || 0),
                    )}{" "}
                    available
                  </p>
                  <p className="mt-0.5 text-[#7c385e]">
                    {customizingProduct.description ||
                      "Handcrafted to order in your chosen bead material."}
                  </p>
                </div>
              </div>

              <fieldset className="payment-options">
                <legend>1. Made Of — Choose Bead Material *</legend>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {CUSTOM_MATERIAL_OPTIONS.map((opt) => (
                    <label
                      key={opt.name}
                      className={`cursor-pointer rounded-xl border px-2.5 py-2 text-xs transition ${
                        selectedMaterial === opt.name
                          ? "border-[#ec4899] bg-[#fde7f3]/80 font-bold text-[#4a1936]"
                          : "border-[#f5bfd8] bg-white/75 text-[#6b274e]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="custom-material"
                        checked={selectedMaterial === opt.name}
                        onChange={() => setSelectedMaterial(opt.name)}
                      />
                      <span className="min-w-0">
                        <strong className="block text-xs leading-tight">
                          {opt.name}
                        </strong>
                        <small className="block text-[10px] font-normal leading-tight text-[#7c385e]">
                          {opt.subtitle}
                        </small>
                        <small className="text-[10.5px] font-semibold text-[#be185d]">
                          {opt.priceDelta > 0
                            ? `+₱${opt.priceDelta.toFixed(2)} material upgrade`
                            : "Included in base price"}
                        </small>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="checkout-field-row">
                <div>
                  <label htmlFor="custom-size">2. Size / Dimensions</label>
                  <select
                    id="custom-size"
                    value={selectedSize}
                    onChange={(e) => setSelectedSize(e.target.value)}
                  >
                    {getSizeChoicesForCategory(
                      customizingProduct.category,
                      customizingProduct.size_dimensions,
                    ).map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="custom-color">3. Color / Finish</label>
                  <select
                    id="custom-color"
                    value={selectedColor}
                    onChange={(e) => setSelectedColor(e.target.value)}
                  >
                    {Array.from(
                      new Set([
                        customizingProduct.color_design || colorPresets[0],
                        ...colorPresets,
                      ]),
                    ).map((clr) => (
                      <option key={clr} value={clr}>
                        {clr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="checkout-field-row">
                <div>
                  <label htmlFor="custom-charm-note">
                    Letter Bead / Design Note (optional)
                  </label>
                  <input
                    id="custom-charm-note"
                    maxLength={24}
                    value={customCharmText}
                    onChange={(e) => setCustomCharmText(e.target.value)}
                    placeholder="e.g. ANGEL / Gold heart"
                  />
                </div>
                <div>
                  <label htmlFor="custom-qty">Quantity</label>
                  <input
                    id="custom-qty"
                    type="number"
                    min={1}
                    max={Math.max(
                      1,
                      customizingProduct.stock -
                        (cartQtyByProduct[customizingProduct.id] || 0),
                    )}
                    value={customQty}
                    onChange={(e) =>
                      setCustomQty(Math.max(1, Number(e.target.value) || 1))
                    }
                  />
                </div>
              </div>

              <div className="checkout-total">
                <div>
                  <span>
                    Unit Price: ₱
                    {(
                      customizingProduct.price + activeMaterialOption.priceDelta
                    ).toFixed(2)}{" "}
                    × {customQty}
                  </span>
                </div>
                <strong>
                  ₱
                  {(
                    (customizingProduct.price +
                      activeMaterialOption.priceDelta) *
                    customQty
                  ).toFixed(2)}
                </strong>
              </div>

              <button className="primary-button w-full py-3" type="submit">
                Add Customized Piece to Bag
              </button>
            </form>
          </section>
        </>
      )}

      {/* Shopping Bag Drawer */}
      {cartOpen && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close cart"
            onClick={() => setCartOpen(false)}
          />
          <aside className="cart-drawer" aria-label="Shopping bag">
            <div className="cart-heading">
              <div>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  className="mb-2 inline-flex min-h-0 w-auto items-center gap-1 rounded-full border border-[#f5bfd8] bg-white/80 px-2.5 py-1 text-[11px] font-bold text-[#6b274e] hover:bg-white hover:text-[#be185d]"
                >
                  ← Back
                </button>
                <p className="eyebrow">Your customized picks</p>
                <h2>Shopping bag</h2>
              {pendingOrder && <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">A previous order submission may have succeeded. Check My Orders before trying again.</p>}
              </div>
              <button
                className="icon-button"
                type="button"
                onClick={() => setCartOpen(false)}
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="flex items-center gap-2 border-b border-[#f8cce0]/60 bg-[#fff5fa]/80 px-7 py-2 text-[11px] font-semibold text-[#be185d]">
              <span
                className={`size-2 rounded-full ${
                  liveConnected ? "animate-pulse bg-emerald-500" : "bg-[#ec4899]"
                }`}
              />
              <span>
                Live Stock Monitor active — finished &amp; raw materials tracked live
              </span>
            </div>
            {resolvedCartLines.length ? (
              <>
                <div className="cart-items">
                  {resolvedCartLines.map((line, lineIndex) => {
                    const totalProdInBag =
                      cartQtyByProduct[line.productId] || line.quantity
                    const remainingAfterBag = Math.max(
                      0,
                      line.product.stock - totalProdInBag,
                    )
                    return (
                      <div className="cart-item" key={line.key}>
                        <img
                          src={resolveProductImage(line.product.image)}
                          alt=""
                          onError={(e) => {
                            if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                              e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                            }
                          }}
                        />
                        <div>
                          <h3>{line.product.name}</h3>
                          {line.unavailable && <p className="text-rose-700" role="status">Unavailable or insufficient stock. Adjust or remove this item before ordering.</p>}
                          <p className="text-[11px] font-bold text-[#be185d]">
                            Material: {line.materialChoice}
                          </p>
                          <p className="text-[11px] text-[#7c385e]">
                            {line.sizeChoice} · {line.colorNote}
                          </p>
                          <p>
                            {line.quantity} item(s) ·{" "}
                            <span className="font-semibold text-[#be185d]">
                              {remainingAfterBag} left after bag
                            </span>
                          </p>
                          <div className="quantity">
                            <button
                              type="button"
                              aria-label={`Remove one ${line.product.name}`}
                              onClick={() => changeLineQuantity(line.key, -1)}
                            >
                              <Icon name="minus" size={15} />
                            </button>
                            <span>{line.quantity}</span>
                            <button
                              type="button"
                              disabled={remainingAfterBag <= 0}
                              aria-label={`Add one ${line.product.name}`}
                              onClick={() => changeLineQuantity(line.key, 1)}
                            >
                              <Icon name="plus" size={15} />
                            </button>
                          </div>
                        </div>
                        <strong>₱{cartItemTotals[lineIndex].toFixed(2)}</strong>
                      </div>
                    )
                  })}
                </div>
                <div className="cart-summary">
                  {draftSaveError && <p role="alert" className="text-rose-700">{draftSaveError}</p>}
                  <div>
                    <span>Items</span>
                    <strong>₱{(subtotal + vatAmount).toFixed(2)}</strong>
                  </div>
                  {discountAmount > 0 && <div><span>5% discount</span><strong>−₱{discountAmount.toFixed(2)}</strong></div>}
                  <div className="mt-1 border-t border-[#f8cce0] pt-2">
                    <span>Total (excl. shipping)</span>
                    <strong>₱{(subtotal + vatAmount - discountAmount).toFixed(2)}</strong>
                  </div>
                  <p>Shipping is calculated by delivery area at checkout. Orders of ₱1,000 or more receive 5% off items.</p>
                  {pendingOrder && <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                    <p>Check My Orders to avoid placing a duplicate. If your order was placed, remove these items from your bag.</p>
                    <button type="button" className="font-bold underline" onClick={() => { setCartOpen(false); setOrdersOpen(true); refreshMyOrders() }}>Check My Orders</button>
                    <button type="button" className="block font-bold underline" onClick={() => { setPendingOrder(false); setCheckoutError("") }}>I checked My Orders; allow another attempt</button>
                  </div>}
                  <button
                    className="primary-button"
                    type="button"
                    disabled={loadingProducts || resolvedCartLines.length !== cartLines.length || resolvedCartLines.some((line) => line.unavailable)}
                    onClick={() => {
                      setCartOpen(false)
                      if (!user) {
                        setAuthModalOpen(true)
                        return
                      }
                      setCheckoutStep("details")
                      setCheckoutError("")
                      setCheckoutOpen(true)
                    }}
                  >
                    {user ? "Continue to checkout" : "Sign in to checkout"}
                  </button>
                </div>
              </>
            ) : (
              <div className="empty-cart">
                <div>
                  <Icon name="bag" size={36} />
                </div>
                <h3>Your bag is waiting</h3>
                <p>Customize a few colorful bead or clay favorites to get started.</p>
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => setCartOpen(false)}
                >
                  Browse the shop
                </button>
              </div>
            )}
          </aside>
        </>
      )}

      {/* Account Drawer */}
      {accountOpen && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close account"
            onClick={() => setAccountOpen(false)}
          />
          <aside className="account-drawer" aria-label="Your account">
            <div className="cart-heading">
              <div>
                <button
                  type="button"
                  onClick={() => setAccountOpen(false)}
                  className="mb-2 inline-flex min-h-0 w-auto items-center gap-1 rounded-full border border-[#f5bfd8] bg-white/80 px-2.5 py-1 text-[11px] font-bold text-[#6b274e] hover:bg-white hover:text-[#be185d]"
                >
                  ← Back
                </button>
                <p className="eyebrow">
                  {user ? "Welcome back" : "Guest session"}
                </p>
                <h2>Your account</h2>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close account"
                onClick={() => setAccountOpen(false)}
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="account-content">
              <div className="account-avatar" aria-hidden="true">
                {user?.avatar ? <img src={user.avatar} alt="" className="h-full w-full rounded-full object-cover" /> : initials}
              </div>
              <h3>{user ? user.name : "Guest Shopper"}</h3>
              <p>
                {user
                  ? user.email
                  : "Sign in to save your order history & order receipts"}
              </p>
              <div className="account-summary">
                <span>Items in bag</span>
                <strong>{itemCount}</strong>
              </div>
              {user && (
                <div className="account-summary">
                  <span>Orders placed</span>
                  <strong>{myOrders.length}</strong>
                </div>
              )}
              {user && (
                <div className="w-full rounded-xl border border-[#f5bfd8] bg-[#fff5fa] p-3 text-left text-xs text-[#4a1936]">
                  <p className="font-bold">Saved Shipping Address</p>
                  <p className="mt-1 text-[#6b274e]">
                    {[
                      user.street,
                      user.barangay,
                      user.city,
                      user.province,
                      user.postal_code,
                    ]
                      .filter(Boolean)
                      .join(", ") || "No saved address yet"}
                  </p>
                  {user.id_number && (
                    <p className="mt-1 text-[11px] text-[#be185d]">
                      ID: {user.id_type} · {user.id_number}
                    </p>
                  )}
                </div>
              )}
              {user ? (
                <>
                  <button
                    className="primary-button"
                    type="button"
                    onClick={() => {
                      setAccountOpen(false)
                      refreshMyOrders()
                      setOrdersOpen(true)
                    }}
                  >
                    My Orders &amp; History
                  </button>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => {
                      setAccountOpen(false)
                      setProfilePhoto("")
                      setProfileOpen(true)
                    }}
                  >
                    Edit Profile &amp; Address
                  </button>
                </>
              ) : (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => {
                    setAccountOpen(false)
                    setAuthModalOpen(true)
                  }}
                >
                  Sign in / Create account
                </button>
              )}
              <button
                className="secondary-button"
                type="button"
                onClick={() => {
                  setAccountOpen(false)
                  setCartOpen(true)
                }}
              >
                View shopping bag
              </button>
              <button
                className="secondary-button"
                type="button"
                onClick={onSignOut}
              >
                {user ? "Sign out" : "Back to login screen"}
              </button>
            </div>
          </aside>
        </>
      )}

      {/* My Purchases Modal */}
      {ordersOpen && user && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close orders"
            onClick={() => setOrdersOpen(false)}
          />
          <section
            className="fixed inset-x-3 top-1/2 z-50 mx-auto max-h-[88dvh] w-[min(calc(100vw-24px),48rem)] -translate-y-1/2 overflow-y-auto rounded-2xl border border-white/85 bg-white/90 p-4 shadow-2xl backdrop-blur-xl sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="my-orders-title"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#fde7f3] pb-4">
              <div>
                <button
                  type="button"
                  onClick={() => setOrdersOpen(false)}
                  className="mb-2 inline-flex items-center gap-1 rounded-full border border-[#f5bfd8] bg-white/85 px-3 py-1 text-xs font-bold text-[#6b274e] hover:bg-white hover:text-[#be185d]"
                >
                  ← Back to Shop
                </button>
                <p className="eyebrow">Account Order History</p>
                <h2
                  id="my-orders-title"
                  className="text-xl font-bold text-[#4a1936] sm:text-2xl"
                >
                  My Purchases
                </h2>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close orders"
                onClick={() => setOrdersOpen(false)}
              >
                <Icon name="close" />
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {orderTabs.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setOrderTab(tab)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    orderTab === tab
                      ? "bg-[#ec4899] text-white"
                      : "bg-[#fff5fa] text-[#6b274e] hover:bg-[#fde7f3]"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="mt-5 space-y-4">
              {filteredOrders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#f5bfd8] bg-[#fff5fa] p-8 text-center">
                  <p className="font-semibold text-[#4a1936]">
                    No orders in this tab yet
                  </p>
                  <p className="mt-1 text-sm text-[#9d5b7f]">
                    Orders you place with Bank transfer, GCash, or COD will
                    appear here.
                  </p>
                </div>
              ) : (
                <>
                  {paginatedMyOrders.map((order) => (
                    <article
                      key={order.id}
                      className="rounded-xl border border-[#fbd9ec] bg-[#fffafd] p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#fde7f3] pb-3">
                        <div>
                          <span className="text-sm font-bold text-[#4a1936]">
                            {order.order_number}
                          </span>
                          <span className="ml-2 text-xs text-[#9d5b7f]">
                            {new Date(order.placed_at).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#fdf0f7] px-2.5 py-1 text-[11px] font-semibold text-[#be185d]">
                            {order.payment_method}
                            {order.bank_name ? ` · ${order.bank_name}` : ""} (
                            {order.payment_status})
                          </span>
                          <span className={statusPillClass(order.order_status)}>
                            {normalizeStatusLabel(order.order_status)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 space-y-2">
                        {order.items.map((item, itemIndex) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-3 text-sm"
                          >
                            <div className="flex items-center gap-3">
                              <img
                                src={resolveProductImage(item.product_image)}
                                alt=""
                                className="h-11 w-11 rounded-lg object-cover"
                                onError={(e) => {
                                  if (
                                    e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE
                                  ) {
                                    e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                  }
                                }}
                              />
                              <div>
                                <p className="font-semibold text-[#4a1936]">
                                  {item.product_name}
                                </p>
                                {item.material_choice && (
                                  <p className="text-[11px] font-semibold text-[#be185d]">
                                    Material: {item.material_choice}
                                    {item.size_choice
                                      ? ` · ${item.size_choice}`
                                      : ""}
                                    {item.color_note
                                      ? ` · ${item.color_note}`
                                      : ""}
                                  </p>
                                )}
                                <p className="text-xs text-[#9d5b7f]">
                                  Quantity: {item.quantity}
                                </p>
                              </div>
                            </div>
                            <strong className="text-[#4a1936]">
                              ₱{allocateItemTotals(order.items.map((entry) => entry.line_total), order.vat_amount)[itemIndex].toFixed(2)}
                            </strong>
                          </div>
                        ))}
                      </div>

                      <DeliveryProgress order={order} />
                      {order.tracking_number && (
                        <p className="mt-3 rounded-lg bg-[#fff5fa] px-3 py-2 text-xs text-[#be185d]">
                          <strong>
                            Auto Tracking # ({order.shipping_method}):
                          </strong>{" "}
                          {order.tracking_number}
                        </p>
                      )}

                      {normalizeStatusLabel(order.order_status) === "Cancelled" && (
                        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/90 px-3 py-2 text-xs text-rose-700">
                          <span
                            className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white"
                            aria-hidden="true"
                          >
                            ✓
                          </span>
                          <div>
                            <p className="font-bold text-rose-800">
                              Order Cancelled Confirmed
                            </p>
                            {order.cancel_reason && (
                              <p className="mt-0.5 text-rose-700">
                                <strong>Reason:</strong> {order.cancel_reason}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#fde7f3] pt-3">
                        <div className="text-xs text-[#7c385e]">
                          <strong className="text-sm text-[#4a1936]">
                            Total: ₱{order.total.toFixed(2)}
                          </strong>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {isOrderCancellable(order.order_status) && (
                            <button
                              type="button"
                              onClick={() => openCancelModal(order)}
                              className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-600 shadow-xs transition hover:bg-rose-100"
                            >
                              Cancel Order
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setReceipt(order)
                              setReceiptOpen(true)
                            }}
                            className="rounded-lg border border-[#ec4899] px-3.5 py-1.5 text-xs font-bold text-[#ec4899] hover:bg-[#fde7f3]"
                          >
                            View Receipt
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                  <GlassPagination
                    currentPage={ordersPage}
                    totalItems={filteredOrders.length}
                    pageSize={ORDERS_PAGE_SIZE}
                    itemLabel="orders"
                    className="rounded-2xl border border-white/85"
                    onPageChange={setOrdersPage}
                  />
                </>
              )}
            </div>
          </section>
        </>
      )}

      {/* Checkout Dialog */}
      {checkoutOpen && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close checkout"
            onClick={() => {
              setCheckoutOpen(false)
              setCheckoutStep("details")
            }}
          />
          <section
            className="checkout-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="checkout-title"
          >
            <div className="checkout-heading">
              <div>
                <button
                  type="button"
                  onClick={() => {
                    if (checkoutStep === "review") {
                      setCheckoutStep("details")
                    } else {
                      setCheckoutOpen(false)
                      setCartOpen(true)
                    }
                  }}
                  className="mb-2 inline-flex min-h-0 w-auto items-center gap-1 rounded-full border border-[#f5bfd8] bg-white/80 px-2.5 py-1 text-[11px] font-bold text-[#6b274e] hover:bg-white hover:text-[#be185d]"
                >
                  ← Back
                </button>
                <p className="eyebrow">
                  {checkoutStep === "details" ? "Almost yours" : "Final check"}
                </p>
                <h2 id="checkout-title">
                  {checkoutStep === "details" ? "Checkout" : "Review order"}
                </h2>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close checkout"
                onClick={() => {
                  setCheckoutOpen(false)
                  setCheckoutStep("details")
                }}
              >
                <Icon name="close" />
              </button>
            </div>
            {draftSaveError && <p role="alert" className="mx-4 mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{draftSaveError}</p>}
            {pendingOrder && <div role="alert" className="mx-4 mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
              <p>Your previous submission may have succeeded. Check My Orders before trying again to avoid a duplicate.</p>
              <button type="button" className="mt-2 font-bold underline" onClick={() => { setCheckoutOpen(false); setOrdersOpen(true); refreshMyOrders() }}>Check My Orders</button>
              <button type="button" className="ml-3 mt-2 font-bold underline" onClick={() => { setPendingOrder(false); setCheckoutError("") }}>I checked My Orders; allow another attempt</button>
            </div>}
            {checkoutStep === "details" ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  if (pendingOrder) { setCheckoutError("Check My Orders before placing another order."); return }
                  setCheckoutError("")
                  setCheckoutStep("review")
                }}
              >
                <div>
                  <label htmlFor="checkout-name">Full name</label>
                  <input
                    id="checkout-name"
                    value={checkoutDetails.name}
                    onChange={(event) =>
                      setCheckoutDetails({
                        ...checkoutDetails,
                        name: event.target.value,
                      })
                    }
                    required
                  />
                </div>

                <fieldset className="payment-options">
                  <legend>Shipping option</legend>
                  {(Object.keys(shippingOptions) as Exclude<ShippingMethod, "Store pickup">[]).map(
                    (method) => (
                      <label key={method}>
                        <input
                          type="radio"
                          name="shipping"
                          value={method}
                          checked={checkoutDetails.shipping === method}
                          onChange={() =>
                            setCheckoutDetails({
                              ...checkoutDetails,
                              shipping: method,
                            })
                          }
                        />
                        <span>
                          <strong>{method}</strong>
                          <small>
                            {shippingOptions[method].estimate}
                            {" · Shipping based on delivery area"}
                          </small>
                        </span>
                      </label>
                    ),
                  )}
                </fieldset>
                {!isPickup && (
                  <>
                    <label htmlFor="checkout-street">Street address</label>
                    <input
                      id="checkout-street"
                      value={checkoutDetails.street}
                      onChange={(event) =>
                        setCheckoutDetails({
                          ...checkoutDetails,
                          street: event.target.value,
                        })
                      }
                      placeholder="House number and street"
                      required
                    />
                    <label htmlFor="checkout-barangay">Barangay</label>
                    <input
                      id="checkout-barangay"
                      value={checkoutDetails.barangay}
                      onChange={(event) =>
                        setCheckoutDetails({
                          ...checkoutDetails,
                          barangay: event.target.value,
                        })
                      }
                      placeholder="e.g. Brgy. San Antonio"
                      required
                    />
                    <label htmlFor="checkout-area">Island group</label>
                    <select id="checkout-area" value={checkoutDetails.shippingArea} required onChange={(event) => setCheckoutDetails({ ...checkoutDetails, shippingArea: event.target.value as ShippingArea | "" })}>
                      <option value="">Select your delivery area</option>
                      {(Object.keys(SHIPPING_BY_AREA) as ShippingArea[]).map((area) => <option key={area} value={area}>{area} — ₱{SHIPPING_BY_AREA[area]}</option>)}
                    </select>
                    <div className="checkout-field-row">
                      <div>
                        <label htmlFor="checkout-city">City</label>
                        <input
                          id="checkout-city"
                          value={checkoutDetails.city}
                          onChange={(event) =>
                            setCheckoutDetails({
                              ...checkoutDetails,
                              city: event.target.value,
                            })
                          }
                          required
                        />
                      </div>
                      <div>
                        <label htmlFor="checkout-province">Province</label>
                        <input
                          id="checkout-province"
                          value={checkoutDetails.province}
                          onChange={(event) =>
                            setCheckoutDetails({
                              ...checkoutDetails,
                              province: event.target.value,
                            })
                          }
                          required
                        />
                      </div>
                    </div>
                    <div className="checkout-field-row">
                      <div>
                        <label htmlFor="checkout-postal">Postal code</label>
                        <input
                          id="checkout-postal"
                          value={checkoutDetails.postalCode}
                          onChange={(event) =>
                            setCheckoutDetails({
                              ...checkoutDetails,
                              postalCode: event.target.value,
                            })
                          }
                          inputMode="numeric"
                          pattern="[0-9]*"
                          required
                        />
                      </div>
                      <div>
                        <label htmlFor="checkout-landmark">
                          Landmark / Notes
                        </label>
                        <input
                          id="checkout-landmark"
                          value={checkoutDetails.landmark}
                          onChange={(event) =>
                            setCheckoutDetails({
                              ...checkoutDetails,
                              landmark: event.target.value,
                            })
                          }
                          placeholder="Near gate / church"
                        />
                      </div>
                    </div>
                  </>
                )}
                <label htmlFor="checkout-phone">Phone number</label>
                <input
                  id="checkout-phone"
                  type="tel"
                  inputMode="numeric"
                  value={checkoutDetails.phone}
                  onChange={(event) =>
                    setCheckoutDetails({
                      ...checkoutDetails,
                      phone: event.target.value.replace(/\D/g, "").slice(0, 11),
                    })
                  }
                  placeholder="09XXXXXXXXX"
                  pattern="[0-9]{11}"
                  minLength={11}
                  maxLength={11}
                  title="Enter exactly 11 numbers"
                  required
                />
                <fieldset className="payment-options">
                  <legend>Payment option</legend>
                  {(
                    [
                      "GCash",
                      "Cash on delivery",
                      "Bank transfer",
                    ] as PaymentMethod[]
                  ).map((method) => (
                    <label key={method}>
                      <input
                        type="radio"
                        name="payment"
                        value={method}
                        checked={checkoutDetails.payment === method}
                        onChange={() =>
                          setCheckoutDetails({
                            ...checkoutDetails,
                            payment: method,
                          })
                        }
                      />
                      <span>{method}</span>
                    </label>
                  ))}
                </fieldset>

                {checkoutDetails.payment === "Bank transfer" && (
                  <div className="space-y-3 rounded-xl border border-[#f5bfd8] bg-[#fff5fa] p-3.5">
                    <p className="text-xs font-semibold text-[#4a1936]">
                      Send payment to MiniLikha Studio ({checkoutDetails.bank}:
                      0042-8190-2219) and enter your reference below so Admin can
                      verify your receipt.
                    </p>
                    <label htmlFor="checkout-bank">Select bank</label>
                    <select
                      id="checkout-bank"
                      value={checkoutDetails.bank}
                      onChange={(event) =>
                        setCheckoutDetails({
                          ...checkoutDetails,
                          bank: event.target.value,
                        })
                      }
                    >
                      {banks.map((bank) => (
                        <option key={bank}>{bank}</option>
                      ))}
                    </select>
                    <label htmlFor="checkout-ref">
                      Bank Reference / Transaction No.
                    </label>
                    <input
                      id="checkout-ref"
                      value={checkoutDetails.paymentReference}
                      onChange={(event) =>
                        setCheckoutDetails({
                          ...checkoutDetails,
                          paymentReference: event.target.value,
                        })
                      }
                      placeholder="e.g. BDO-99482104"
                      required
                    />
                    <label htmlFor="checkout-proof">
                      Upload transfer receipt (optional)
                    </label>
                    <input
                      id="checkout-proof"
                      type="file"
                      accept="image/*"
                      onChange={handleProofUpload}
                    />
                  </div>
                )}

                {checkoutDetails.payment === "GCash" && (
                  <div className="space-y-3 rounded-xl border border-[#f5bfd8] bg-[#fff5fa] p-3.5">
                    <p className="text-xs font-semibold text-[#4a1936]">
                      Send GCash payment to 0917-123-4567 (Angel Lou C.) and
                      enter your reference number for Admin verification.
                    </p>
                    <label htmlFor="checkout-gcash-ref">
                      GCash Reference No.
                    </label>
                    <input
                      id="checkout-gcash-ref"
                      value={checkoutDetails.paymentReference}
                      onChange={(event) =>
                        setCheckoutDetails({
                          ...checkoutDetails,
                          paymentReference: event.target.value,
                        })
                      }
                      placeholder="e.g. 5001928374651"
                      required
                    />
                    <label htmlFor="checkout-gcash-proof">
                      Upload GCash receipt (optional)
                    </label>
                    <input
                      id="checkout-gcash-proof"
                      type="file"
                      accept="image/*"
                      onChange={handleProofUpload}
                    />
                  </div>
                )}

                {checkoutDetails.payment === "Cash on delivery" && (
                  <p className="rounded-xl border border-[#f5bfd8] bg-[#fff5fa] p-3 text-xs font-medium text-[#4a1936]">
                    Cash on Delivery selected. Your order receipt will be sent
                    to MiniLikha Studio to craft, pack, and ship.
                  </p>
                )}

                {checkoutError && (
                  <p className="form-notice text-rose-600" role="alert">
                    {checkoutError}
                  </p>
                )}

                <div className="checkout-total">
                  <div>
                    <span>
                      Items ₱{(subtotal + vatAmount).toFixed(2)}
                    </span>
                    <small>
                      Shipping{" "}
                      {pricing ? `₱${shippingFee.toFixed(2)}` : "Select delivery area"}
                    </small>
                    {discountAmount > 0 && <small>5% discount: −₱{discountAmount.toFixed(2)}</small>}
                  </div>
                  <strong>₱{orderTotal.toFixed(2)}</strong>
                </div>
                <button className="primary-button" type="submit">
                  Review order
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => {
                    setCheckoutOpen(false)
                    setCartOpen(true)
                  }}
                >
                  Back to bag
                </button>
              </form>
            ) : (
              <div className="checkout-review">
                <div className="review-section">
                  <h3>Customized Items</h3>
                  {resolvedCartLines.map((line, lineIndex) => (
                    <div className="review-item" key={line.key}>
                      <span>
                        <strong>{line.product.name}</strong> × {line.quantity}
                        <small className="block text-[11px] text-[#be185d]">
                          Material: {line.materialChoice} · {line.sizeChoice} ·{" "}
                          {line.colorNote}
                        </small>
                      </span>
                      <strong>₱{cartItemTotals[lineIndex].toFixed(2)}</strong>
                    </div>
                  ))}
                </div>
                <div className="review-section">
                  <h3>{isPickup ? "Pickup studio" : "Deliver to"}</h3>
                  <p>{checkoutDetails.name}</p>
                  {isPickup ? (
                    <p>
                      MiniLikha Studio Pickup · Ready in 1–2 business days
                    </p>
                  ) : (
                    <>
                      <p>{checkoutDetails.street}</p>
                      <p>
                        {checkoutDetails.city}, {checkoutDetails.province}{" "}
                        {checkoutDetails.postalCode}
                      </p>
                    </>
                  )}
                  <p>{checkoutDetails.phone}</p>
                </div>
                <div className="review-section">
                  <h3>Payment</h3>
                  <p>
                    {checkoutDetails.payment}
                    {checkoutDetails.payment === "Bank transfer"
                      ? ` · ${checkoutDetails.bank}`
                      : ""}
                    {checkoutDetails.paymentReference
                      ? ` · Ref: ${checkoutDetails.paymentReference}`
                      : ""}
                  </p>
                </div>
                <div className="review-section">
                  <h3>Shipping</h3>
                  <p>{checkoutDetails.shipping}</p>
                  <p>{shippingOptions[checkoutDetails.shipping].estimate}</p>
                </div>
                {checkoutError && (
                  <p className="form-notice text-rose-600" role="alert">
                    {checkoutError}
                  </p>
                )}
                <div className="rounded-xl border border-[#f5bfd8] bg-[#fff5fa] p-3.5 text-xs space-y-1">
                  <div className="flex justify-between text-[#7c385e]">
                    <span>Items</span>
                    <strong>₱{(subtotal + vatAmount).toFixed(2)}</strong>
                  </div>
                  <div className="flex justify-between text-[#7c385e]">
                    <span>5% discount</span>
                    <strong>−₱{discountAmount.toFixed(2)}</strong>
                  </div>
                  <div className="flex justify-between text-[#7c385e]">
                    <span>Shipping ({checkoutDetails.shipping})</span>
                    <strong>
                      {pricing ? `₱${shippingFee.toFixed(2)}` : "Select delivery area"}
                    </strong>
                  </div>
                  <div className="flex justify-between border-t border-[#f5bfd8] pt-2 text-sm font-bold text-[#4a1936]">
                    <span>Total Amount Due</span>
                    <strong>₱{orderTotal.toFixed(2)}</strong>
                  </div>
                </div>
                <button
                  className="primary-button"
                  type="button"
                  disabled={submittingOrder || pendingOrder}
                  onClick={handlePlaceOrder}
                >
                  {submittingOrder ? "Placing order..." : "Place order"}
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setCheckoutStep("details")}
                >
                  Edit details
                </button>
              </div>
            )}
          </section>
        </>
      )}

      {/* Official Order Receipt Modal */}
      {receipt && receiptOpen && (
        <>
          <button
            className="cart-backdrop receipt-backdrop"
            aria-label="Close receipt"
            onClick={() => setReceiptOpen(false)}
          />
          <section
            className="receipt-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="receipt-title"
          >
            <div className="receipt-actions no-print">
              <button
                className="secondary-button"
                type="button"
                onClick={() => setReceiptOpen(false)}
              >
                ← Back
              </button>
              {user && isOrderCancellable(receipt.order_status) && (
                <button
                  type="button"
                  onClick={() => {
                    setReceiptOpen(false)
                    openCancelModal(receipt)
                  }}
                  className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-600 shadow-xs transition hover:bg-rose-100"
                >
                  Cancel Order
                </button>
              )}
              <button
                className="primary-button"
                type="button"
                onClick={() => window.print()}
              >
                Print receipt
              </button>
            </div>
            <div className="receipt-paper">
              <Brand compact />
              <p className="receipt-kicker">
                Order Receipt
              </p>
              <h2 id="receipt-title">Thank you for your order</h2>
              <div className="receipt-meta">
                <span>Order {receipt.order_number}</span>
                <span>{new Date(receipt.placed_at).toLocaleString()}</span>
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-2 rounded-lg bg-[#fff5fa] px-3 py-2 text-xs">
                <span>
                  Order Status:{" "}
                  <strong>{normalizeStatusLabel(receipt.order_status)}</strong>
                </span>
                <span>
                  Payment: <strong>{receipt.payment_status}</strong>
                </span>
              </div>
              <DeliveryProgress order={receipt} />
              {receipt.tracking_number && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#f5bfd8] bg-[#fde7f3]/70 px-3 py-2 text-xs text-[#be185d]">
                  <span>
                    Courier: <strong>{receipt.shipping_method}</strong>
                  </span>
                  <span>
                    Auto Tracking #: <strong>{receipt.tracking_number}</strong>
                  </span>
                </div>
              )}
              {normalizeStatusLabel(receipt.order_status) === "Cancelled" &&
                receipt.cancel_reason && (
                <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  <strong>Cancellation Reason:</strong> {receipt.cancel_reason}
                </div>
              )}
              <div className="receipt-lines">
                {receipt.items.map((item, itemIndex) => (
                  <div key={item.id} className="items-center gap-2.5">
                    <span className="flex items-center gap-2">
                      <img
                        src={resolveProductImage(item.product_image)}
                        alt={item.product_name}
                        className="h-9 w-9 shrink-0 rounded-lg object-cover"
                        onError={(e) => {
                          if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                            e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                          }
                        }}
                      />
                      <span>
                        <strong className="block text-xs text-[#4a1936]">
                          {item.product_name} × {item.quantity}
                        </strong>
                        {item.material_choice && (
                          <small className="block text-[10px] text-[#be185d]">
                            Material: {item.material_choice}
                            {item.size_choice ? ` · ${item.size_choice}` : ""}
                          </small>
                        )}
                      </span>
                    </span>
                    <strong>₱{allocateItemTotals(receipt.items.map((entry) => entry.line_total), receipt.vat_amount)[itemIndex].toFixed(2)}</strong>
                  </div>
                ))}
              </div>
              <div className="receipt-summary">
                <div>
                  <span>Items</span>
                  <strong>₱{(receipt.total - receipt.shipping_fee + (receipt.discount_amount || 0)).toFixed(2)}</strong>
                </div>
                {(receipt.discount_amount || 0) > 0 && <div><span>5% discount</span><strong>−₱{receipt.discount_amount!.toFixed(2)}</strong></div>}
                <div>
                  <span>Shipping · {receipt.shipping_method}</span>
                  <strong>
                    {receipt.shipping_fee
                      ? `₱${receipt.shipping_fee.toFixed(2)}`
                      : "Free"}
                  </strong>
                </div>
                <div className="receipt-total">
                  <span>Total</span>
                  <strong>₱{receipt.total.toFixed(2)}</strong>
                </div>
              </div>
              <div className="receipt-details">
                <div>
                  <h3>Customer</h3>
                  <p>{receipt.customer_name}</p>
                  <p>{receipt.customer_phone}</p>
                  <p>{receipt.shipping_address}</p>
                  {receipt.tracking_number && (
                    <p className="mt-1 font-semibold text-[#be185d]">
                      Tracking: {receipt.tracking_number}
                    </p>
                  )}
                </div>
                <div>
                  <h3>Payment</h3>
                  <p>
                    {receipt.payment_method}
                    {receipt.bank_name ? ` · ${receipt.bank_name}` : ""}
                  </p>
                  {receipt.payment_reference && (
                    <p>Ref: {receipt.payment_reference}</p>
                  )}
                </div>
              </div>
              <p className="receipt-footer">
                Saved to your MiniLikha account.
              </p>
            </div>
          </section>
        </>
      )}

      {/* Customer Cancel Order Reason Modal */}
      {cancellingOrder && (
        <>
          <button
            className="cart-backdrop cancel-order-backdrop"
            aria-label="Close cancel order dialog"
            onClick={() => !submittingCancel && setCancellingOrder(null)}
          />
          <section
            className="checkout-dialog cancel-order-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-order-title"
          >
            <div className="checkout-heading">
              <div>
                <p className="eyebrow">Order {cancellingOrder.order_number}</p>
                <h2 id="cancel-order-title">Cancel Order</h2>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close"
                disabled={submittingCancel}
                onClick={() => setCancellingOrder(null)}
              >
                <Icon name="close" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancelOrder}>
              <p className="mb-2.5 text-xs leading-relaxed text-[#7c385e]">
                Please select a reason for cancelling. Your cancellation will be
                saved to the database, MiniLikha Admin will be notified, and
                finished &amp; raw material stock will be restored.
              </p>

              <fieldset className="payment-options">
                <legend>Reason for Cancellation *</legend>
                <div className="cancel-reason-grid">
                  {cancellationReasons.map((reason) => (
                    <label key={reason}>
                      <input
                        type="radio"
                        name="cancel-reason"
                        checked={cancelReasonChoice === reason}
                        onChange={() => setCancelReasonChoice(reason)}
                      />
                      <span className="text-[11.5px] font-semibold text-[#4a1936]">
                        {reason}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <label htmlFor="cancel-extra-note">
                {cancelReasonChoice === "Other reason"
                  ? "Specify Your Reason *"
                  : "Additional Details (optional)"}
              </label>
              <textarea
                id="cancel-extra-note"
                rows={2}
                value={cancelCustomNote}
                onChange={(e) => setCancelCustomNote(e.target.value)}
                placeholder="Tell MiniLikha Admin why you need to cancel..."
                required={cancelReasonChoice === "Other reason"}
              />

              {cancelError && (
                <p className="mb-2.5 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600">
                  {cancelError}
                </p>
              )}

              <div className="modal-action-row">
                <button
                  type="button"
                  disabled={submittingCancel}
                  onClick={() => setCancellingOrder(null)}
                  className="secondary-button px-3 text-xs"
                >
                  Keep Order
                </button>
                <button
                  type="submit"
                  disabled={submittingCancel}
                  className="rounded-xl bg-rose-600 px-3 text-xs font-bold text-white shadow-md shadow-rose-500/25 transition hover:bg-rose-700 disabled:opacity-60"
                >
                  {submittingCancel
                    ? "Cancelling Order..."
                    : "Confirm Cancel Order"}
                </button>
              </div>
            </form>
          </section>
        </>
      )}

      {/* Order Cancelled Confirmation Modal */}
      {cancelledOrderConfirm && (
        <>
          <button
            className="cart-backdrop cancel-order-backdrop"
            aria-label="Close cancellation confirmation"
            onClick={() => setCancelledOrderConfirm(null)}
          />
          <section
            className="checkout-dialog cancel-order-dialog overflow-y-auto"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cancel-confirmed-title"
          >
            <div className="overflow-y-auto p-5 text-center sm:p-6">
              <div
                className="mx-auto flex size-14 items-center justify-center rounded-full border-2 border-emerald-200 bg-emerald-50 text-2xl font-bold text-emerald-600 shadow-sm"
                aria-hidden="true"
              >
                ✓
              </div>
              <p className="mt-3 text-[11px] font-bold uppercase tracking-widest text-rose-600">
                Cancellation Confirmed
              </p>
              <h2
                id="cancel-confirmed-title"
                className="mt-1 font-serif text-2xl text-[#4a1936]"
              >
                Your order has been cancelled
              </h2>
              <p className="mt-1.5 text-xs text-[#7c385e]">
                Order{" "}
                <strong className="text-[#4a1936]">
                  {cancelledOrderConfirm.order_number}
                </strong>{" "}
                is now marked as <strong>Cancelled</strong>, MiniLikha Admin has
                been notified, and product stock has been restored.
              </p>

              <div className="mt-4 space-y-2 rounded-2xl border border-[#f5bfd8] bg-[#fff5fa] p-3.5 text-left text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9d5b7f]">Order Number</span>
                  <strong className="text-[#4a1936]">
                    {cancelledOrderConfirm.order_number}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9d5b7f]">Updated Status</span>
                  <span className="status-pill status-pill-cancelled">
                    Cancelled
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9d5b7f]">Order Amount</span>
                  <strong className="text-[#4a1936]">
                    ₱{cancelledOrderConfirm.total.toFixed(2)}
                  </strong>
                </div>
                {cancelledOrderConfirm.cancel_reason && (
                  <div className="border-t border-[#f8cce0] pt-2">
                    <span className="block text-[11px] font-semibold text-[#9d5b7f]">
                      Submitted Reason
                    </span>
                    <p className="mt-0.5 font-semibold text-[#6b274e]">
                      {cancelledOrderConfirm.cancel_reason}
                    </p>
                  </div>
                )}
              </div>

              <div className="modal-action-row mt-5">
                <button
                  type="button"
                  onClick={() => {
                    const ord = cancelledOrderConfirm
                    setCancelledOrderConfirm(null)
                    setReceipt(ord)
                    setReceiptOpen(true)
                  }}
                  className="secondary-button px-3 text-xs"
                >
                  View Cancelled Receipt
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCancelledOrderConfirm(null)
                    setOrderTab("Cancelled")
                    setOrdersOpen(true)
                    refreshMyOrders()
                  }}
                  className="primary-button px-3 text-xs"
                >
                  Done · View Cancelled Tab
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Inline Guest Auth & Password Reset Modal */}
      {authModalOpen && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close sign in"
            onClick={() => setAuthModalOpen(false)}
          />
          <section
            className="checkout-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Customer sign in or create account"
          >
            <div className="checkout-heading">
              <div>
                <button
                  type="button"
                  onClick={() => {
                    if (authMode !== "login") {
                      setAuthMode("login")
                      setAuthError("")
                      setAuthSuccess("")
                    } else {
                      setAuthModalOpen(false)
                    }
                  }}
                  className="mb-2 inline-flex min-h-0 w-auto items-center gap-1 rounded-full border border-[#f5bfd8] bg-white/80 px-2.5 py-1 text-[11px] font-bold text-[#6b274e] hover:bg-white hover:text-[#be185d]"
                >
                  ← Back
                </button>
                <p className="eyebrow">Customer Account</p>
                <h2>
                  {authMode === "login"
                    ? "Sign in to your account"
                    : authMode === "register"
                      ? "Create customer account"
                      : "Reset customer password"}
                </h2>
              </div>
              <button
                className="icon-button"
                type="button"
                onClick={() => setAuthModalOpen(false)}
              >
                <Icon name="close" />
              </button>
            </div>
            <form onSubmit={handleInlineAuth} className="space-y-2.5">
              <div className="mb-2 grid grid-cols-2 gap-1.5 rounded-xl border border-[#f5bfd8] bg-white/65 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("login")
                    setAuthError("")
                  }}
                  className={`min-h-0 rounded-lg py-2 text-xs font-bold transition ${
                    authMode === "login" || authMode === "reset"
                      ? "bg-[#fde7f3] text-[#be185d] shadow-sm"
                      : "text-[#9d5b7f] hover:text-[#6b274e]"
                  }`}
                >
                  Customer Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("register")
                    setAuthError("")
                    setAuthSuccess("")
                  }}
                  className={`min-h-0 rounded-lg py-2 text-xs font-bold transition ${
                    authMode === "register"
                      ? "bg-[#fde7f3] text-[#be185d] shadow-sm"
                      : "text-[#9d5b7f] hover:text-[#6b274e]"
                  }`}
                >
                  Create Account
                </button>
              </div>

              {authMode === "register" && (
                <>
                  <div className="checkout-field-row">
                    <div>
                      <label htmlFor="inline-name">Full name</label>
                      <input
                        id="inline-name"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                        placeholder="Juan Dela Cruz"
                        autoComplete="name"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="inline-phone">Phone number</label>
                      <input
                        id="inline-phone"
                        type="tel"
                        value={authPhone}
                        onChange={(e) => setAuthPhone(e.target.value)}
                        placeholder="09171234567"
                        autoComplete="tel"
                        required
                      />
                    </div>
                  </div>
                  <div className="checkout-field-row">
                    <div>
                      <label htmlFor="inline-street">Street / House No.</label>
                      <input
                        id="inline-street"
                        value={authStreet}
                        onChange={(e) => setAuthStreet(e.target.value)}
                        placeholder="45 Sampaguita St"
                        autoComplete="street-address"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="inline-brgy">Barangay</label>
                      <input
                        id="inline-brgy"
                        value={authBarangay}
                        onChange={(e) => setAuthBarangay(e.target.value)}
                        placeholder="Brgy. San Antonio"
                        required
                      />
                    </div>
                  </div>
                  <div className="checkout-field-row">
                    <div>
                      <label htmlFor="inline-city">City</label>
                      <input
                        id="inline-city"
                        value={authCity}
                        onChange={(e) => setAuthCity(e.target.value)}
                        placeholder="Pasig"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="inline-province">Province</label>
                      <input
                        id="inline-province"
                        value={authProvince}
                        onChange={(e) => setAuthProvince(e.target.value)}
                        placeholder="Metro Manila"
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="inline-postal">Postal Code</label>
                    <input
                      id="inline-postal"
                      value={authPostalCode}
                      onChange={(e) => setAuthPostalCode(e.target.value)}
                      placeholder="1605"
                      required
                    />
                  </div>
                </>
              )}
              <label htmlFor="inline-email">Email Address</label>
              <input
                id="inline-email"
                type="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
              {authMode === "reset" && (
                <>
                  <label htmlFor="inline-verify">
                    Verification (Registered Full Name or Last 4 Phone Digits)
                  </label>
                  <input
                    id="inline-verify"
                    value={authVerification}
                    onChange={(e) => setAuthVerification(e.target.value)}
                    placeholder="Enter your full name or last 4 phone digits"
                    required
                  />
                </>
              )}
              <div className="flex items-center justify-between">
                <label htmlFor="inline-pass" className="mb-0">
                  {authMode === "reset"
                    ? "New Password (min 6 chars)"
                    : authMode === "register"
                      ? "Create Password (min 6 chars)"
                      : "Password"}
                </label>
                {authMode === "login" && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("reset")
                      setAuthError("")
                      setAuthSuccess("")
                      setAuthPassword("")
                    }}
                    className="min-h-0 w-auto text-[11px] font-bold text-[#be185d] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <PasswordField
                id="inline-pass"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder={
                  authMode === "login"
                    ? "Enter your password"
                    : "At least 6 characters"
                }
                minLength={authMode === "login" ? undefined : 6}
                autoComplete={
                  authMode === "login" ? "current-password" : "new-password"
                }
                required
              />
              {authError && (
                <p className="form-notice text-rose-600">{authError}</p>
              )}
              {authSuccess && (
                <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                  {authSuccess}
                </p>
              )}
              <button
                className="primary-button w-full py-3"
                type="submit"
                disabled={authLoading}
              >
                {authLoading
                  ? "Please wait..."
                  : authMode === "login"
                    ? "Sign in"
                    : authMode === "register"
                      ? "Create account & Sign in"
                      : "Verify & Reset Password"}
              </button>
              <button
                type="button"
                className="secondary-button w-full py-2.5"
                onClick={() => {
                  setAuthError("")
                  setAuthSuccess("")
                  setAuthMode(authMode === "login" ? "register" : "login")
                }}
              >
                {authMode === "login"
                  ? "New to MiniLikha? Create an account"
                  : "Back to Sign in"}
              </button>
            </form>
          </section>
        </>
      )}

      {/* Customer Profile & Shipping Credentials Modal */}
      {profileOpen && user && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close profile"
            onClick={() => setProfileOpen(false)}
          />
          <section
            className="checkout-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Edit profile and shipping address"
          >
            <div className="checkout-heading">
              <div>
                <p className="eyebrow">Account Credentials</p>
                <h2>Profile &amp; Shipping Address</h2>
              </div>
              <button
                className="icon-button"
                type="button"
                onClick={() => setProfileOpen(false)}
              >
                <Icon name="close" />
              </button>
            </div>
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault()
                setSavingProfile(true)
                const form = new FormData(e.currentTarget)
                try {
                  const photo = form.get("profile_photo")
                  let avatarDataUrl: string | undefined
                  if (photo instanceof File && photo.size) {
                    if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || photo.size > 2 * 1024 * 1024) throw new Error("Choose a JPG, PNG or WebP image up to 2 MB.")
                    avatarDataUrl = await new Promise<string>((resolve, reject) => {
                      const reader = new FileReader()
                      reader.onload = () => resolve(String(reader.result))
                      reader.onerror = () => reject(new Error("Could not read the picture. Please try again."))
                      reader.readAsDataURL(photo)
                    })
                  }
                  const res = await api.updateProfile({
                    name: String(form.get("name") || ""),
                    phone: String(form.get("phone") || ""),
                    street: String(form.get("street") || ""),
                    barangay: String(form.get("barangay") || ""),
                    city: String(form.get("city") || ""),
                    province: String(form.get("province") || ""),
                    postal_code: String(form.get("postal_code") || ""),
                    landmark: String(form.get("landmark") || ""),
                    id_type: String(form.get("id_type") || ""),
                    id_number: String(form.get("id_number") || ""),
                    avatarDataUrl,
                    avatarFileName: photo instanceof File && photo.size ? photo.name : undefined,
                  })
                  const token = getStoredToken("customer")
                  onAuthSuccess(res.user, token)
                  setCheckoutDetails((previous) => ({ ...previous, street: res.user.street, barangay: res.user.barangay, city: res.user.city, province: res.user.province, postal_code: res.user.postal_code }))
                  setProfilePhoto("")
                  setProfileOpen(false)
                  showToast("Profile & shipping credentials updated!")
                } catch (err) {
                  showToast(
                    err instanceof Error
                      ? err.message
                      : "Failed to save profile",
                  )
                } finally {
                  setSavingProfile(false)
                }
              }}
            >
              <div className="flex items-center gap-3">
                {profilePhoto || user.avatar ? <img src={profilePhoto || user.avatar} alt="Profile preview" className="h-16 w-16 rounded-full object-cover" /> : <div className="account-avatar" aria-hidden="true">{initials}</div>}
                <div className="min-w-0 flex-1"><label htmlFor="prof-photo">Profile picture</label><input id="prof-photo" name="profile_photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) { showToast("Choose a JPG, PNG or WebP image up to 2 MB."); event.target.value = ""; setProfilePhoto(""); return }
                  const reader = new FileReader()
                  reader.onload = () => { setProfilePhoto(String(reader.result)) }
                  reader.onerror = () => showToast("Could not read the picture. Please try again.")
                  reader.readAsDataURL(file)
                }} /></div>
              </div>
              <div className="checkout-field-row">
                <div>
                  <label htmlFor="prof-name">Full Name</label>
                  <input
                    id="prof-name"
                    name="name"
                    defaultValue={user.name}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="prof-phone">Phone Number</label>
                  <input
                    id="prof-phone"
                    name="phone"
                    defaultValue={user.phone}
                    required
                  />
                </div>
              </div>
              <label htmlFor="prof-street">Street / House No.</label>
              <input
                id="prof-street"
                name="street"
                defaultValue={user.street}
              />
              <Suspense fallback={<><p>Loading Philippine locations?</p><input type="hidden" name="province" value={user.province} /><input type="hidden" name="city" value={user.city} /><input type="hidden" name="barangay" value={user.barangay} /></>}><PhilippineAddressFields province={user.province} city={user.city} barangay={user.barangay} /></Suspense>
              <div className="checkout-field-row">
                <div>
                  <label htmlFor="prof-postal">Postal Code</label>
                  <input
                    id="prof-postal"
                    name="postal_code"
                    defaultValue={user.postal_code}
                  />
                </div>
                <div>
                  <label htmlFor="prof-landmark">Landmark / Notes</label>
                  <input
                    id="prof-landmark"
                    name="landmark"
                    defaultValue={user.landmark}
                  />
                </div>
              </div>
              <div className="checkout-field-row">
                <div>
                  <label htmlFor="prof-id-type">Valid ID Type (optional)</label>
                  <select
                    id="prof-id-type"
                    name="id_type"
                    defaultValue={user.id_type || ""}
                  >
                    <option value="">None</option>
                    <option value="National ID">National ID</option>
                    <option value="Driver's License">Driver's License</option>
                    <option value="Passport">Passport</option>
                    <option value="Student / School ID">
                      Student / School ID
                    </option>
                  </select>
                </div>
                <div>
                  <label htmlFor="prof-id-num">ID Number (optional)</label>
                  <input
                    id="prof-id-num"
                    name="id_number"
                    defaultValue={user.id_number}
                    placeholder="For COD / verification"
                  />
                </div>
              </div>
              <button
                className="primary-button w-full py-3"
                type="submit"
                disabled={savingProfile}
              >
                {savingProfile ? "Saving..." : "Save Profile & Address"}
              </button>
            </form>
          </section>
        </>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
