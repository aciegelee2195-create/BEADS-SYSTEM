import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react"
import {
  DEFAULT_PRODUCT_IMAGE,
  HERO_BUCKET_IMAGE,
  api,
  getLiveStreamUrl,
  resolveProductImage,
} from "../api"
import { GlassPagination } from "./GlassPagination"
import type {
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
  ShippingMethod,
  User,
} from "../types"

const shippingOptions: Record<
  ShippingMethod,
  { fee: number; estimate: string }
> = {
  "Store pickup": { fee: 0, estimate: "Ready in 1–2 business days" },
  "SPX Express": { fee: 85, estimate: "2–5 business days" },
  "J&T Express": { fee: 95, estimate: "2–4 business days" },
  "LBC Express": { fee: 120, estimate: "1–3 business days" },
}

const banks = ["BDO", "BPI", "Metrobank", "UnionBank", "Security Bank"]

const categories = [
  "All",
  "Necklaces",
  "Charms",
  "Bracelets",
  "Bead Mixes",
  "DIY Kits",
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
  "Want to modify items or quantity",
  "Ordered by mistake / duplicate order",
  "Changed my mind",
  "Other reason",
]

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

function statusPillClass(status: OrderStatus) {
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
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [checkoutStep, setCheckoutStep] = useState<"details" | "review">(
    "details",
  )
  const [submittingOrder, setSubmittingOrder] = useState(false)
  const [checkoutError, setCheckoutError] = useState("")

  const [checkoutDetails, setCheckoutDetails] = useState({
    name: user?.name || "",
    street: user?.street || "",
    barangay: user?.barangay || "",
    city: user?.city || "",
    province: user?.province || "",
    postalCode: user?.postal_code || "",
    landmark: user?.landmark || "",
    phone: user?.phone || "",
    payment: "GCash" as PaymentMethod,
    bank: "BDO",
    paymentReference: "",
    paymentProof: "",
    shipping: "SPX Express" as ShippingMethod,
  })
  const [profileOpen, setProfileOpen] = useState(false)
  const [savingProfile, setSavingProfile] = useState(false)

  const [receipt, setReceipt] = useState<Order | null>(null)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [cancellingOrder, setCancellingOrder] = useState<Order | null>(null)
  const [cancelReasonChoice, setCancelReasonChoice] = useState(
    cancellationReasons[0],
  )
  const [cancelCustomNote, setCancelCustomNote] = useState("")
  const [submittingCancel, setSubmittingCancel] = useState(false)
  const [cancelError, setCancelError] = useState("")
  const [menuOpen, setMenuOpen] = useState(false)
  const [cart, setCart] = useState<Record<number, number>>({})
  const [liveConnected, setLiveConnected] = useState(false)
  const [buyerSessionId] = useState(() => {
    const existing = sessionStorage.getItem("minilikha_buyer_session")
    if (existing) return existing
    const created = `buyer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    sessionStorage.setItem("minilikha_buyer_session", created)
    return created
  })
  const [toast, setToast] = useState("")

  // Inline auth modal when a guest tries to checkout or view orders
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [authMode, setAuthMode] = useState<"login" | "register">("login")
  const [authEmail, setAuthEmail] = useState("amelia@minilikha.com")
  const [authPassword, setAuthPassword] = useState("customer123")
  const [authName, setAuthName] = useState("")
  const [authPhone, setAuthPhone] = useState("")
  const [authError, setAuthError] = useState("")
  const [authLoading, setAuthLoading] = useState(false)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(""), 2800)
  }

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

      // Clamp any in-bag item if live stock dropped while customer is shopping
      setCart((prevCart) => {
        let changed = false
        let alertMsg = ""
        const nextCart = { ...prevCart }
        for (const [rawId, qty] of Object.entries(prevCart)) {
          const prod = activeList.find((p) => p.id === Number(rawId))
          if (!prod || prod.stock <= 0) {
            delete nextCart[Number(rawId)]
            changed = true
            if (prod) alertMsg = `${prod.name} just sold out!`
          } else if (qty > prod.stock) {
            nextCart[Number(rawId)] = prod.stock
            changed = true
            alertMsg = `Live stock update: only ${prod.stock} left for ${prod.name}`
          }
        }
        if (changed && alertMsg) {
          window.setTimeout(() => showToast(alertMsg), 0)
        }
        return changed ? nextCart : prevCart
      })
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
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    refreshProducts()
    const onFocus = () => {
      backoffUntilRef.current = 0
      refreshProducts()
    }
    window.addEventListener("focus", onFocus)

    // Real-time Server-Sent Events stock monitor
    const source = new EventSource(getLiveStreamUrl())
    source.onopen = () => {
      backoffUntilRef.current = 0
      setLiveConnected(true)
      refreshProducts()
    }
    source.onmessage = () => {
      setLiveConnected(true)
      refreshProducts()
    }
    source.onerror = () => {
      setLiveConnected(false)
      backoffUntilRef.current = Date.now() + 20000
    }

    const timer = window.setInterval(() => {
      if (!document.hidden) refreshProducts()
    }, 25000)
    return () => {
      source.close()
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
        items: cart,
      })
      .catch(() => {})
  }, [cart, checkoutOpen, user?.name, buyerSessionId])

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

  const visibleProducts = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return products.filter(
      (product) =>
        (activeCategory === "All" || product.category === activeCategory) &&
        (!normalized ||
          product.name.toLowerCase().includes(normalized) ||
          product.category.toLowerCase().includes(normalized)),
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

  const itemCount = Object.values(cart).reduce(
    (sum, quantity) => sum + quantity,
    0,
  )
  const cartItems = products.filter((product) => cart[product.id])
  const subtotal = cartItems.reduce(
    (sum, product) => sum + product.price * cart[product.id],
    0,
  )
  const shippingFee =
    subtotal >= 1000 ? 0 : shippingOptions[checkoutDetails.shipping].fee
  const orderTotal = subtotal + shippingFee
  const isPickup = checkoutDetails.shipping === "Store pickup"

  const addToCart = (product: Product) => {
    if (product.stock <= 0) {
      showToast(`${product.name} is currently out of stock`)
      return
    }
    const currentQty = cart[product.id] || 0
    if (currentQty >= product.stock) {
      showToast(`Only ${product.stock} left in stock for ${product.name}`)
      return
    }
    setCart((current) => ({
      ...current,
      [product.id]: currentQty + 1,
    }))
    showToast(`${product.name} added to your bag`)
  }

  const changeQuantity = (id: number, change: number) => {
    const product = products.find((p) => p.id === id)
    setCart((current) => {
      const next = (current[id] || 0) + change
      const updated = { ...current }
      if (next <= 0) {
        delete updated[id]
      } else if (product && next > product.stock) {
        updated[id] = product.stock
      } else {
        updated[id] = next
      }
      return updated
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
    setSubmittingOrder(true)
    setCheckoutError("")
    try {
      const shippingAddress = isPickup
        ? "Pickup at MiniLikha Studio"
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
        items: cartItems.map((product) => ({
          productId: product.id,
          quantity: cart[product.id],
        })),
        customer_name: checkoutDetails.name,
        customer_phone: checkoutDetails.phone,
        shipping_method: checkoutDetails.shipping,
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

      setReceipt(order)
      setReceiptOpen(true)
      setCart({})
      setCheckoutOpen(false)
      setCheckoutStep("details")
      setCheckoutDetails((prev) => ({
        ...prev,
        paymentReference: "",
        paymentProof: "",
      }))
      await Promise.all([refreshMyOrders(), refreshProducts()])
      showToast(
        `Order placed! Auto Tracking #: ${order.tracking_number} · Sent to Admin.`,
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
      await refreshProducts()
      showToast("Order cancelled. Your reason was sent to MiniLikha Admin.")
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
    setAuthLoading(true)
    try {
      if (authMode === "login") {
        const res = await api.login(authEmail, authPassword)
        if (res.user.role !== "customer") {
          throw new Error(
            "Admin and staff accounts must sign in on the Admin Portal.",
          )
        }
        onAuthSuccess(res.user, res.token)
      } else {
        const res = await api.register({
          name: authName,
          email: authEmail,
          password: authPassword,
          phone: authPhone,
        })
        onAuthSuccess(res.user, res.token)
      }
      setAuthModalOpen(false)
      showToast("Signed in! Your orders will be saved to your account.")
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed")
    } finally {
      setAuthLoading(false)
    }
  }

  const filteredOrders = useMemo(() => {
    if (orderTab === "All") return myOrders
    return myOrders.filter((o) => o.order_status === orderTab)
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

  return (
    <div className="store-page">
      <div className="announcement">Free shipping on orders over ₱1,000</div>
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
              setActiveCategory("Necklaces")
              setMenuOpen(false)
            }}
          >
            Necklaces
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
              placeholder="Search charms, kits, and beads"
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
              Colorful bead kits and playful charms, lovingly curated for the
              maker in you.
            </p>
            <a className="primary-button hero-button" href="#shop">
              Shop the collection <Icon name="arrow" size={19} />
            </a>
          </div>
          <div className="hero-image">
            <img
              src={HERO_BUCKET_IMAGE}
              alt="A colorful collection of beads"
              onError={(e) => {
                e.currentTarget.src = "/assets/products/bead-drawer.jpg"
              }}
            />
            <div className="hero-sticker">
              <span>made</span>
              <strong>with love</strong>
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
              <p className="eyebrow">Pick your favorites</p>
              <h2>Made to make you smile</h2>
            </div>
            <p>Mix, match, and make it completely yours.</p>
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
                const inMyBag = cart[product.id] || 0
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
                      ) : remainingForMe <= 5 ? (
                        <span className="product-badge border-rose-200 bg-rose-50/95 text-rose-600">
                          ● Only {remainingForMe} left!
                        </span>
                      ) : (
                        product.badge && (
                          <span className="product-badge">{product.badge}</span>
                        )
                      )}
                      <button
                        type="button"
                        disabled={remainingForMe <= 0}
                        onClick={() => addToCart(product)}
                      >
                        <Icon name="plus" size={18} />{" "}
                        {product.stock <= 0
                          ? "Out of stock"
                          : remainingForMe <= 0
                            ? "Max stock in bag"
                            : "Add to bag"}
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
                      </div>
                      <strong>₱{product.price.toFixed(2)}</strong>
                    </div>
                  </article>
                )
              })}
              </div>
              <GlassPagination
                currentPage={shopPage}
                totalItems={visibleProducts.length}
                pageSize={SHOP_PAGE_SIZE}
                itemLabel="handmade treasures"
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
              <p>Try another search or browse all products.</p>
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
            <strong>Free shipping</strong>
            <span>On orders over ₱1,000</span>
          </article>
          <article>
            <strong>Made with care</strong>
            <span>Thoughtfully curated in small batches</span>
          </article>
          <article>
            <strong>Secure checkout</strong>
            <span>Bank transfer, GCash, and COD options</span>
          </article>
          <article>
            <strong>Track every order</strong>
            <span>Live order & receipt history in your account</span>
          </article>
        </section>

        <section className="store-guide">
          <div>
            <p className="eyebrow">Shopping made simple</p>
            <h2>Everything you need to shop with confidence.</h2>
          </div>
          <div className="faq-list">
            <details>
              <summary>How quickly will my order ship?</summary>
              <p>
                Ready-made pieces leave our studio within two business days.
                Once our admin verifies your payment or confirms your COD order,
                you’ll see your status update in My Orders.
              </p>
            </details>
            <details>
              <summary>How do Bank Transfer & COD orders work?</summary>
              <p>
                For Bank Transfer or GCash, you can attach your reference number
                or receipt screenshot at checkout. Our admin verifies it and
                processes your shipment. For COD, pay the courier upon delivery.
              </p>
            </details>
            <details>
              <summary>Where can I see my receipts and order history?</summary>
              <p>
                Open “My Orders” in the top menu or inside your Account drawer
                to view all orders placed by your account and reprint receipts.
              </p>
            </details>
          </div>
        </section>

        <section className="customer-note">
          <p>“The colors are even sweeter in person.”</p>
          <span>— Mara, verified customer</span>
        </section>
      </main>

      <footer id="footer">
        <Brand compact />
        <p>Small things, made with a whole lot of heart.</p>
        <div>
          <a href="#shop">Shop</a>
          <a href="#shop" onClick={() => setActiveCategory("Necklaces")}>
            Necklaces
          </a>
          <a href="mailto:hello@minilikha.com">hello@minilikha.com</a>
        </div>
        <small>© 2026 MiniLikha. All rights reserved.</small>
      </footer>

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
                <p className="eyebrow">Your picks</p>
                <h2>Shopping bag</h2>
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
                  liveConnected
                    ? "animate-pulse bg-emerald-500"
                    : "bg-[#ec4899]"
                }`}
              />
              <span>
                Live Stock Monitor active — stock updates automatically while you shop
              </span>
            </div>
            {cartItems.length ? (
              <>
                <div className="cart-items">
                  {cartItems.map((product) => {
                    const remainingAfterBag = Math.max(
                      0,
                      product.stock - cart[product.id],
                    )
                    return (
                      <div className="cart-item" key={product.id}>
                        <img
                          src={resolveProductImage(product.image)}
                          alt=""
                          onError={(e) => {
                            if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                              e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                            }
                          }}
                        />
                        <div>
                          <h3>{product.name}</h3>
                          <p>
                            ₱{product.price.toFixed(2)} ·{" "}
                            <span className="font-semibold text-[#be185d]">
                              {remainingAfterBag} left after bag
                            </span>{" "}
                            ({product.stock} in stock)
                          </p>
                          <div className="quantity">
                            <button
                              type="button"
                              aria-label={`Remove one ${product.name}`}
                              onClick={() => changeQuantity(product.id, -1)}
                            >
                              <Icon name="minus" size={15} />
                            </button>
                            <span>{cart[product.id]}</span>
                            <button
                              type="button"
                              disabled={remainingAfterBag <= 0}
                              aria-label={`Add one ${product.name}`}
                              onClick={() => changeQuantity(product.id, 1)}
                            >
                              <Icon name="plus" size={15} />
                            </button>
                          </div>
                        </div>
                        <strong>
                          ₱{(product.price * cart[product.id]).toFixed(2)}
                        </strong>
                      </div>
                    )
                  })}
                </div>
                <div className="cart-summary">
                  <div>
                    <span>Subtotal</span>
                    <strong>₱{subtotal.toFixed(2)}</strong>
                  </div>
                  <p>Shipping is calculated at checkout.</p>
                  <button
                    className="primary-button"
                    type="button"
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
                <p>Add a few colorful favorites to get started.</p>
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
                {initials}
              </div>
              <h3>{user ? user.name : "Guest Shopper"}</h3>
              <p>
                {user
                  ? user.email
                  : "Sign in to save your order history & receipts"}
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
                    {[user.street, user.barangay, user.city, user.province, user.postal_code]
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
                    My Orders & History
                  </button>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => {
                      setAccountOpen(false)
                      setProfileOpen(true)
                    }}
                  >
                    Edit Profile & Address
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

      {/* Shopee/Lazada-style My Orders History Modal */}
      {ordersOpen && user && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close orders"
            onClick={() => setOrdersOpen(false)}
          />
          <section
            className="fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[86vh] max-w-3xl -translate-y-1/2 overflow-y-auto rounded-2xl border border-white/85 bg-white/75 backdrop-blur-xl shadow-[0_10px_28px_rgba(219,39,119,0.08)] p-6 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="my-orders-title"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#fde7f3] pb-4">
              <div>
                <p className="eyebrow">Account Order History</p>
                <h2
                  id="my-orders-title"
                  className="text-2xl font-bold text-[#4a1936]"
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
                          {order.order_status}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 space-y-2">
                      {order.items.map((item) => (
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
                                if (e.currentTarget.src !== DEFAULT_PRODUCT_IMAGE) {
                                  e.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                                }
                              }}
                            />
                            <div>
                              <p className="font-semibold text-[#4a1936]">
                                {item.product_name}
                              </p>
                              <p className="text-xs text-[#9d5b7f]">
                                ₱{item.unit_price.toFixed(2)} × {item.quantity}
                              </p>
                            </div>
                          </div>
                          <strong className="text-[#4a1936]">
                            ₱{item.line_total.toFixed(2)}
                          </strong>
                        </div>
                      ))}
                    </div>

                    {order.tracking_number && (
                      <p className="mt-3 rounded-lg bg-[#fff5fa] px-3 py-2 text-xs text-[#be185d]">
                        <strong>
                          Auto Tracking # ({order.shipping_method}):
                        </strong>{" "}
                        {order.tracking_number}
                      </p>
                    )}

                    {order.order_status === "Cancelled" &&
                      order.cancel_reason && (
                        <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50/90 px-3 py-2 text-xs text-rose-700">
                          <strong>Cancellation Reason:</strong>{" "}
                          {order.cancel_reason}
                        </p>
                      )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#fde7f3] pt-3">
                      <div className="text-sm">
                        <span className="text-[#9d5b7f]">Order Total: </span>
                        <strong className="text-base text-[#4a1936]">
                          ₱{order.total.toFixed(2)}
                        </strong>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(order.order_status === "Pending" ||
                          order.order_status === "Processing") && (
                          <button
                            type="button"
                            onClick={() => openCancelModal(order)}
                            className="rounded-lg border border-rose-300 bg-rose-50/80 px-3.5 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100"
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
                          View Official Receipt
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
            {checkoutStep === "details" ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  setCheckoutError("")
                  setCheckoutStep("review")
                }}
              >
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
                <fieldset className="payment-options">
                  <legend>Shipping option</legend>
                  {(Object.keys(shippingOptions) as ShippingMethod[]).map(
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
                            {shippingOptions[method].fee && subtotal < 1000
                              ? ` · ₱${shippingOptions[method].fee}`
                              : " · Free"}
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
                    to MiniLikha Admin to pack and ship.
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
                      {itemCount} {itemCount === 1 ? "item" : "items"}
                    </span>
                    <small>
                      Shipping{" "}
                      {shippingFee ? `₱${shippingFee.toFixed(2)}` : "Free"}
                    </small>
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
                  <h3>Items</h3>
                  {cartItems.map((product) => (
                    <div className="review-item" key={product.id}>
                      <span>
                        {product.name} × {cart[product.id]}
                      </span>
                      <strong>
                        ₱{(product.price * cart[product.id]).toFixed(2)}
                      </strong>
                    </div>
                  ))}
                </div>
                <div className="review-section">
                  <h3>{isPickup ? "Pickup details" : "Deliver to"}</h3>
                  <p>{checkoutDetails.name}</p>
                  {isPickup ? (
                    <p>MiniLikha Studio · Ready in 1–2 business days</p>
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
                <div className="checkout-total">
                  <div>
                    <span>Subtotal ₱{subtotal.toFixed(2)}</span>
                    <small>
                      Shipping{" "}
                      {shippingFee ? `₱${shippingFee.toFixed(2)}` : "Free"}
                    </small>
                  </div>
                  <strong>₱{orderTotal.toFixed(2)}</strong>
                </div>
                <button
                  className="primary-button"
                  type="button"
                  disabled={submittingOrder}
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
                Close
              </button>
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
              <p className="receipt-kicker">Official order receipt</p>
              <h2 id="receipt-title">Thank you for your order</h2>
              <div className="receipt-meta">
                <span>Order {receipt.order_number}</span>
                <span>{new Date(receipt.placed_at).toLocaleString()}</span>
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-2 rounded-lg bg-[#fff5fa] px-3 py-2 text-xs">
                <span>
                  Order Status: <strong>{receipt.order_status}</strong>
                </span>
                <span>
                  Payment: <strong>{receipt.payment_status}</strong>
                </span>
              </div>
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
              {receipt.order_status === "Cancelled" && receipt.cancel_reason && (
                <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  <strong>Cancellation Reason:</strong> {receipt.cancel_reason}
                </div>
              )}
              <div className="receipt-lines">
                {receipt.items.map((item) => (
                  <div key={item.id}>
                    <span>
                      {item.product_name} × {item.quantity}
                    </span>
                    <strong>₱{item.line_total.toFixed(2)}</strong>
                  </div>
                ))}
              </div>
              <div className="receipt-summary">
                <div>
                  <span>Subtotal</span>
                  <strong>₱{receipt.subtotal.toFixed(2)}</strong>
                </div>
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
                Saved to your MiniLikha account · Admin will process your order
                shortly.
              </p>
            </div>
          </section>
        </>
      )}

      {/* Customer Cancel Order Reason Modal */}
      {cancellingOrder && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close cancel order dialog"
            onClick={() => !submittingCancel && setCancellingOrder(null)}
          />
          <section
            className="checkout-dialog max-w-md"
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
              <p className="mb-3 text-xs text-[#7c385e]">
                Please select a reason for cancelling. This will immediately
                notify MiniLikha Admin and restore item stock.
              </p>

              <fieldset className="payment-options">
                <legend>Reason for Cancellation *</legend>
                {cancellationReasons.map((reason) => (
                  <label key={reason}>
                    <input
                      type="radio"
                      name="cancel-reason"
                      checked={cancelReasonChoice === reason}
                      onChange={() => setCancelReasonChoice(reason)}
                    />
                    <span className="text-xs font-semibold text-[#4a1936]">
                      {reason}
                    </span>
                  </label>
                ))}
              </fieldset>

              <label htmlFor="cancel-extra-note">
                {cancelReasonChoice === "Other reason"
                  ? "Specify Your Reason *"
                  : "Additional Details (optional)"}
              </label>
              <textarea
                id="cancel-extra-note"
                value={cancelCustomNote}
                onChange={(e) => setCancelCustomNote(e.target.value)}
                placeholder="Tell MiniLikha Admin why you need to cancel..."
                required={cancelReasonChoice === "Other reason"}
              />

              {cancelError && (
                <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600">
                  {cancelError}
                </p>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={submittingCancel}
                  onClick={() => setCancellingOrder(null)}
                  className="secondary-button mt-0 flex-1 py-3 text-xs"
                >
                  Keep Order
                </button>
                <button
                  type="submit"
                  disabled={submittingCancel}
                  className="flex-1 rounded-xl bg-rose-600 py-3 text-xs font-bold text-white shadow-md shadow-rose-500/25 transition hover:bg-rose-700 disabled:opacity-60"
                >
                  {submittingCancel ? "Cancelling..." : "Confirm Cancel"}
                </button>
              </div>
            </form>
          </section>
        </>
      )}

      {/* Inline Guest Auth Modal */}
      {authModalOpen && (
        <>
          <button
            className="cart-backdrop"
            aria-label="Close sign in"
            onClick={() => setAuthModalOpen(false)}
          />
          <section
            className="checkout-dialog max-w-md"
            role="dialog"
            aria-modal="true"
            aria-label="Customer sign in"
          >
            <div className="checkout-heading">
              <div>
                <p className="eyebrow">Save your orders</p>
                <h2>
                  {authMode === "login"
                    ? "Sign in to your account"
                    : "Create customer account"}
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
            <form onSubmit={handleInlineAuth} className="space-y-3">
              {authMode === "register" && (
                <>
                  <label htmlFor="inline-name">Full name</label>
                  <input
                    id="inline-name"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    placeholder="Amelia Reyes"
                    required
                  />
                  <label htmlFor="inline-phone">Phone number</label>
                  <input
                    id="inline-phone"
                    value={authPhone}
                    onChange={(e) => setAuthPhone(e.target.value)}
                    placeholder="09181112233"
                  />
                </>
              )}
              <label htmlFor="inline-email">Email</label>
              <input
                id="inline-email"
                type="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                required
              />
              <label htmlFor="inline-pass">Password</label>
              <input
                id="inline-pass"
                type="password"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                required
              />
              {authError && (
                <p className="form-notice text-rose-600">{authError}</p>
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
                    : "Create account"}
              </button>
              <button
                type="button"
                className="secondary-button w-full py-2.5"
                onClick={() => {
                  setAuthError("")
                  setAuthMode(authMode === "login" ? "register" : "login")
                }}
              >
                {authMode === "login"
                  ? "New to MiniLikha? Create an account"
                  : "Already have an account? Sign in"}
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
            className="checkout-dialog max-w-lg"
            role="dialog"
            aria-modal="true"
            aria-label="Edit profile and shipping address"
          >
            <div className="checkout-heading">
              <div>
                <p className="eyebrow">Account Credentials</p>
                <h2>Profile & Shipping Address</h2>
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
                  })
                  const token = localStorage.getItem("minilikha_token") || ""
                  onAuthSuccess(res.user, token)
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
              <label htmlFor="prof-barangay">Barangay</label>
              <input
                id="prof-barangay"
                name="barangay"
                defaultValue={user.barangay}
              />
              <div className="checkout-field-row">
                <div>
                  <label htmlFor="prof-city">City</label>
                  <input
                    id="prof-city"
                    name="city"
                    defaultValue={user.city}
                  />
                </div>
                <div>
                  <label htmlFor="prof-province">Province</label>
                  <input
                    id="prof-province"
                    name="province"
                    defaultValue={user.province}
                  />
                </div>
              </div>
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
