import { FormEvent, useEffect, useState } from "react"
import { api, getStoredToken, setStoredToken } from "./api"
import { AdminPortal } from "./components/AdminPortal"
import { Storefront } from "./components/Storefront"
import type { User } from "./types"

function LoginScreen({
  onAuthSuccess,
  onGuestBrowse,
}: {
  onAuthSuccess: (user: User, token: string) => void
  onGuestBrowse: () => void
}) {
  const [mode, setMode] = useState<"login" | "register">("login")
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [street, setStreet] = useState("")
  const [barangay, setBarangay] = useState("")
  const [city, setCity] = useState("")
  const [province, setProvince] = useState("")
  const [postalCode, setPostalCode] = useState("")
  const [email, setEmail] = useState("amelia@minilikha.com")
  const [password, setPassword] = useState("customer123")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError("")
    setLoading(true)
    try {
      if (mode === "login") {
        const res = await api.login(email, password)
        onAuthSuccess(res.user, res.token)
      } else {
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
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-heading">
        <div className="brand">
          <img src="/assets/brand/minilikha-logo.png" alt="MiniLikha" />
        </div>
        <h1 id="login-heading">
          {mode === "login" ? "MiniLikha Portal" : "Create Customer Account"}
        </h1>

        <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-[#f5f9ff] p-1">
          <button
            type="button"
            onClick={() => {
              setMode("login")
              setError("")
            }}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              mode === "login"
                ? "bg-white text-[#152d5b] shadow-sm"
                : "text-[#5f789d]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register")
              setError("")
              setEmail("")
              setPassword("")
            }}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              mode === "register"
                ? "bg-white text-[#152d5b] shadow-sm"
                : "text-[#5f789d]"
            }`}
          >
            Customer Sign Up
          </button>
        </div>

        {mode === "register" && (
          <p className="mb-3 rounded-lg bg-[#f5f9ff] px-3 py-2 text-center text-[11px] font-medium text-[#456987]">
            Only customers can sign up. Admin uses the single studio account.
          </p>
        )}

        <form onSubmit={handleSubmit}>
          {mode === "register" && (
            <>
              <label htmlFor="reg-name">Full Name</label>
              <input
                id="reg-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Juan Dela Cruz"
                required
              />
              <label htmlFor="reg-phone">Phone Number</label>
              <input
                id="reg-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="09171234567"
                required
              />
              <label htmlFor="reg-street">Street / House No.</label>
              <input
                id="reg-street"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                placeholder="45 Sampaguita St"
                required
              />
              <label htmlFor="reg-brgy">Barangay</label>
              <input
                id="reg-brgy"
                value={barangay}
                onChange={(e) => setBarangay(e.target.value)}
                placeholder="Brgy. San Antonio"
                required
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="reg-city">City</label>
                  <input
                    id="reg-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Pasig"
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
                    required
                  />
                </div>
              </div>
              <label htmlFor="reg-postal">Postal Code</label>
              <input
                id="reg-postal"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="1605"
                required
              />
            </>
          )}
          <label htmlFor="email">Email Address</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          {error && (
            <p className="form-notice text-rose-600" role="alert">
              {error}
            </p>
          )}

          <button
            className="primary-button login-button"
            type="submit"
            disabled={loading}
          >
            {loading
              ? "Signing in..."
              : mode === "login"
                ? "Sign in to Portal"
                : "Create Account & Shop"}
          </button>
        </form>

        {mode === "login" && (
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setEmail("amelia@minilikha.com")
                setPassword("customer123")
              }}
              className="flex-1 rounded-lg border border-[#bed7ff] bg-[#f5f9ff] px-2.5 py-2 text-[11px] font-semibold text-[#152d5b] hover:bg-[#eaf3ff]"
            >
              Demo Customer
            </button>
            <button
              type="button"
              onClick={() => {
                setEmail("angel.lou.castro@minilikha.com")
                setPassword("minilikha")
              }}
              className="flex-1 rounded-lg border border-[#bed7ff] bg-[#f5f9ff] px-2.5 py-2 text-[11px] font-semibold text-[#3447d8] hover:bg-[#eaf3ff]"
            >
              Demo Admin
            </button>
          </div>
        )}

        <button className="guest-link" type="button" onClick={onGuestBrowse}>
          Continue to shop as guest
        </button>
        <p className="copyright">Copyright © 2026 MiniLikha Support</p>
      </section>
    </main>
  )
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [guestMode, setGuestMode] = useState(false)
  const [checkingSession, setCheckingSession] = useState(true)

  useEffect(() => {
    const token = getStoredToken()
    if (!token) {
      setCheckingSession(false)
      return
    }
    api
      .me()
      .then((res) => {
        setUser(res.user)
      })
      .catch(() => {
        setStoredToken("")
      })
      .finally(() => {
        setCheckingSession(false)
      })
  }, [])

  const handleAuthSuccess = (nextUser: User, token: string) => {
    setStoredToken(token)
    setUser(nextUser)
    setGuestMode(false)
  }

  const handleSignOut = () => {
    setStoredToken("")
    setUser(null)
    setGuestMode(false)
  }

  if (checkingSession) {
    return (
      <main className="login-page">
        <p className="text-sm font-semibold text-[#152d5b]">
          Loading MiniLikha...
        </p>
      </main>
    )
  }

  if (user && (user.role === "admin" || user.role === "staff")) {
    return (
      <AdminPortal
        user={user}
        onUserUpdate={setUser}
        onSignOut={handleSignOut}
      />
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
    <LoginScreen
      onAuthSuccess={handleAuthSuccess}
      onGuestBrowse={() => setGuestMode(true)}
    />
  )
}
