import { PasswordField } from "./components/PasswordField"
import { FormEvent, useEffect, useState } from "react"
import { api, getStoredToken, isAdminRoute, setStoredToken } from "./api"
import { AdminPortal } from "./components/AdminPortal"
import { Storefront } from "./components/Storefront"
import type { User } from "./types"

/* ============================================================================
   1. CUSTOMER LOGIN / SIGN-UP / PASSWORD RESET PAGE ("/") — Glass Pink Theme
   ============================================================================ */
function CustomerLoginScreen({
  onAuthSuccess,
  onGuestBrowse,
}: {
  onAuthSuccess: (user: User, token: string) => void
  onGuestBrowse: () => void
}) {
  const [mode, setMode] = useState<"login" | "register" | "reset">("login")
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [street, setStreet] = useState("")
  const [barangay, setBarangay] = useState("")
  const [city, setCity] = useState("")
  const [province, setProvince] = useState("")
  const [postalCode, setPostalCode] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [verification, setVerification] = useState("")
  const [newResetPassword, setNewResetPassword] = useState("")
  const [confirmResetPassword, setConfirmResetPassword] = useState("")
  const [error, setError] = useState("")
  const [successMsg, setSuccessMsg] = useState("")
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError("")
    setSuccessMsg("")
    setLoading(true)
    try {
      if (mode === "login") {
        const res = await api.login(email, password)
        if (res.user.role !== "customer") {
          throw new Error(
            "Admin and staff accounts must sign in on the Admin Login page (/admin).",
          )
        }
        onAuthSuccess(res.user, res.token)
      } else if (mode === "register") {
        const res = await api.register({
          name,
          email,
          password,
          phone,
          street,
          barangay,
          city,
          province,
          postal_code: postalCode,
        })
        onAuthSuccess(res.user, res.token)
      } else {
        if (newResetPassword.length < 6) {
          throw new Error("New password must be at least 6 characters.")
        }
        if (newResetPassword !== confirmResetPassword) {
          throw new Error("New password and confirmation do not match.")
        }
        const res = await api.resetPassword({
          email,
          verification,
          newPassword: newResetPassword,
          scope: "customer",
        })
        setSuccessMsg(res.message)
        setPassword(newResetPassword)
        setNewResetPassword("")
        setConfirmResetPassword("")
        setVerification("")
        setMode("login")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="login-page">
      <section
        className={`login-card ${mode === "register" ? "login-card--wide" : ""}`}
        aria-labelledby="login-heading"
      >
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              if (mode !== "login") {
                setMode("login")
                setError("")
                setSuccessMsg("")
              } else {
                onGuestBrowse()
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#f5bfd8] bg-white/75 px-3 py-1.5 text-xs font-bold text-[#6b274e] shadow-sm transition hover:bg-white hover:text-[#be185d]"
          >
            <span aria-hidden="true">←</span>
            {mode !== "login" ? "Back" : "Back to Shop"}
          </button>
        </div>
        <div className="brand">
          <img src="/assets/brand/minilikha-logo.png" alt="MiniLikha" />
        </div>
        <h1 id="login-heading">
          {mode === "login"
            ? "MiniLikha Customer Shop"
            : mode === "register"
              ? "Create Customer Account"
              : "Reset Customer Password"}
        </h1>

        <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-white/80 bg-white/55 p-1 backdrop-blur-md">
          <button
            type="button"
            onClick={() => {
              setMode("login")
              setError("")
            }}
            className={`rounded-lg py-2 text-xs font-bold transition ${mode === "login" || mode === "reset"
              ? "bg-white/90 text-[#be185d] shadow-sm shadow-pink-500/15"
              : "text-[#9d5b7f] hover:text-[#6b274e]"
              }`}
          >
            Customer Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register")
              setError("")
              setSuccessMsg("")
            }}
            className={`rounded-lg py-2 text-xs font-bold transition ${mode === "register"
              ? "bg-white/90 text-[#be185d] shadow-sm shadow-pink-500/15"
              : "text-[#9d5b7f] hover:text-[#6b274e]"
              }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {mode === "register" && (
            <>
              <div className="login-field-grid">
                <div>
                  <label htmlFor="reg-name">Full Name</label>
                  <input
                    id="reg-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Juan Dela Cruz"
                    autoComplete="name"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="reg-phone">Phone Number</label>
                  <input
                    id="reg-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="09171234567"
                    autoComplete="tel"
                    required
                  />
                </div>
              </div>
              <div className="login-field-grid">
                <div>
                  <label htmlFor="reg-street">Street / House No.</label>
                  <input
                    id="reg-street"
                    value={street}
                    onChange={(e) => setStreet(e.target.value)}
                    placeholder="45 Sampaguita St"
                    autoComplete="street-address"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="reg-brgy">Barangay</label>
                  <input
                    id="reg-brgy"
                    value={barangay}
                    onChange={(e) => setBarangay(e.target.value)}
                    placeholder="Brgy. San Antonio"
                    required
                  />
                </div>
              </div>
              <div className="login-field-grid login-field-grid--three">
                <div>
                  <label htmlFor="reg-city">City</label>
                  <input
                    id="reg-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Pasig"
                    autoComplete="address-level2"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="reg-province">Province</label>
                  <input
                    id="reg-province"
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    placeholder="Metro Manila"
                    autoComplete="address-level1"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="reg-postal">Postal Code</label>
                  <input
                    id="reg-postal"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="1605"
                    autoComplete="postal-code"
                    required
                  />
                </div>
              </div>
            </>
          )}

          <label htmlFor="email">Email Address</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />

          {mode === "reset" ? (
            <>
              <label htmlFor="reset-verify">
                Identity Verification (Registered Full Name or Last 4 Phone Digits)
              </label>
              <input
                id="reset-verify"
                value={verification}
                onChange={(e) => setVerification(e.target.value)}
                placeholder="Enter your full name or last 4 phone digits"
                required
              />
              <label htmlFor="reset-new-pass">New Password (min 6 chars)</label>
              <input
                id="reset-new-pass"
                type="password"
                value={newResetPassword}
                onChange={(e) => setNewResetPassword(e.target.value)}
                placeholder="Enter new password"
                autoComplete="new-password"
                required
              />
              <label htmlFor="reset-confirm-pass">Confirm New Password</label>
              <input
                id="reset-confirm-pass"
                type="password"
                value={confirmResetPassword}
                onChange={(e) => setConfirmResetPassword(e.target.value)}
                placeholder="Re-enter new password"
                autoComplete="new-password"
                required
              />
            </>
          ) : (
            <>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="password" className="mb-0">
                  {mode === "register" ? "Create Password (min 6 chars)" : "Password"}
                </label>
                {mode === "login" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("reset")
                      setError("")
                      setSuccessMsg("")
                    }}
                    className="text-[11px] font-bold text-[#be185d] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <PasswordField
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  mode === "register"
                    ? "At least 6 characters"
                    : "Enter your password"
                }
                autoComplete={
                  mode === "register" ? "new-password" : "current-password"
                }
                minLength={mode === "register" ? 6 : undefined}
                required
              />
            </>
          )}

          {error && (
            <p className="form-notice text-rose-600" role="alert">
              {error}
              {error.includes("/admin") && (
                <a href="/admin" className="ml-1 font-bold underline">Open Admin Login</a>
              )}
            </p>
          )}
          {successMsg && (
            <p
              className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-2 text-xs font-semibold text-emerald-700"
              role="status"
            >
              {successMsg}
            </p>
          )}

          <button
            className="primary-button login-button"
            type="submit"
            disabled={loading}
          >
            {loading
              ? mode === "login" ? "Connecting…" : "Please wait..."
              : mode === "login"
                ? "Sign in to Shop"
                : mode === "register"
                  ? "Create Account & Shop"
                  : "Verify & Reset Password"}
          </button>

          {mode === "reset" && (
            <button
              type="button"
              onClick={() => {
                setMode("login")
                setError("")
              }}
              className="mt-2 w-full rounded-xl border border-[#f5bfd8] bg-white/70 py-2.5 text-xs font-bold text-[#6b274e] transition hover:bg-white"
            >
              Back to Customer Sign In
            </button>
          )}
        </form>

        {mode === "login" ? (
          <p className="mt-3.5 text-center text-xs text-[#7c385e]">
            New to MiniLikha?{" "}
            <button
              type="button"
              onClick={() => {
                setMode("register")
                setError("")
                setSuccessMsg("")
              }}
              className="font-bold text-[#be185d] underline-offset-2 hover:underline"
            >
              Create a customer account
            </button>
          </p>
        ) : mode === "register" ? (
          <p className="mt-3.5 text-center text-xs text-[#7c385e]">
            Already have an account?{" "}
            <button
              type="button"
              onClick={() => {
                setMode("login")
                setError("")
              }}
              className="font-bold text-[#be185d] underline-offset-2 hover:underline"
            >
              Sign in here
            </button>
          </p>
        ) : null}

        <button className="guest-link" type="button" onClick={onGuestBrowse}>
          Continue to shop as guest
        </button>
        <p className="copyright">Copyright © 2026 MiniLikha Handmade Beadwork</p>
      </section>
    </main>
  )
}

/* ============================================================================
   2. SEPARATE ADMIN & STAFF LOGIN PAGE ("/admin") — Glass Pink Theme
   ============================================================================ */
function AdminLoginScreen({
  onAuthSuccess,
}: {
  onAuthSuccess: (user: User, token: string) => void
}) {
  const [mode, setMode] = useState<"login" | "reset">("login")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [verification, setVerification] = useState("")
  const [newResetPassword, setNewResetPassword] = useState("")
  const [confirmResetPassword, setConfirmResetPassword] = useState("")
  const [error, setError] = useState("")
  const [successMsg, setSuccessMsg] = useState("")
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError("")
    setSuccessMsg("")
    setLoading(true)
    try {
      if (mode === "login") {
        const res = await api.login(email, password)
        if (res.user.role !== "admin" && res.user.role !== "staff") {
          throw new Error(
            "Access denied. Customer accounts must sign in on the Customer Shop (/).",
          )
        }
        onAuthSuccess(res.user, res.token)
      } else {
        if (newResetPassword.length < 6) {
          throw new Error("New password must be at least 6 characters.")
        }
        if (newResetPassword !== confirmResetPassword) {
          throw new Error("New password and confirmation do not match.")
        }
        const res = await api.resetPassword({
          email,
          verification,
          newPassword: newResetPassword,
          scope: "admin",
        })
        setSuccessMsg(res.message)
        setPassword(newResetPassword)
        setNewResetPassword("")
        setConfirmResetPassword("")
        setVerification("")
        setMode("login")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="admin-login-page">
      <section className="admin-login-card" aria-labelledby="admin-login-heading">
        <div className="mb-2 flex items-center justify-between">
          {mode !== "login" ? (
            <button
              type="button"
              onClick={() => {
                setMode("login")
                setError("")
                setSuccessMsg("")
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#f5bfd8] bg-white/75 px-3 py-1.5 text-xs font-bold text-[#6b274e] shadow-sm transition hover:bg-white hover:text-[#be185d]"
            >
              <span aria-hidden="true">←</span> Back
            </button>
          ) : (
            <a
              href="/"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#f5bfd8] bg-white/75 px-3 py-1.5 text-xs font-bold text-[#6b274e] no-underline shadow-sm transition hover:bg-white hover:text-[#be185d]"
            >
              <span aria-hidden="true">←</span> Back to Shop
            </a>
          )}
        </div>
        <div className="mb-4 flex justify-center">
          <img
            src="/assets/brand/minilikha-logo.png"
            alt="MiniLikha"
            className="h-auto w-44"
          />
        </div>
        <div className="mb-6 text-center">
          <span className="inline-block rounded-full border border-white/80 bg-white/65 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#be185d] backdrop-blur-sm">
            Beads Organization System
          </span>
          <h1
            id="admin-login-heading"
            className="mt-2.5 text-lg font-bold text-[#4a1936]"
          >
            {mode === "login"
              ? "Admin & Staff Sign In"
              : "Recover Studio Account"}
          </h1>
          <p className="mt-1 text-xs text-[#9d5b7f]">
            Authorized studio account only. No public sign-up.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-xs font-bold text-[#6b274e]">
            Studio Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="angel.lou.castro@minilikha.com"
              className="h-12 rounded-xl border border-[#f5bfd8] bg-white/70 px-3.5 text-sm text-[#4a1936] backdrop-blur-sm outline-none transition focus:border-[#ec4899] focus:bg-white/95 focus:ring-4 focus:ring-[#ec4899]/18"
              required
            />
          </label>

          {mode === "login" ? (
            <div className="flex flex-col gap-1.5 text-xs font-bold text-[#6b274e]">
              <span className="flex items-center justify-between">
                <label htmlFor="admin-password">Password</label>
                <button
                  type="button"
                  onClick={() => {
                    setMode("reset")
                    setShowPassword(false)
                    setError("")
                    setSuccessMsg("")
                  }}
                  className="text-[11px] font-bold text-[#be185d] hover:underline"
                >
                  Forgot password?
                </button>
              </span>
              <div className="relative">
              <input
                id="admin-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-12 w-full rounded-xl border border-[#f5bfd8] bg-white/70 pl-3.5 pr-12 text-sm text-[#4a1936] backdrop-blur-sm outline-none transition focus:border-[#ec4899] focus:bg-white/95 focus:ring-4 focus:ring-[#ec4899]/18"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                aria-controls="admin-password"
                title={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-[#9d5b7f] transition hover:text-[#be185d] focus-visible:outline-2 focus-visible:outline-[#be185d]"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                  <circle cx="12" cy="12" r="3" />
                  {!showPassword && <path d="m3 3 18 18" />}
                </svg>
              </button>
              </div>
            </div>
          ) : (
            <>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-[#6b274e]">
                Verification (Registered Full Name or Last 4 Phone Digits)
                <input
                  value={verification}
                  onChange={(e) => setVerification(e.target.value)}
                  placeholder="e.g. Angel Lou Castro or 4567"
                  className="h-11 rounded-xl border border-[#f5bfd8] bg-white/70 px-3.5 text-sm text-[#4a1936] outline-none focus:border-[#ec4899] focus:bg-white/95"
                  required
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-[#6b274e]">
                New Password (min 6 chars)
                <input
                  type="password"
                  value={newResetPassword}
                  onChange={(e) => setNewResetPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="h-11 rounded-xl border border-[#f5bfd8] bg-white/70 px-3.5 text-sm text-[#4a1936] outline-none focus:border-[#ec4899] focus:bg-white/95"
                  required
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-[#6b274e]">
                Confirm New Password
                <input
                  type="password"
                  value={confirmResetPassword}
                  onChange={(e) => setConfirmResetPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="h-11 rounded-xl border border-[#f5bfd8] bg-white/70 px-3.5 text-sm text-[#4a1936] outline-none focus:border-[#ec4899] focus:bg-white/95"
                  required
                />
              </label>
            </>
          )}

          {error && (
            <p
              className="rounded-lg bg-rose-50/90 px-3 py-2 text-xs font-semibold text-rose-600"
              role="alert"
            >
              {error}
            </p>
          )}
          {successMsg && (
            <p
              className="rounded-lg bg-emerald-50/90 px-3 py-2 text-xs font-semibold text-emerald-700"
              role="status"
            >
              {successMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="primary-button mt-1 h-12 w-full text-sm disabled:opacity-60"
          >
            {loading
              ? "Please wait..."
              : mode === "login"
                ? "Sign in to Admin Portal"
                : "Verify & Reset Password"}
          </button>

          {mode === "reset" && (
            <button
              type="button"
              onClick={() => {
                setMode("login")
                setError("")
              }}
              className="rounded-xl border border-[#f5bfd8] bg-white/70 py-2.5 text-xs font-bold text-[#6b274e] transition hover:bg-white"
            >
              ← Back to Sign In
            </button>
          )}
        </form>

        <p className="mt-5 text-center text-[11px] text-[#9d5b7f]">
          Copyright © 2026 MiniLikha Studio Admin
        </p>
      </section>
    </main>
  )
}

/* ============================================================================
   ROOT ROUTER: "/admin" -> Admin Portal | "/" -> Customer Storefront
   ============================================================================ */
function AdminRouteApp() {
  const [user, setUser] = useState<User | null>(null)
  const [checkingSession, setCheckingSession] = useState(true)

  useEffect(() => {
    const token = getStoredToken("admin")
    if (!token) {
      setCheckingSession(false)
      return
    }
    api
      .me()
      .then((res) => {
        if (res.user.role !== "admin" && res.user.role !== "staff") {
          setStoredToken("", "admin")
          return
        }
        setUser(res.user)
      })
      .catch(() => {
        setStoredToken("", "admin")
      })
      .finally(() => {
        setCheckingSession(false)
      })
  }, [])

  const handleAuthSuccess = (nextUser: User, token: string) => {
    setStoredToken(token, "admin")
    setUser(nextUser)
  }

  const handleSignOut = () => {
    setStoredToken("", "admin")
    setUser(null)
  }

  if (checkingSession) {
    return (
      <main className="admin-login-page">
        <p className="text-sm font-semibold text-[#be185d]">
          Loading Admin Portal...
        </p>
      </main>
    )
  }

  if (user) {
    return (
      <AdminPortal
        user={user}
        onUserUpdate={setUser}
        onSignOut={handleSignOut}
      />
    )
  }

  return <AdminLoginScreen onAuthSuccess={handleAuthSuccess} />
}

function CustomerRouteApp() {
  const [user, setUser] = useState<User | null>(null)
  const [guestMode, setGuestMode] = useState(false)
  const [checkingSession, setCheckingSession] = useState(true)

  useEffect(() => {
    const token = getStoredToken("customer")
    if (!token) {
      setCheckingSession(false)
      return
    }
    api
      .me()
      .then((res) => {
        if (res.user.role !== "customer") {
          setStoredToken("", "customer")
          return
        }
        setUser(res.user)
      })
      .catch(() => {
        setStoredToken("", "customer")
      })
      .finally(() => {
        setCheckingSession(false)
      })
  }, [])

  const handleAuthSuccess = (nextUser: User, token: string) => {
    setStoredToken(token, "customer")
    setUser(nextUser)
    setGuestMode(false)
  }

  const handleSignOut = () => {
    setStoredToken("", "customer")
    setUser(null)
    setGuestMode(false)
  }

  if (checkingSession) {
    return (
      <main className="login-page">
        <p className="text-sm font-semibold text-[#be185d]">
          Loading MiniLikha Shop...
        </p>
      </main>
    )
  }

  if (user || guestMode) {
    return (
      <Storefront
        user={user}
        onAuthSuccess={handleAuthSuccess}
        onSignOut={handleSignOut}
      />
    )
  }

  return (
    <CustomerLoginScreen
      onAuthSuccess={handleAuthSuccess}
      onGuestBrowse={() => setGuestMode(true)}
    />
  )
}

export default function App() {
  const [adminView, setAdminView] = useState(() => isAdminRoute())

  useEffect(() => {
    const syncRoute = () => setAdminView(isAdminRoute())
    window.addEventListener("popstate", syncRoute)
    return () => window.removeEventListener("popstate", syncRoute)
  }, [])

  return adminView ? <AdminRouteApp /> : <CustomerRouteApp />
}
