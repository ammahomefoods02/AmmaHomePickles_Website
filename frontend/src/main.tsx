import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import PremiumCatalog from "./components/catalog/PremiumCatalog";
import "./components/catalog/PremiumCatalog.css";
import { createRoot } from "react-dom/client";
import { GoogleOAuthProvider, GoogleLogin } from "@react-oauth/google";
import {
  BrowserRouter,
  useNavigate,
  useLocation,
  useParams,
  Link,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import {
  ShoppingCart,
  User,
  Search,
  Menu as MenuIcon,
  X,
  Truck,
  Heart,
  ChevronRight,
  Plus,
  Minus,
  MapPin,
  MapPinned,
  Mail,
  Phone,
  MessageCircle,
  PackageCheck,
  ShieldCheck,
  Clock,
  Star,
  LogOut,
  LayoutDashboard,
  Boxes,
  Users,
  Receipt,
  RefreshCw,
  Image as ImageIcon,
  ArrowRight,
   TrendingUp,
  ShoppingBag,
  IndianRupee,
  UsersRound,
  Clock3,
  CheckCircle2,
  Package,
  CircleAlert,
  CreditCard,
  Activity,
  Database,
  ChevronUp,
  UserPlus,
  KeyRound,
  MessagesSquare,
  Monitor,
  ChevronDown,
  Sparkles,
  WifiOff,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import "./style.css";
import { formatINR } from "./lib/currency";
import PremiumCheckout from "./pages/Checkout";
import BulkQuoteCheckout from "./pages/BulkQuoteCheckout";
import BulkOrder from "./pages/BulkOrder";
import PremiumSuccess from "./pages/OrderSuccess";
import PremiumTrackOrder from "./pages/TrackOrder";
import PremiumOrderDetails from "./pages/OrderDetails";
import DeliveryDetails from "./pages/DeliveryDetails";
import ForgotPassword from "./pages/ForgotPassword";
import VerifyOTP from "./pages/VerifyOTP";
import ResetPassword from "./pages/ResetPassword";
import PasswordSuccess from "./pages/PasswordSuccess";
import SEO from "./components/SEO";
import { CampaignExperience, CampaignStudio, GlobalFestiveEffects, PushOptIn } from "./components/CampaignSuite";
import WhatsAppAutomationPanel from "./components/admin/WhatsAppAutomation";
import HomeContentManager from "./components/admin/HomeContentManager";
import BulkOrdersAdmin from "./components/admin/BulkOrdersAdmin";

const configuredApi = String(import.meta.env.VITE_API_URL || "").trim();
const unsafeProductionApi = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(configuredApi) || /\.onrender\.com(?:\/|$)/i.test(configuredApi);
const API = (import.meta.env.PROD && unsafeProductionApi ? "https://api.ammahomepickles.in/api" : configuredApi || (import.meta.env.DEV ? "http://localhost:8000/api" : "https://api.ammahomepickles.in/api")).replace(/\/$/, "");
function formatIST(value: any): string {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

function formatISTShort(value: any): string {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}
type UserT = {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  marketing_opt_in?: boolean;
};
type Product = {
  _id: string;
  name: string;
  subtitle?: string;
  description?: string;
  category: string;
  images: string[];
  variants: { weight: string; price: number; regular_price?: number }[];
  prices?: { weight: string; price: number }[];
  offer_active?: boolean;
  offer_start_at?: string;
  offer_end_at?: string;
  offer_label?: string;
  is_active: boolean;
  featured: boolean;
  show_home: boolean;
  show_gallery: boolean;
  gallery_order: number;
  reviews?: number;
  rating?: number;
  stock?: number;
};
type CartItem = {
  product: Product;
  weight: string;
  price: number;
  quantity: number;
};

function offerIsLive(product: any, at = new Date()) {
  if (!product?.offer_active) return false;
  const start = product.offer_start_at ? new Date(product.offer_start_at).getTime() : 0;
  const end = product.offer_end_at ? new Date(product.offer_end_at).getTime() : Number.POSITIVE_INFINITY;
  return (!start || at.getTime() >= start) && at.getTime() <= end;
}
function variantPricing(product: any, variant: any, at = new Date()) {
  const sale = Math.max(0, Number(variant?.price || 0));
  const regular = Math.max(0, Number(variant?.regular_price || 0));
  const live = offerIsLive(product, at) && regular > sale;
  if (product?.offer_active && regular > sale && !live) return { price: regular, regularPrice: regular, saved: 0, percent: 0, live: false };
  return { price: sale, regularPrice: live ? regular : sale, saved: live ? regular - sale : 0, percent: live && regular ? Math.round((regular - sale) * 100 / regular) : 0, live };
}

let csrfToken: string | null = sessionStorage.getItem("ahf:csrf") || null;
// These flags let protected API requests notify the app when the server session expires.
let hasAuthenticatedBrowserSession = false;
let sessionExpiryHandled = false;
// Prevent an older initial /auth/me request from overwriting a newer login/logout.
let authStateRevision = 0;
const notifySessionExpiry = (path: string, status: number) => {
  if (status !== 401 || !hasAuthenticatedBrowserSession || sessionExpiryHandled || path.startsWith("/auth/")) return;
  window.dispatchEvent(new CustomEvent("ahf-session-expired"));
};
const setCsrfToken = (value: string | null) => { csrfToken = value; if (value) sessionStorage.setItem("ahf:csrf", value); else sessionStorage.removeItem("ahf:csrf"); };
async function api(path: string, opts: any = {}) {
  const method = String(opts.method || "GET").toUpperCase();
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (!(opts.body instanceof FormData) && opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) headers["X-CSRF-Token"] = csrfToken;
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { ...opts, headers, credentials: "include" });
  } catch (error) {
    window.dispatchEvent(new CustomEvent("ahf:network-error", {
      detail: { message: navigator.onLine
        ? "Something went wrong connecting to Amma Home Foods. Check your internet or Wi-Fi and try again."
        : "No internet connection. Please connect to Wi-Fi or mobile data and try again." },
    }));
    throw error;
  }
  if (res.ok) {
    window.dispatchEvent(new Event("ahf:network-recovered"));
  } else if (res.status >= 500) {
    window.dispatchEvent(new CustomEvent("ahf:network-error", {
      detail: { message: "Amma Home Foods is temporarily unavailable. Please try again in a moment." },
    }));
  }

  let data: any = null;

  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (typeof data?.csrf_token === "string") setCsrfToken(data.csrf_token);

  if (!res.ok) {
    notifySessionExpiry(path, res.status);
    const error: any = new Error(
      typeof data?.detail === "string"
        ? data.detail
        : typeof data?.message === "string"
          ? data.message
          : "Request failed"
    );
    error.status = res.status;
    throw error;
  }

  const normalizeProduct = (p: any): Product => ({
    ...p,

    images: p.images?.length
      ? p.images
      : p.image
        ? [p.image]
        : [],

    variants: Array.isArray(p.prices) && p.prices.length
      ? p.prices.map((priceEntry: any) => {
          const old = (p.variants || []).find((v: any) => String(v.weight) === String(priceEntry.weight));
          return { weight: priceEntry.weight, price: Number(priceEntry.price || 0), regular_price: Number(old?.regular_price || 0) };
        })
      : p.variants?.length
        ? p.variants
        : Object.entries(p.prices || {}).map(([weight, price]) => ({ weight, price: Number(price) })),
  });

  if (
    path.startsWith("/products") &&
    Array.isArray(data)
  ) {
    return data.map(normalizeProduct);
  }

  if (
    path.startsWith("/products/") &&
    data?._id
  ) {
    return normalizeProduct(data);
  }

  return data;
}

async function apiBlob(path: string) {
  const res = await fetch(`${API}${path}`, { credentials: "include" });
  if (!res.ok) {
    notifySessionExpiry(path, res.status);
    throw new Error("Could not download file");
  }
  return res.blob();
}

const AppCtx = createContext<any>(null);

type ToastState = { type: "success" | "error" | "info"; message: string } | null;
function SiteToast() {
  const [toast, setToast] = useState<ToastState>(null);
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      setToast({ type: detail.type === "error" ? "error" : detail.type === "info" ? "info" : "success", message: String(detail.message || "") });
      window.setTimeout(() => setToast(null), 3200);
    };
    window.addEventListener("ahf-toast", handler);
    return () => window.removeEventListener("ahf-toast", handler);
  }, []);
  if (!toast) return null;
  const error = toast.type === "error";
  return (
    <AnimatePresence>
      <motion.div initial={{ opacity: 0, y: -18, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12, scale: .97 }} transition={{ duration: .22 }} style={{ position: "fixed", top: 22, left: "50%", transform: "translateX(-50%)", zIndex: 99999, minWidth: 280, maxWidth: "calc(100vw - 32px)", padding: "13px 18px", borderRadius: 14, display: "flex", alignItems: "center", gap: 10, background: error ? "#fff4f2" : "#effaf2", color: error ? "#9d2f24" : "#17653d", border: `1px solid ${error ? "#f1c9c3" : "#c9e5d2"}`, boxShadow: "0 14px 40px rgba(20,50,35,.18)", fontWeight: 700, fontSize: 14 }} role="status">
        <span style={{ fontSize: 18 }}>{error ? "✕" : "✓"}</span><span>{toast.message}</span>
      </motion.div>
    </AnimatePresence>
  );
}
function NetworkStatusBanner() {
  const [message, setMessage] = useState("");
  useEffect(() => {
    const offline = () => setMessage("No internet connection. Please connect to Wi-Fi or mobile data and try again.");
    const online = () => setMessage("");
    const failed = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail || {};
      setMessage(detail.message || "Something went wrong connecting to Amma Home Foods. Check your internet connection and try again.");
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    window.addEventListener("ahf:network-error", failed);
    window.addEventListener("ahf:network-recovered", online);
    if (!navigator.onLine) offline();
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      window.removeEventListener("ahf:network-error", failed);
      window.removeEventListener("ahf:network-recovered", online);
    };
  }, []);
  if (!message) return null;
  return (
    <motion.div initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
      role="alert" style={{ position: "fixed", top: 12, left: 12, right: 12, zIndex: 100001, maxWidth: 560, margin: "0 auto", display: "flex", alignItems: "center", gap: 10, padding: "11px 14px", borderRadius: 14, background: "#fff0ef", border: "1px solid #efb9b5", color: "#9d2925", boxShadow: "0 10px 30px rgba(70,20,20,.16)", fontSize: 13, fontWeight: 700 }}>
      <WifiOff size={19} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1, lineHeight: 1.45 }}>{message}</span>
      <button type="button" aria-label="Dismiss network message" onClick={() => setMessage("")} style={{ padding: 4, border: 0, background: "transparent", color: "inherit" }}><X size={17}/></button>
    </motion.div>
  );
}

function showToast(
  message: string,
  type: "success" | "error" | "info" = "success",
) {
  window.dispatchEvent(
    new CustomEvent("ahf-toast", {
      detail: { message, type },
    }),
  );
}
function Provider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserT | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cart, setCart] = useState<CartItem[]>(() =>
    JSON.parse(localStorage.getItem("cart") || "[]"),
  );
  useEffect(() => {
    let active = true;
    const restoreRevision = authStateRevision;
    const restoreSession = async () => {
      try {
        const result: any = await api("/auth/me");
        if (!active || authStateRevision !== restoreRevision) return;
        if (result?.user && !csrfToken) {
          try {
            const recovered: any = await api("/auth/csrf/recover", { method: "POST" });
            if (typeof recovered?.csrf_token === "string") setCsrfToken(recovered.csrf_token);
          } catch {
            // Keep the verified session visible; protected writes can request a fresh login if needed.
          }
        } else if (typeof result?.csrf_token === "string") {
          setCsrfToken(result.csrf_token);
        }
        if (active) setUser(result?.user || null);
      } catch (error) {
        if (active && authStateRevision === restoreRevision) {
          const hadStoredUser = Boolean(localStorage.getItem("user"));
          setUser(null);
          if ((error as any)?.status === 401 && hadStoredUser) {
            localStorage.removeItem("user");
            setCsrfToken(null);
            showToast("Your session has expired. Please log in again.", "error");
          }
        }
      } finally {
        if (active) setAuthReady(true);
      }
    };
    void restoreSession();
    const onStorage = (event: StorageEvent) => {
      if (event.key === "ahf:logout" && event.newValue) {
        authStateRevision += 1;
        setUser(null);
        setCsrfToken(null);
        setAuthReady(true);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => { active = false; window.removeEventListener("storage", onStorage); };
  }, []);
  useEffect(() => {
    hasAuthenticatedBrowserSession = Boolean(user);
    if (user) sessionExpiryHandled = false;
  }, [user]);
  useEffect(() => {
    const handleSessionExpired = () => {
      if (!hasAuthenticatedBrowserSession || sessionExpiryHandled) return;
      sessionExpiryHandled = true;
      authStateRevision += 1;
      hasAuthenticatedBrowserSession = false;
      localStorage.removeItem("user");
      setCsrfToken(null);
      localStorage.setItem("ahf:logout", String(Date.now()));
      setUser(null);
      setAuthReady(true);
      showToast("Your session has expired. Please log in again.", "error");
    };
    window.addEventListener("ahf-session-expired", handleSessionExpired);
    return () => window.removeEventListener("ahf-session-expired", handleSessionExpired);
  }, []);
  useEffect(() => localStorage.setItem("cart", JSON.stringify(cart)), [cart]);
  const add = (p: Product, w: string, quantity = 1) => {
    const canonicalVariants = Array.isArray(p.prices) && p.prices.length
      ? p.prices.map((priceEntry: any) => {
          const old = (p.variants || []).find((x) => String(x.weight) === String(priceEntry.weight));
          return { weight: priceEntry.weight, price: Number(priceEntry.price || 0), regular_price: Number(old?.regular_price || 0) };
        })
      : (p.variants || []);
    const normalizedProduct = { ...p, variants: canonicalVariants } as Product;
    const v = canonicalVariants.find((x: any) => x.weight === w) || canonicalVariants[0];
    if (!v) return;
    const currentPricing = variantPricing(normalizedProduct, v);
    setCart((c) => {
      const i = c.findIndex((x) => x.product._id === p._id && x.weight === w);
      if (i >= 0) {
        const n = [...c];
        n[i] = { ...n[i], product: normalizedProduct, price: currentPricing.price, quantity: n[i].quantity + Math.max(1, Number(quantity) || 1) };
        return n;
      }
      return [...c, { product: normalizedProduct, weight: w, price: currentPricing.price, quantity: Math.max(1, Number(quantity) || 1) }];
    });
    showToast(currentPricing.live ? `${p.name} added · offer applied, save ${formatINR(currentPricing.saved)}.` : `${p.name} added to your cart.`);
  };
  const remove = (id: string, w: string) =>
    setCart((c) => c.filter((x) => !(x.product._id === id && x.weight === w)));
  const qty = (id: string, w: string, d: number) =>
    setCart((c) =>
      c.map((x) =>
        x.product._id === id && x.weight === w
          ? { ...x, quantity: Math.max(1, x.quantity + d) }
          : x,
      ),
    );
  const logout = async () => {
    authStateRevision += 1;
    hasAuthenticatedBrowserSession = false;
    sessionExpiryHandled = true;
    try { await api("/auth/logout", { method: "POST" }); } catch (error) { console.error("Logout notification failed:", error); }
    localStorage.removeItem("user");
    setCsrfToken(null);
    localStorage.setItem("ahf:logout", String(Date.now()));
    setUser(null);
    showToast("Logged out successfully.");
    window.setTimeout(() => window.location.assign("/"), 350);
  };
  const total = cart.reduce((s, x) => {
    const variant = x.product.variants.find((v) => v.weight === x.weight);
    return s + variantPricing(x.product, variant).price * x.quantity;
  }, 0);
  const savings = cart.reduce((s, x) => {
    const variant = x.product.variants.find((v) => v.weight === x.weight);
    const pricing = variantPricing(x.product, variant);
    return s + pricing.saved * x.quantity;
  }, 0);
  return (
    <AppCtx.Provider
      value={{ user, setUser, authReady, cart, add, remove, qty, total, savings, logout }}
    >
      {authReady ? children : <div role="status" aria-live="polite" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, color: "#286744", fontWeight: 700 }}>Restoring your Amma Home Foods session…</div>}
    </AppCtx.Provider>
  );
}
const useApp = () => useContext(AppCtx);

function ScrollToTop() {
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "instant",
    });
  }, [location.pathname]);

  return null;
}
function Nav() {
  const { cart, user } = useApp();
  const loc = useLocation();
  const nav = useNavigate();

  const [servicesOpen, setServicesOpen] = useState(false);

    if (loc.pathname.startsWith("/admin")) {
    return null;
  }

  const cartCount = cart.reduce(
    (sum: number, item: CartItem) => sum + item.quantity,
    0
  );

  const scroll = (id: string) => {
    setServicesOpen(false);

    if (loc.pathname !== "/") {
      sessionStorage.setItem("scroll", id);
      nav("/");
      return;
    }

    document.getElementById(id)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const serviceItems = [
    {
      label: "Home",
      icon: <span>⌂</span>,
      action: () => {
        setServicesOpen(false);
        nav("/");
      },
    },
    {
      label: "Pindi Vantalu",
      icon: <span>✦</span>,
      action: () => {
        setServicesOpen(false);
        nav("/pindi-vantalu");
      },
    },
    {
      label: "Pickles",
      icon: <span>◇</span>,
      action: () => { setServicesOpen(false); nav("/pickles"); },
    },
    {
      label: "Festival Bulk Orders",
      icon: <span>✦</span>,
      action: () => { setServicesOpen(false); nav("/bulk-orders"); },
    },
    {
      label: "Menu",
      icon: <span>☰</span>,
      action: () => scroll("menu"),
    },
    {
      label: "About",
      icon: <span>ⓘ</span>,
      action: () => scroll("about"),
    },
    {
      label: "Gallery",
      icon: <span>▧</span>,
      action: () => scroll("gallery"),
    },
    {
      label: "Contact",
      icon: <span>◉</span>,
      action: () => scroll("contact"),
    },
    {
      label: "Track Order",
      icon: <span>⌁</span>,
      action: () => {
        setServicesOpen(false);
        nav("/track");
      },
    },
  ];

  return (
    <header className="navwrap">

      {/* =====================================================
          DESKTOP NAVIGATION
          ===================================================== */}
      <nav className="desktop-glassnav">

        <Link to="/" className="desktop-brand">
          <img src="/logo.jpg" alt="Amma Home Foods" />
          <span>
            <strong>AMMA HOME FOODS</strong>
            <small>AUTHENTIC TASTE · PURE LOVE</small>
          </span>
        </Link>

        <div className="desktop-links">
          <Link to="/">Home</Link>
          <Link to="/pindi-vantalu">Pindi Vantalu</Link>
          <Link to="/pickles">Pickles</Link>
          <Link to="/bulk-orders" className="festival-nav-link">Festival Bulk Orders</Link>
          <button onClick={() => scroll("about")}>About</button>
          <button onClick={() => scroll("menu")}>Menu</button>
          <button onClick={() => scroll("gallery")}>Gallery</button>
          <button onClick={() => scroll("contact")}>Contact</button>
          <Link to="/track">Track Order</Link>
        </div>

        <div className="desktop-navicons">

          <Link
            to={user ? "/account" : "/login"}
            className="desktop-icon-button"
            aria-label="Account"
          >
            <User size={19} />
          </Link>

          <Link
            to="/cart"
            className={`desktop-icon-button desktop-cart ${
              cartCount > 0 ? "carticon-active" : ""
            }`}
            aria-label={`Cart with ${cartCount} items`}
          >
            <ShoppingCart size={20} />

            {cartCount > 0 && (
              <b className="cart-count-badge">
                {cartCount > 99 ? "99+" : cartCount}
              </b>
            )}
          </Link>

        </div>
      </nav>


      {/* =====================================================
          MOBILE BRAND ROW
          ONLY LOGO + BRAND
          ===================================================== */}
      <div className="mobile-brandbar">

        <Link to="/" className="mobile-brand-link">

          <div className="mobile-logo-shell">
            <img
              src="/logo.jpg"
              alt="Amma Home Foods"
            />
          </div>

          <div className="mobile-brand-copy">
            <strong>AMMA HOME FOODS</strong>
            <span>AUTHENTIC TASTE · PURE LOVE</span>
          </div>

        </Link>

      </div>


      {/* =====================================================
          MOBILE FLOATING NAV
          ===================================================== */}
      <div className="mobile-nav-shell">

        <nav className="mobile-nav">

          <Link
            to="/"
            className={`mobile-nav-item ${
              loc.pathname === "/" ? "mobile-nav-active" : ""
            }`}
          >
            <span className="mobile-nav-icon">
              ⌂
            </span>
            <span>Home</span>
          </Link>


          <button
            type="button"
            className={`mobile-nav-item mobile-services-button ${
              servicesOpen ? "mobile-nav-active" : ""
            }`}
            onClick={() => setServicesOpen((v) => !v)}
            aria-expanded={servicesOpen}
          >
            <span className="mobile-nav-icon">
              ✦
            </span>
            <span>Services</span>
          </button>


          <Link
            to={user ? "/account" : "/login"}
            className="mobile-nav-item mobile-icon-only"
            aria-label="Account"
          >
            <span className="mobile-nav-icon">
              <User size={18} />
            </span>
          </Link>


          <Link
            to="/cart"
            className={`mobile-nav-item mobile-icon-only mobile-cart-button ${
              cartCount > 0 ? "carticon-active" : ""
            }`}
            aria-label={`Cart with ${cartCount} items`}
          >

            <span className="mobile-nav-icon">
              <ShoppingCart size={19} />
            </span>

            {cartCount > 0 && (
              <b className="cart-count-badge mobile-cart-badge">
                {cartCount > 99 ? "99+" : cartCount}
              </b>
            )}

          </Link>

        </nav>


        {/* ===================================================
            MOBILE SERVICES POPUP
            =================================================== */}
        <AnimatePresence>

          {servicesOpen && (
            <motion.div
              className="mobile-services-popup"
              initial={{
                opacity: 0,
                y: -12,
                scale: 0.96,
              }}
              animate={{
                opacity: 1,
                y: 0,
                scale: 1,
              }}
              exit={{
                opacity: 0,
                y: -10,
                scale: 0.97,
              }}
              transition={{
                duration: 0.22,
                ease: [0.2, 0.8, 0.2, 1],
              }}
            >

              <div className="services-popup-head">

                <div>
                  <span>AMMA HOME FOODS</span>
                  <h3>Explore Services</h3>
                </div>

                <button
                  type="button"
                  className="services-close"
                  onClick={() => setServicesOpen(false)}
                  aria-label="Close services"
                >
                  ×
                </button>

              </div>


              <div className="services-grid">

                {serviceItems.map((item) => (
                  <button
                    type="button"
                    key={item.label}
                    className="service-menu-card"
                    onClick={item.action}
                  >

                    <span className="service-menu-icon">
                      {item.icon}
                    </span>

                    <span className="service-menu-text">
                      {item.label}
                    </span>

                    <ChevronRight
                      size={15}
                      className="service-menu-arrow"
                    />

                  </button>
                ))}

              </div>

            </motion.div>
          )}

        </AnimatePresence>

      </div>

    </header>
  );
}
function Footer() {
  const nav = useNavigate();

  const goHomeSection = (id: string) => {
    if (window.location.pathname !== "/") {
      sessionStorage.setItem("scroll", id);
      nav("/");
      return;
    }

    document.getElementById(id)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  return (
    <footer className="premium-footer">

      <div className="footer-gold-wave" />

      <div className="footer-glow footer-glow-one" />
      <div className="footer-glow footer-glow-two" />

      <div className="footer-decor footer-leaf-left">❧</div>
      <div className="footer-decor footer-leaf-right">❧</div>

      <div className="footer-emblem">
        <span>✦</span>
      </div>

      <div className="footer-main">

        {/* BRAND */}
        <div className="footer-brand-block">
          <div className="footer-brand-logo">
            <img src="/logo.jpg" alt="Amma Home Foods" />
            <div>
              <strong>AMMA</strong>
              <span>HOME FOODS</span>
            </div>
          </div>

          <div className="footer-brand-line">
            <span />
            <b>AUTHENTIC TASTE • PURE LOVE</b>
            <span />
          </div>

          <p>
            Traditional homemade pickles &amp; Pindi Vantalu
            made with pure love and the finest ingredients.
            Bringing authentic flavours from our kitchen
            straight to your home.
          </p>

          
<div className="footer-socials">
  <a
    href="https://www.instagram.com/amma_home_foods___/"
    target="_blank"
    rel="noopener noreferrer"
    aria-label="Instagram"
    title="Instagram"
  >
    <span aria-hidden="true">◎</span>
  </a>

  <a
    href="https://www.facebook.com/share/1Cbt5LiQsi/"
    target="_blank"
    rel="noopener noreferrer"
    aria-label="Facebook"
    title="Facebook"
  >
    <span aria-hidden="true">f</span>
  </a>

  <a
    href="https://wa.me/919010420155"
    target="_blank"
    rel="noopener noreferrer"
    aria-label="WhatsApp"
    title="WhatsApp"
  >
    <span aria-hidden="true">◉</span>
  </a>
</div>

        </div>

        {/* SHOP */}
        <div className="footer-column">
          <h3>
            <span className="footer-column-icon">🛒</span>
            Shop
          </h3>

          <button onClick={() => nav("/pickles")}>
            <span>›</span> Pickles
          </button>

          <button onClick={() => nav("/pindi-vantalu")}>
            <span>›</span> Pindi Vantalu
          </button>

          <button onClick={() => goHomeSection("menu")}>
            <span>›</span> All Products
          </button>

        </div>
         
         {/* COMPANY */}
<div className="footer-column">
  <h3>
    <span className="footer-column-icon">⌂</span>
    Company
  </h3>

  <button onClick={() => goHomeSection("about")}>
    <span>›</span> About Us
  </button>

  <button onClick={() => goHomeSection("gallery")}>
    <span>›</span> Gallery
  </button>

</div>

{/* CUSTOMER */}
<div className="footer-column">
  <h3>
    <span className="footer-column-icon">♡</span>
    Customer
  </h3>

  <button onClick={() => nav("/track")}>
    <span>›</span> Track Order
  </button>

  <button
    onClick={() =>
      window.open(
        "/legal/Shipping-and-Delivery-Policy.pdf",
        "_blank",
        "noopener,noreferrer"
      )
    }
  >
    <span>›</span> Shipping &amp; Delivery
  </button>

  <a href="https://www.ammahomepickles.in/refund-policy" target="_blank" rel="noopener noreferrer">
    <span>›</span> Returns &amp; Refunds
  </a>

  <button onClick={() => goHomeSection("contact")}>
    <span>›</span> Contact Us
  </button>

  <a href="https://www.ammahomepickles.in/privacy" target="_blank" rel="noopener noreferrer">
    <span>›</span> Privacy Policy
  </a>

  <a href="https://www.ammahomepickles.in/terms" target="_blank" rel="noopener noreferrer">
    <span>›</span> Terms &amp; Conditions
  </a>
</div>

{/* CONTACT */}
<div className="footer-contact-column">
  <h3>
    <span className="footer-column-icon">☎</span>
    Contact Us
  </h3>

  <a href="https://maps.app.goo.gl/kusH8FrFicBoteB2A" target="_blank" rel="noopener noreferrer">
    <span className="contact-symbol">⌖</span>
    <span>Bellampalli, Telangana – 504251</span>
  </a>

  <a href="tel:+916300787801">
    <span className="contact-symbol">☎</span>
    <span>+91 6300787801</span>
  </a>

  <a href="mailto:ammahomefoods02@gmail.com">
    <span className="contact-symbol">✉</span>
    <span>ammahomefoods02@gmail.com</span>
  </a>

  <div className="footer-open-time">
    <span className="contact-symbol">◷</span>
    <span>Mon – Sat · 9:00 AM – 7:00 PM</span>
  </div>

  <div className="homemade-badge">
    <div className="homemade-icon">♕</div>

    <div>
      <strong>100% Homemade</strong>
      <span>Made with pure love</span>
      <small>No preservatives • No chemicals</small>
    </div>
      </div>
</div> {/* footer-contact-column */}

</div> {/* footer-main */}
  

{/* BENEFITS */}
<div className="footer-benefits">

        <div className="footer-benefit">
          <div className="benefit-icon">♧</div>
          <div>
            <strong>100% Homemade</strong>
            <span>Made with love</span>
          </div>
        </div>

        <div className="footer-benefit">
          <div className="benefit-icon">♡</div>
          <div>
            <strong>No Preservatives</strong>
            <span>Pure &amp; Natural</span>
          </div>
        </div>

        <div className="footer-benefit">
          <div className="benefit-icon">♢</div>
          <div>
            <strong>Hygienically Packed</strong>
            <span>Safe &amp; Clean</span>
          </div>
        </div>

        <div className="footer-benefit">
          <div className="benefit-icon">♨</div>
          <div>
            <strong>Traditional Recipes</strong>
            <span>Authentic Taste</span>
          </div>
        </div>

        <div className="footer-benefit">
          <div className="benefit-icon">▣</div>
          <div>
            <strong>Pan India Delivery</strong>
            <span>Fast &amp; Reliable</span>
          </div>
        </div>

      </div>

      {/* BOTTOM BAR */}
      <div className="footer-bottom">

        <div className="footer-copy">
          © 2026 Amma Home Foods. All rights reserved.
        </div>

        <div className="footer-heart-divider">
          <span />
          <b>♡</b>
          <b>♡</b>
          <span />
        </div>

      </div>

    </footer>
  );
}
function Home() {
  const { add } = useApp();

  const [featured, setFeatured] = useState<Product[]>([]),
    [slide, setSlide] = useState(0),
    [gallery, setGallery] = useState<Product[]>([]),
    [q, setQ] = useState("");
  useEffect(() => {
    api("/products/home-showcase").then(setFeatured).catch(() => setFeatured([]));
    api("/products/gallery").then(setGallery).catch(() => setGallery([]));
  }, []);
  useEffect(() => {
    if (featured.length) {
      const t = setInterval(
        () => setSlide((s: number) => (s + 1) % featured.length),
        3500,
      );
      return () => clearInterval(t);
    }
  }, [featured.length]);
  useEffect(() => {
    const id = sessionStorage.getItem("scroll");
    if (id) {
      sessionStorage.removeItem("scroll");
      setTimeout(
        () =>
          document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }),
        200,
      );
    }
  }, []);
  const p = featured[slide];
  return (
    <>
      <Nav />
<CampaignExperience onAddToCart={add} />
<main>
        <section className="hero">
          <div className="heroGlow" />
          <div className="heroText">
            <span className="eyebrow">PURE • HOMEMADE • TRADITIONAL</span>
            <h1>
              Authentic Taste.
              <br />
              <i>Made With Love.</i>
            </h1>
            <p>
              Traditional homemade pickles & Pindi Vantalu made with pure love
              and the finest ingredients.
            </p>
            <div className="heroBtns">
              <Link to="/pickles" className="btn primary">
                Shop Pickles <ChevronRight />
              </Link>
              <Link to="/pindi-vantalu" className="btn secondary">
                Explore Pindi Vantalu
              </Link>
            </div>
          </div>
          <div className="showcase">
            <div className="glassstage">
              {featured.length ? (
                <AnimatePresence mode="wait">
                  <motion.div
                    key={p._id}
                    className="heroProduct"
                    initial={{ opacity: 0, scale: 0.85, y: 25 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 1.1, y: -20 }}
                    transition={{ duration: 0.65 }}
                  >
                    <div className="productGlow" />
                    <div className="jar">
                      <img src={p.images?.[0] || "/logo.jpg"} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "/logo.jpg"; }} />
                    </div>
                    <div className="productMeta">
                      <span>{p.category}</span>
                      <h3>{p.name}</h3>
                      <p>{p.subtitle}</p>
                      {p.variants[0] && (
                        <strong>
                          {formatINR(variantPricing(p, p.variants[0]).price)} / {p.variants[0].weight}
                        </strong>
                      )}
                    </div>
                  </motion.div>
                </AnimatePresence>
              ) : (
                <div className="emptyshow">
                  Add featured products from Admin
                </div>
              )}
              <div className="orbit o1" />
              <div className="orbit o2" />
            </div>
          </div>
        </section>
        {/* Promotional carousel and Just Arrived are intentionally app-only. */}
        <section className="trust">
          <div>
            <ShieldCheck />
            <b>100% Homemade</b>
            <small>Made with love</small>
          </div>
          <div>
            <Heart />
            <b>No Preservatives</b>
            <small>Pure & Natural</small>
          </div>
          <div>
            <Clock />
            <b>Traditional Recipes</b>
            <small>Authentic Taste</small>
          </div>
          <div>
            <PackageCheck />
            <b>Hygienically Packed</b>
            <small>Safe & Clean</small>
          </div>
          <div>
            <Truck />
            <b>Pan India Delivery</b>
            <small>Fast & Reliable</small>
          </div>
        </section>
        <section className="app-download-section" aria-labelledby="app-download-title">
          <div className="app-download-inner">
            <div className="app-download-copy">
              <span className="app-download-kicker">THE AMMA HOME FOODS APP</span>
              <h2 id="app-download-title">Your favourite homemade foods, <em>now on your phone.</em></h2>
              <p>Browse our homemade pickles, traditional snacks and sweets, place your order with ease, and keep track of your deliveries — all in one place.</p>
              <div className="app-download-actions">
                <a
                  className="app-download-button"
                  href="https://github.com/ammahomefoods02/AMMA-HOME-FOODS-APP/releases/download/1.10/Amma-Home-Foods-v1.10.apk"
                  aria-label="Download Amma Home Foods Android app version 1.10"
                >
                  <span className="app-download-button-icon" aria-hidden="true">↓</span>
                  <span><small>OFFICIAL ANDROID APP</small><strong>Download the App</strong></span>
                </a>
                <span className="app-download-version">Version 1.10 <i /> Android</span>
              </div>
              <div className="app-download-points">
                <span>✓ Easy ordering</span>
                <span>✓ Order tracking</span>
                <span>✓ Homemade favourites</span>
              </div>
            </div>
            <div className="app-download-qr-card">
              <div className="app-download-qr-frame">
                <img
                  src="https://api.qrserver.com/v1/create-qr-code/?size=240x240&format=svg&margin=8&data=https%3A%2F%2Fgithub.com%2Fammahomefoods02%2FAMMA-HOME-FOODS-APP%2Freleases%2Fdownload%2F1.10%2FAmma-Home-Foods-v1.10.apk"
                  alt="QR code to download the official Amma Home Foods Android app"
                  loading="lazy"
                  width="200"
                  height="200"
                />
              </div>
              <strong>Scan to download</strong>
              <span>Open your phone camera and scan the code.</span>
              <small>Official app · Android · v1.10</small>
            </div>
          </div>
        </section>
        <section className="section" id="menu">
          <div className="sectionHead">
            <span>CURATED FOR YOU</span>
            <h2>Shop By Category</h2>
            <p>Discover our homemade favourites.</p>
          </div>
          <div className="catgrid">
            <Link to="/pickles">
              <div className="catcard green">
                <span>01</span>
                <h3>Pickles</h3>
                <p>Bold, traditional flavours.</p>
                <b>Explore Now →</b>
              </div>
            </Link>
            <Link to="/pindi-vantalu">
              <div className="catcard gold">
                <span>02</span>
                <h3>Pindi Vantalu</h3>
                <p>Crispy snacks for every occasion.</p>
                <b>Explore Now →</b>
              </div>
            </Link>
          </div>
        </section>
        <section className="premium-about" id="about">
  <div className="premium-about-bg">
    <span className="about-orb about-orb-one" />
    <span className="about-orb about-orb-two" />
    <span className="about-grain" />
  </div>

  <div className="premium-about-inner">

    {/* TOP LABEL */}
    <motion.div
      className="premium-about-label"
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 0.7 }}
    >
      <span className="about-label-line" />
      <span>THE AMMA HOME FOODS STORY</span>
      <span className="about-label-line" />
    </motion.div>

    <div className="premium-about-grid">

      {/* =====================================================
          LEFT — ANIMATED KITCHEN SCENE
          ===================================================== */}
      <motion.div
        className="about-kitchen-scene"
        initial={{ opacity: 0, x: -45 }}
        whileInView={{ opacity: 1, x: 0 }}
        viewport={{ once: true, amount: 0.25 }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
      >

        {/* Background decorative circles */}
        <div className="kitchen-halo" />
        <div className="kitchen-ring kitchen-ring-one" />
        <div className="kitchen-ring kitchen-ring-two" />

        {/* Floating ingredients */}
        <motion.div
          className="floating-ingredient ingredient-chilli"
          animate={{
            y: [0, -10, 0],
            rotate: [-5, 5, -5],
          }}
          transition={{
            duration: 4,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        >
          🌶️
        </motion.div>

        <motion.div
          className="floating-ingredient ingredient-leaf"
          animate={{
            y: [0, 9, 0],
            rotate: [5, -7, 5],
          }}
          transition={{
            duration: 4.5,
            repeat: Infinity,
            ease: "easeInOut",
            delay: 0.5,
          }}
        >
          🌿
        </motion.div>

        <motion.div
          className="floating-ingredient ingredient-spice"
          animate={{
            y: [0, -8, 0],
            rotate: [0, 8, 0],
          }}
          transition={{
            duration: 3.8,
            repeat: Infinity,
            ease: "easeInOut",
            delay: 0.9,
          }}
        >
          ✦
        </motion.div>

        {/* =================================================
            MAIN AMMA FOOD BOTTLE
            REAL LOGO ON BOTTLE
            ================================================= */}
        <motion.div
          className="about-food-bottle"
          initial={{ y: 25, opacity: 0 }}
          whileInView={{ y: 0, opacity: 1 }}
          viewport={{ once: true }}
          animate={{
            y: [0, -5, 0],
            rotate: [-1, 1, -1],
          }}
          transition={{
            y: {
              duration: 4,
              repeat: Infinity,
              ease: "easeInOut",
            },
            rotate: {
              duration: 5,
              repeat: Infinity,
              ease: "easeInOut",
            },
          }}
        >
          <div className="bottle-cap" />

          <div className="bottle-neck" />

          <div className="bottle-body">
            <div className="bottle-shine" />

            <div className="bottle-label">
              <div className="bottle-label-border">
                <img
                  src="/logo.jpg"
                  alt="Amma Home Foods"
                />

                <span>AUTHENTIC</span>
                <strong>HOMEMADE</strong>
              </div>
            </div>
          </div>

          <div className="bottle-shadow" />
        </motion.div>

        {/* =================================================
            LEFT CARTOON CHEF
            ================================================= */}
        <motion.div
          className="about-chef chef-left"
          animate={{
            y: [0, -4, 0],
            rotate: [-1, 1, -1],
          }}
          transition={{
            duration: 3.2,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        >
          <div className="chef-thought">Fresh &amp; Homemade ♥</div>

          <div className="chef-hat">
            <span />
            <span />
            <span />
          </div>

          <div className="chef-head">
            <div className="chef-hair" />
            <div className="chef-eye eye-one" />
            <div className="chef-eye eye-two" />
            <div className="chef-smile" />
          </div>

          <div className="chef-body">
            <div className="chef-collar" />
            <div className="chef-pocket">
              <span>✦</span>
            </div>
          </div>

          <motion.div
            className="chef-arm chef-arm-left"
            animate={{
              rotate: [-8, 10, -8],
            }}
            transition={{
              duration: 2.2,
              repeat: Infinity,
              ease: "easeInOut",
            }}
          />

          <motion.div
            className="chef-arm chef-arm-right"
            animate={{
              rotate: [12, -8, 12],
            }}
            transition={{
              duration: 2.2,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.2,
            }}
          />
        </motion.div>

        {/* =================================================
            SECOND LITTLE HELPER
            ================================================= */}
        <motion.div
          className="about-helper"
          animate={{
            x: [0, 5, 0, -5, 0],
            y: [0, -3, 0],
          }}
          transition={{
            duration: 5,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        >
          <div className="helper-hat">●</div>

          <div className="helper-head">
            <div className="helper-eye" />
            <div className="helper-eye" />
            <div className="helper-smile" />
          </div>

          <div className="helper-body">
            <span>AMMA</span>
          </div>

          <div className="helper-arm" />
        </motion.div>

        {/* Cooking table */}
        <div className="about-kitchen-table">
          <div className="table-jar jar-one">
            <span>✦</span>
          </div>

          <div className="table-jar jar-two">
            <span>🌶</span>
          </div>

          <div className="table-bowl">
            <span>✦</span>
            <span>✦</span>
            <span>✦</span>
          </div>
        </div>

        {/* Steam */}
        <motion.div
          className="cooking-steam steam-one"
          animate={{
            opacity: [0.15, 0.7, 0.15],
            y: [10, -15, 10],
            scale: [0.8, 1.1, 0.8],
          }}
          transition={{
            duration: 3,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        >
          ~
        </motion.div>

        <motion.div
          className="cooking-steam steam-two"
          animate={{
            opacity: [0.1, 0.6, 0.1],
            y: [8, -18, 8],
          }}
          transition={{
            duration: 3.5,
            repeat: Infinity,
            ease: "easeInOut",
            delay: 0.7,
          }}
        >
          ~
        </motion.div>

        {/* Scene caption */}
        <motion.div
          className="about-scene-caption"
          animate={{
            y: [0, -3, 0],
          }}
          transition={{
            duration: 3,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        >
          <span className="caption-dot" />
          <div>
            <strong>Made in small batches</strong>
            <small>Prepared with patience &amp; love</small>
          </div>
        </motion.div>

      </motion.div>

      {/* =====================================================
          RIGHT — PREMIUM STORY CONTENT
          ===================================================== */}
      <motion.div
        className="premium-about-content"
        initial={{ opacity: 0, x: 45 }}
        whileInView={{ opacity: 1, x: 0 }}
        viewport={{ once: true, amount: 0.25 }}
        transition={{
          duration: 0.9,
          delay: 0.12,
          ease: [0.22, 1, 0.36, 1],
        }}
      >

        <div className="about-mini-label">
          <span>✦</span>
          OUR STORY
        </div>

        <h2>
          Crafted with
          <br />
          <em>Love.</em>
        </h2>

        <div className="about-heading-rule">
          <span />
          <b>ROOTED IN TRADITION</b>
          <span />
        </div>

        <p className="about-lead">
          Amma Home Foods brings the warmth of a traditional
          kitchen to every home. Every pickle and Pindi Vantalu
          is prepared in small batches, following cherished
          recipes and carefully selected ingredients.
        </p>

        <p className="about-secondary">
          From our kitchen to your table, we believe authentic
          food should feel homemade — familiar, comforting and
          made with genuine care.
        </p>

        {/* Premium feature cards */}
        <div className="premium-about-features">

          <motion.div
            className="about-feature"
            whileHover={{ y: -5 }}
          >
            <div className="feature-icon">
              <span>♨</span>
            </div>
            <div>
              <strong>Traditional Recipes</strong>
              <small>Time-honoured flavours</small>
            </div>
          </motion.div>

          <motion.div
            className="about-feature"
            whileHover={{ y: -5 }}
          >
            <div className="feature-icon">
              <span>✦</span>
            </div>
            <div>
              <strong>Premium Ingredients</strong>
              <small>Carefully selected</small>
            </div>
          </motion.div>

          <motion.div
            className="about-feature"
            whileHover={{ y: -5 }}
          >
            <div className="feature-icon">
              <span>♡</span>
            </div>
            <div>
              <strong>Made With Love</strong>
              <small>Prepared in small batches</small>
            </div>
          </motion.div>

          <motion.div
            className="about-feature"
            whileHover={{ y: -5 }}
          >
            <div className="feature-icon">
              <span>✓</span>
            </div>
            <div>
              <strong>Hygienically Packed</strong>
              <small>Clean &amp; carefully packed</small>
            </div>
          </motion.div>

        </div>

        <motion.div
          className="about-signature"
          whileHover={{ x: 5 }}
        >
          <span className="signature-line" />
          <div>
            <strong>Amma Home Foods</strong>
            <small>AUTHENTIC TASTE · PURE LOVE</small>
          </div>
          <span className="signature-heart">♡</span>
        </motion.div>

      </motion.div>

    </div>
  </div>
</section>
        <section className="section" id="gallery">
          <div className="sectionHead">
            <span>OUR COLLECTION</span>
            <h2>Gallery</h2>
            <p>Real products managed directly from your Admin dashboard.</p>
          </div>
          <div className="gallerygrid">
            {gallery.slice(0, 5).map((x, i) => (
              <motion.div
                whileHover={{ y: -8 }}
                className={i === 0 ? "galleryitem large" : "galleryitem"}
                key={x._id}
              >
                <img src={x.images?.[0] || "/logo.jpg"} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "/logo.jpg"; }} />
                <div>
                  <b>{x.name}</b>
                  <small>{x.category}</small>
                </div>
              </motion.div>
            ))}
          </div>
        </section>
        <section className="section contactsec" id="contact">
          <div className="contactbox">
            <div>
              <span className="eyebrow">GET IN TOUCH</span>
              <h2>
                Let's bring
                <br />
                <i>home to you.</i>
              </h2>
              <p>
                Questions about products, delivery or your order? Our team is
                happy to help.
              </p>
            </div>
            <ContactForm />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
function ContactForm() {
  const [f, setF] = useState({ name: "", email: "", phone: "", message: "" });
  const [loading, setLoading] = useState(false);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault(); if (loading) return; setLoading(true);
      try { await api("/contact", { method: "POST", body: JSON.stringify(f) }); setF({ name: "", email: "", phone: "", message: "" }); showToast("Message sent successfully."); }
      catch (error: any) { showToast(error?.message || "Failed to send message. Please check your details and try again.", "error"); }
      finally { setLoading(false); }
    }}>
      <input required minLength={2} placeholder="Your name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <input required type="email" placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
      <input inputMode="tel" maxLength={10} placeholder="Phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} />
      <textarea required minLength={3} placeholder="Your message" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
      <button className="btn primary" disabled={loading}>{loading ? "Sending..." : "Send Message"}</button>
    </form>
  );
}

function ProductPage({ category }: { category: string }) {
  const { add } = useApp();

  return (
    <>
      <Nav />
      <PremiumCatalog
        category={category}
        addToCart={add}
      />
      <Footer />
    </>
  );
}
function ProductCard({ p }: { p: Product }) {
  const { add } = useApp();
  const variants = p.variants || [];
const [w, setW] = useState(variants[0]?.weight || "");
const v = variants.find((x) => x.weight === w) || variants[0];
  return (
    <motion.article className="pcard" whileHover={{ y: -7 }}>
      <Link to={`/product/${p._id}`}>
        <div className="pimage">
          <img src={p.images?.[0] || "/logo.jpg"} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "/logo.jpg"; }} />
          <span>{p.category}</span>
        </div>
        <div className="pbody">
          <div className="stars">
            ★★★★★ <small>({p.reviews || 0})</small>
          </div>
          <h3>{p.name}</h3>
          <p>{p.subtitle}</p>
          <div className="variants">
            {variants.map((x) => (
              <button
                className={x.weight === w ? "active" : ""}
                onClick={(e) => {
                  e.preventDefault();
                  setW(x.weight);
                }}
                key={x.weight}
              >
                {x.weight}
              </button>
            ))}
          </div>
          <div className="price">
            {v && variantPricing(p, v).live ? <><del>{formatINR(variantPricing(p, v).regularPrice)}</del> <strong>{formatINR(variantPricing(p, v).price)}</strong><small className="festive-savings">{variantPricing(p, v).percent}% OFF · Save {formatINR(variantPricing(p, v).saved)}</small></> : formatINR(v ? variantPricing(p, v).price : 0)}
            <small> / {w}</small>
          </div>
        </div>
      </Link>
      <button className="addbtn" onClick={() => add(p, w)}>
        <Plus size={16} /> Add to Cart
      </button>
    </motion.article>
  );
}

function ProductDetail() {
  const { id } = useParams(),
    [p, setP] = useState<Product | null>(null),
    { add } = useApp(),
    [w, setW] = useState("");
  useEffect(() => {
    api(`/products/${id}`).then((x) => {
      setP(x);
      setW(x.variants[0]?.weight || "");
    });
  }, [id]);
  if (!p)
    return (
      <>
        <Nav />
        <div className="loading">Loading product...</div>
      </>
    );
  const v = p.variants.find((x) => x.weight === w) || p.variants[0];
  return (
    <>
      <Nav />
      <main className="detail">
        <div className="detailimg">
          <img src={p.images?.[0] || "/logo.jpg"} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "/logo.jpg"; }} />
        </div>
        <div className="detailcopy">
          <span className="eyebrow">{p.category}</span>
          <h1>{p.name}</h1>
          <div className="stars">★★★★★ 4.8</div>
          <p>{p.description || p.subtitle}</p>
          <h4>Select Weight</h4>
          <div className="weightrow">
            {p.variants.map((x) => (
              <button
                className={x.weight === w ? "active" : ""}
                onClick={() => setW(x.weight)}
              >
                {x.weight}
                <small>{formatINR(variantPricing(p, x).price)}{variantPricing(p, x).live ? ` · ${variantPricing(p, x).percent}% OFF` : ""}</small>
              </button>
            ))}
          </div>
          <div className="bigprice">{variantPricing(p, v).live && <del>{formatINR(variantPricing(p, v).regularPrice)}</del>} {formatINR(variantPricing(p, v).price)}{variantPricing(p, v).live && <small className="festive-savings">{p.offer_label || "FESTIVE OFFER"} · Save {formatINR(variantPricing(p, v).saved)}</small>}</div>
          <button className="btn primary wide" onClick={() => add(p, w)}>
            Add to Cart
          </button>
          <div className="benefits">
            <span>
              <ShieldCheck /> No Preservatives
            </span>
            <span>
              <Heart /> Handmade
            </span>
            <span>
              <Truck /> Pan India Delivery
            </span>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

function Login() {
  const { setUser, user, authReady } = useApp();
  const nav = useNavigate();
  useEffect(() => {
    if (authReady && user) nav(user.role === "admin" ? "/admin" : "/account", { replace: true });
  }, [authReady, user, nav]);

  const [mode, setMode] = useState<"login" | "signup">("login");

  const [signupStep, setSignupStep] = useState<
    "details" | "otp"
  >("details");

  const [f, setF] = useState({
  name: "",
  email: "",
  phone: "",
  password: "",
  marketing_opt_in: false,
});

  const [signupOtp, setSignupOtp] = useState("");

  const [admin2faStep, setAdmin2faStep] = useState<"none" | "setup" | "verify">("none");
  const [admin2faSetupToken, setAdmin2faSetupToken] = useState("");
  const [admin2faChallengeToken, setAdmin2faChallengeToken] = useState("");
  const [admin2faQr, setAdmin2faQr] = useState("");
  const [admin2faSecret, setAdmin2faSecret] = useState("");
  const [admin2faCode, setAdmin2faCode] = useState("");
  const [adminRecoveryCodes, setAdminRecoveryCodes] = useState<string[]>([]);

  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const finishAuth = async (r: any) => {
    authStateRevision += 1;
    setLoading(false);
    if (r.csrf_token) setCsrfToken(r.csrf_token);

    // Resolve the final role from the newly-created server session, not the
    // potentially stale user object returned by the login/2FA response.
    let authenticatedUser = r.user;
    try {
      const session = await api("/auth/me");
      if (session?.user) authenticatedUser = session.user;
    } catch (error) {
      console.error("Could not refresh authenticated user after login:", error);
    }

    if (!authenticatedUser) throw new Error("The authenticated session could not be loaded.");
    localStorage.setItem("user", JSON.stringify(authenticatedUser));
    setUser(authenticatedUser);
    showToast(`Welcome back, ${authenticatedUser?.name || "Customer"}!`);
    nav(authenticatedUser?.role === "admin" ? "/admin" : "/account", { replace: true });

    // A payment may have been captured even if the browser session expired
    // before the checkout callback could verify it. Reconcile only through
    // the authenticated server endpoint; never trust browser payment status.
    const recoveryKey = "ahf:payment-recovery";
    if (r.user?.role !== "admin") {
      let pending: { orderId?: string; orderNumber?: string } | null = null;
      try {
        pending = JSON.parse(localStorage.getItem(recoveryKey) || "null");
      } catch {
        localStorage.removeItem(recoveryKey);
      }
      if (pending?.orderId && /^[a-f0-9]{24}$/i.test(pending.orderId)) {
        try {
          const result = await api(`/orders/${encodeURIComponent(pending.orderId)}/reconcile-payment`, {
            method: "POST",
            body: JSON.stringify({}),
          });
          if (result?.verified === true && result?.paid === true) {
            localStorage.removeItem(recoveryKey);
            localStorage.setItem("lastOrder", result.order?.order_number || pending.orderNumber || "");
            showToast("Payment confirmed. Your order is being processed.");
            nav(`/success/${pending.orderId}`, { replace: true });
          } else {
            showToast("Payment is not confirmed yet. Do not pay again. Check My Orders or Track Order; you can check again shortly.", "info");
          }
        } catch (error: any) {
          showToast("We could not confirm the payment status yet. Do not pay again. Check My Orders or Track Order, or retry after a moment.", "info");
        }
      }
    }
  };

  const handleAuthResponse = async (r: any) => {
    if (r?.setup_required && r?.setup_token) {
      setAdmin2faSetupToken(r.setup_token);
      const setup = await api("/auth/admin/2fa/setup", {
        method: "POST",
        body: JSON.stringify({ setup_token: r.setup_token }),
      });
      setAdmin2faQr(setup.qr_data_uri || "");
      setAdmin2faSecret(setup.secret || "");
      setAdmin2faStep("setup");
      setLoading(false);
      return;
    }
    if (r?.requires_2fa && r?.challenge_token) {
      setAdmin2faChallengeToken(r.challenge_token);
      setAdmin2faStep("verify");
      setLoading(false);
      return;
    }
    if (!r?.user || !r?.csrf_token) throw new Error("Authentication did not return a valid secure session.");
    await finishAuth(r);
  };

  const submitLogin = async () => {
    const r = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: f.email, password: f.password }),
    });
    await handleAuthResponse(r);
  };

  const isAdmin2faCodeValid = admin2faStep === "setup"
    ? /^\d{6}$/.test(admin2faCode)
    : /^(?:\d{6}|[A-F0-9]{8})$/i.test(admin2faCode);

  const submitAdmin2FA = async () => {
    setErr("");
    const validCode = admin2faStep === "setup"
      ? /^\d{6}$/.test(admin2faCode)
      : /^(?:\d{6}|[A-F0-9]{8})$/i.test(admin2faCode);
    if (!validCode) {
      setErr(admin2faStep === "setup"
        ? "Enter the 6-digit authenticator code."
        : "Enter a 6-digit authenticator code or an unused 8-character recovery code.");
      return;
    }
    setLoading(true);
    try {
      if (admin2faStep === "setup") {
        const r = await api("/auth/admin/2fa/enable", {
          method: "POST",
          body: JSON.stringify({ setup_token: admin2faSetupToken, code: admin2faCode }),
        });
        setAdminRecoveryCodes(r.recovery_codes || []);
        setAdmin2faStep("none");
        setAdmin2faSetupToken("");
        setAdmin2faCode("");
        authStateRevision += 1;
        if (r.csrf_token) setCsrfToken(r.csrf_token);
        if (r.user) localStorage.setItem("user", JSON.stringify(r.user));
        setUser(r.user);
        return;
      }
      const r = await api("/auth/admin/2fa/verify", {
        method: "POST",
        body: JSON.stringify({ challenge_token: admin2faChallengeToken, code: admin2faCode }),
      });
      await finishAuth(r);
    } catch (x: any) {
      setErr(x?.message || "Authenticator verification failed.");
    } finally {
      setLoading(false);
    }
  };

  const requestSignupOTP = async () => {
    setErr("");

    if (!f.name.trim()) {
      setErr("Please enter your full name.");
      return;
    }

    if (!f.email.trim()) {
      setErr("Please enter your email address.");
      return;
    }

    const phoneDigits = f.phone.replace(/\D/g, "");
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      setErr("Please enter a valid 10-digit Indian mobile number.");
      return;
    }

    if (f.password.length < 6) {
      setErr("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);

    try {
      await api("/auth/signup/request-otp", {
        method: "POST",
        body: JSON.stringify(f),
      });

      setSignupStep("otp");
    } catch (x: any) {
      setErr(
        x?.message ||
          "Could not send verification OTP."
      );
    } finally {
      setLoading(false);
    }
  };

  const verifySignupOTP = async () => {
    setErr("");

    if (!/^\d{6}$/.test(signupOtp)) {
      setErr("Enter the 6-digit OTP.");
      return;
    }

    setLoading(true);

    try {
      const r = await api(
        "/auth/signup/verify-otp",
        {
          method: "POST",
          body: JSON.stringify({
            ...f,
            otp: signupOtp,
          }),
        }
      );

      authStateRevision += 1;
      if (r.csrf_token) setCsrfToken(r.csrf_token);
      if (r.user) localStorage.setItem("user", JSON.stringify(r.user));
      setUser(r.user);
      showToast(`Welcome to Amma Home Foods, ${r.user?.name || "Customer"}!`);

      nav(
        r.user?.role === "admin"
          ? "/admin"
          : "/account"
      );
    } catch (x: any) {
      setErr(
        x?.message ||
          "Invalid or expired OTP."
      );
    } finally {
      setLoading(false);
    }
  };

  const resendSignupOTP = async () => {
    setErr("");
    setResending(true);

    try {
      await api(
        "/auth/signup/resend-otp",
        {
          method: "POST",
          body: JSON.stringify({ ...f }),
        }
      );

      setSignupOtp("");

    } catch (x: any) {
      setErr(
        x?.message ||
          "Could not resend OTP."
      );
    } finally {
      setResending(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");

    try {
      if (mode === "login" && admin2faStep !== "none") {
        await submitAdmin2FA();
        return;
      }
      if (mode === "login") {
        setLoading(true);
        await submitLogin();
        return;
      }

      if (signupStep === "details") {
        await requestSignupOTP();
      } else {
        await verifySignupOTP();
      }

    } catch (x: any) {
      setErr(
        x?.message ||
          "Something went wrong."
      );
      setLoading(false);
    }
  };

  const switchMode = () => {
    setErr("");
    setSignupStep("details");
    setSignupOtp("");
    setAdmin2faStep("none");
    setAdmin2faCode("");
    setAdminRecoveryCodes([]);

    setMode(
      mode === "login"
        ? "signup"
        : "login"
    );
  };

  return (
    <>
      <Nav />

      <main className="auth">
        <div className="authcard">

          <motion.div
            className="mascot premium-auth-mascot"
            animate={{ y: [0, -5, 0], rotate: [-2, 2, -2] }}
            transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
          >
            <div className="auth-mascot-glow" />
            <div className="auth-mascot-hat">✦</div>
            <div className="auth-mascot-head">
              <span className="auth-mascot-eye eye-left" />
              <span className="auth-mascot-eye eye-right" />
              <span className="auth-mascot-cheek cheek-left" />
              <span className="auth-mascot-cheek cheek-right" />
              <span className="auth-mascot-smile" />
            </div>
            <div className="auth-mascot-body">
              <span>AMMA</span>
            </div>
            <motion.div
              className="auth-mascot-hand hand-left"
              animate={{ rotate: [-12, 8, -12] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
            />
            <motion.div
              className="auth-mascot-hand hand-right"
              animate={{ rotate: [10, -7, 10] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut", delay: 0.2 }}
            />
            <span className="auth-mascot-bubble">
              I'm not seeing your secret!
              <br />
              Your secrets are safe with me.
            </span>
          </motion.div>

          <span className="eyebrow">
            AMMA HOME FOODS
          </span>

          <h1>
            {mode === "login" && adminRecoveryCodes.length > 0
              ? "Admin 2FA Enabled"
              : mode === "login" && admin2faStep === "setup"
              ? "Secure Your Admin Account"
              : mode === "login" && admin2faStep === "verify"
              ? "Verify Admin Access"
              : mode === "login"
              ? "Welcome Back!"
              : signupStep === "otp"
              ? "Verify Your Email & Mobile"
              : "Create Your Account"}
          </h1>

          <p>
            {mode === "login" && adminRecoveryCodes.length > 0
              ? "Save the recovery codes below before continuing."
              : mode === "login" && admin2faStep === "setup"
              ? "Set up Google Authenticator for administrator login."
              : mode === "login" && admin2faStep === "verify"
              ? "A second verification step is required for administrator access."
              : mode === "login"
              ? "Login to continue"
              : signupStep === "otp"
              ? `Enter the 6-digit OTP sent to your email and mobile number.`
              : "Join our homemade food family."}
          </p>

          {mode === "login" && adminRecoveryCodes.length > 0 ? (
            <div className="admin-2fa-panel">
              <div className="admin-2fa-badge">ADMIN SECURITY ENABLED</div>
              <h3>Save your recovery codes</h3>
              <p>Keep these one-time codes somewhere secure. They are shown only once.</p>
              <div className="admin-recovery-grid">
                {adminRecoveryCodes.map((code) => <code key={code}>{code}</code>)}
              </div>
              <button type="button" className="btn primary wide" onClick={() => nav("/admin")}>Continue to Admin</button>
            </div>
          ) : (
          <>
          {mode === "login" && admin2faStep !== "none" && (
            <div className="admin-2fa-panel">
              <div className="admin-2fa-badge">ADMIN SECURITY</div>
              <h3>{admin2faStep === "setup" ? "Set up Authenticator" : "Verify Authenticator"}</h3>
              {admin2faStep === "setup" ? (
                <>
                  <p>Scan this QR code with Google Authenticator or another TOTP authenticator app.</p>
                  {admin2faQr && <img src={admin2faQr} alt="Authenticator setup QR code" className="admin-2fa-qr" />}
                  <p className="admin-2fa-secret">Manual setup key: <strong>{admin2faSecret}</strong></p>
                </>
              ) : (
                <p>Enter the current 6-digit authenticator code or an unused 8-character recovery code.</p>
              )}
              <input
                required
                inputMode={admin2faStep === "setup" ? "numeric" : "text"}
                autoComplete="one-time-code"
                autoCapitalize="characters"
                maxLength={admin2faStep === "setup" ? 6 : 8}
                placeholder={admin2faStep === "setup" ? "6-digit code" : "6-digit code or 8-character recovery code"}
                value={admin2faCode}
                onChange={(e) => setAdmin2faCode(e.target.value.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase())}
                style={{ textAlign: "center", letterSpacing: "5px", fontSize: "22px", fontWeight: 800 }}
              />
              <button type="button" onClick={submitAdmin2FA} className="btn primary wide" disabled={loading || !isAdmin2faCodeValid}>
                {loading ? "Verifying..." : admin2faStep === "setup" ? "Enable 2FA" : "Verify & Continue"}
              </button>
            </div>
          )}

          <form onSubmit={submit} style={{ display: mode === "login" && admin2faStep !== "none" ? "none" : undefined }}>

            {mode === "signup" &&
              signupStep === "details" && (
                <>
                  <input
                    required
                    placeholder="Full name"
                    value={f.name}
                    onChange={(e) =>
                      setF({
                        ...f,
                        name: e.target.value,
                      })
                    }
                  />

                  <input
                    required
                    type="email"
                    placeholder="Email address"
                    value={f.email}
                    onChange={(e) =>
                      setF({
                        ...f,
                        email: e.target.value,
                      })
                    }
                  />

                  <input
                    required
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="Phone number"
                    value={f.phone}
                    onChange={(e) =>
                      setF({
                        ...f,
                        phone: e.target.value,
                      })
                    }
                  />

                  <input
                    required
                    minLength={6}
                    type="password"
                    placeholder="Password"
                    value={f.password}
                    onChange={(e) =>
                      setF({
                        ...f,
                        password: e.target.value,
                      })
                    }
                  />

                                    <label
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "10px",
                      textAlign: "left",
                      fontSize: "14px",
                      lineHeight: 1.5,
                      margin: "8px 0 16px",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={f.marketing_opt_in}
                      onChange={(e) =>
                        setF({
                          ...f,
                          marketing_opt_in: e.target.checked,
                        })
                      }
                      style={{
                        width: "17px",
                        height: "17px",
                        marginTop: "3px",
                        flexShrink: 0,
                      }}
                    />
                    <span>
                      I would like to receive festival offers,
                      product updates, and promotions from Amma Home Foods
                      by email and WhatsApp. I can opt out at any time.
                    </span>
                  </label>

                  <button
                    type="submit"
                    className="btn primary wide"
                    disabled={loading}
                  >
                    {loading
                      ? "Sending OTP..."
                      : "Send Verification OTP"}
                  </button>
                </>
              )}

            {mode === "signup" &&
              signupStep === "otp" && (
                <>
                  <input
                    required
                    inputMode="numeric"
                    maxLength={6}
                    autoComplete="one-time-code"
                    placeholder="Enter 6-digit OTP"
                    value={signupOtp}
                    onChange={(e) =>
                      setSignupOtp(
                        e.target.value
                          .replace(/\D/g, "")
                          .slice(0, 6)
                      )
                    }
                    style={{
                      textAlign: "center",
                      letterSpacing: "8px",
                      fontSize: "24px",
                      fontWeight: 800,
                    }}
                  />

                  <button
                    type="submit"
                    className="btn primary wide"
                    disabled={
                      loading ||
                      signupOtp.length !== 6
                    }
                  >
                    {loading
                      ? "Creating Account..."
                      : "Verify & Create Account"}
                  </button>

                  <button
                    type="button"
                    className="switch"
                    onClick={resendSignupOTP}
                    disabled={resending}
                  >
                    {resending
                      ? "Sending OTP..."
                      : "Didn't receive OTP? Resend"}
                  </button>

                  <button
                    type="button"
                    className="switch"
                    onClick={() => {
                      setSignupStep("details");
                      setSignupOtp("");
                      setErr("");
                    }}
                  >
                    ← Change email/details
                  </button>
                </>
              )}

            {mode === "login" && (
              <>
                <input
                  required
                  type="email"
                  placeholder="Email address"
                  value={f.email}
                  onChange={(e) =>
                    setF({
                      ...f,
                      email: e.target.value,
                    })
                  }
                />

                <input
                  required
                  type="password"
                  placeholder="Password"
                  value={f.password}
                  onChange={(e) =>
                    setF({
                      ...f,
                      password: e.target.value,
                    })
                  }
                />

                <div className="forgot-password-row">
                  <Link to="/forgot-password">
                    Forgot Password?
                  </Link>
                </div>

                <button
                  type="submit"
                  className="btn primary wide"
                  disabled={loading}
                >
                  {loading
                    ? "Logging in..."
                    : "Login"}
                </button>
              </>
            )}

          </form>
          </>
          )}

          {mode === "login" && admin2faStep === "none" && adminRecoveryCodes.length === 0 && (
            <>
              <div className="or">
                OR
              </div>

              <div className="google-login-wrap">
  <GoogleLogin
    onSuccess={async (credentialResponse) => {
      const credential = credentialResponse.credential;

      if (!credential) {
        setErr("Google login failed. Please try again.");
        return;
      }

      setLoading(true);
      setErr("");

      try {
        const res = await fetch(`${API}/auth/google`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ credential }),
        });

        const data = await res.json().catch(() => ({}));
        if (typeof data?.csrf_token === "string") setCsrfToken(data.csrf_token);

        if (!res.ok) {
          throw new Error(
            data?.detail ||
            data?.message ||
            "Unable to sign in with Google."
          );
        }

        await handleAuthResponse(data);
      } catch (err: any) {
        setErr(
          err?.message ||
          "Unable to sign in with Google."
        );
      } finally {
        setLoading(false);
      }
    }}
    onError={() => {
    setErr("Google login was cancelled or failed.");
    }}
    theme="outline"
    size="large"
    width="100%"
    text="continue_with"
    shape="pill"
  />
</div>
            </>
          )}

          {err && (
            <div className="error">
              {err}
            </div>
          )}

          <button
            type="button"
            className="switch"
            onClick={switchMode}
          >
            {mode === "login"
              ? "Don't have an account? Sign up"
              : "Already have an account? Login"}
          </button>

        </div>
      </main>

      <Footer />
    </>
  );
}

function Cart() {
  const { cart, qty, remove, total, savings } = useApp(),
    nav = useNavigate();
    const [deliverySettings, setDeliverySettings] = useState({
  enabled: false,
  charge: 0,
});

useEffect(() => {
  api("/delivery-settings")
    .then((data) => {
      setDeliverySettings({
        enabled: Boolean(data?.enabled),
        charge: Number(data?.charge || 0),
      });
    })
    .catch(console.error);
}, []);

const deliveryCharge = deliverySettings.enabled
  ? deliverySettings.charge
  : 0;

const grandTotal = total + deliveryCharge;

  useEffect(() => {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "instant",
    });
  }, []);

  return (
    <>
      <Nav />
      <main className="cartpage">
        <div className="pagehero">
          <span>YOUR SELECTION</span>
          <h1>My Cart</h1>
        </div>
        {cart.length ? (
          <div className="cartlayout">
            <div>
              {cart.map((x: CartItem) => (
                <div className="cartrow" key={`${x.product._id}-${x.weight}`}>
                  <img src={x.product.images?.[0] || "/logo.jpg"} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "/logo.jpg"; }} />
                  <div>
                    <h3>{x.product.name}</h3>
                    <p>{x.weight}</p>
                    <div className="counter">
                      <button onClick={() => qty(x.product._id, x.weight, -1)}>
                        <Minus />
                      </button>
                      {x.quantity}
                      <button onClick={() => qty(x.product._id, x.weight, 1)}>
                        <Plus />
                      </button>
                    </div>
                  </div>
                  <strong className="cart-price-stack">{variantPricing(x.product, x.product.variants.find((v) => v.weight === x.weight)).live && <del>{formatINR(variantPricing(x.product, x.product.variants.find((v) => v.weight === x.weight)).regularPrice * x.quantity)}</del>}<span>{formatINR(variantPricing(x.product, x.product.variants.find((v) => v.weight === x.weight)).price * x.quantity)}</span>{variantPricing(x.product, x.product.variants.find((v) => v.weight === x.weight)).live && <small className="festive-savings">Offer applied · Saved {formatINR(variantPricing(x.product, x.product.variants.find((v) => v.weight === x.weight)).saved * x.quantity)}</small>}</strong>
                  <button
                    className="remove"
                    onClick={() => remove(x.product._id, x.weight)}
                  >
                    <X />
                  </button>
                </div>
              ))}
            </div>
            <aside className="summary">
              <h2>Order Summary</h2>
              <p>
                Subtotal <b>{formatINR(total)}</b>
              </p>
              {savings > 0 && <p className="cart-offer-applied"><span>✓ Product offers applied</span><b>You save {formatINR(savings)}</b></p>}
              <p>
  Delivery{" "}
  <b>
    {deliveryCharge === 0
      ? "FREE"
      : formatINR(deliveryCharge)}
  </b>
</p>
              <hr />
              <h3>
                Total <b>{formatINR(grandTotal)}</b>
              </h3>
              <button
                className="btn primary wide"
                onClick={() => { sessionStorage.removeItem("ahf:bulk-checkout"); sessionStorage.removeItem("ahf:bulk-campaign-id"); sessionStorage.removeItem("ahf:bulk-campaign"); nav("/checkout"); }}
              >
                Proceed to Checkout
              </button>
            </aside>
          </div>
        ) : (
          <div className="empty">
            Your cart is empty.
            <br />
            <Link to="/pickles" className="btn primary">
              Shop Now
            </Link>
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}

function Checkout() {
  const { user, cart, total } = useApp();
  const nav = useNavigate();

  const [addresses, setAddresses] = useState<any[]>([]);
  const [selected, setSelected] = useState("");
  const [method, setMethod] = useState("razorpay");
  const [loading, setLoading] = useState(false);
  const [deliverySettings, setDeliverySettings] = useState<{
  enabled: boolean;
  charge: number;
}>({
  enabled: false,
  charge: 0,
});
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [coupon, setCoupon] = useState<any>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);

  const [newAddress, setNewAddress] = useState({
    label: "Home",
    name: user?.name || user?.full_name || "",
    phone: user?.phone || "",
    address: "",
    city: "Bellampalli",
    state: "Telangana",
    pincode: "",
  });

  /* ---------------------------------------------
     KEEP NEW-ADDRESS PHONE IN SYNC WITH ACCOUNT
     --------------------------------------------- */

  useEffect(() => {
    if (user?.phone) {
      setNewAddress((previous) => ({
        ...previous,
        phone: user.phone || "",
      }));
    }
  }, [user?.phone]);

  /* ---------------------------------------------
     LOAD USER ADDRESSES
     --------------------------------------------- */

  useEffect(() => {
    if (!user) {
      nav("/login");
      return;
    }

    api("/addresses")
      .then((data: any[]) => {
        const list = Array.isArray(data) ? data : [];

        setAddresses(list);

        if (list.length > 0) {
          setSelected(list[0]._id);
        }
      })
      .catch((err: any) => {
        console.error("Could not load addresses:", err);
      });
  }, [user, nav]);

  /* ---------------------------------------------
     SELECT SAVED ADDRESS
     --------------------------------------------- */

  const chooseAddress = (address: any) => {
    setSelected(address._id);
  };

  /* ---------------------------------------------
     CONTINUE WITH SAVED ADDRESS
     --------------------------------------------- */

  const continueToDelivery = () => {
    if (!selected) {
      alert("Please select a delivery address.");
      return;
    }

    const address = addresses.find(
      (item) => item._id === selected
    );

    if (!address) {
      alert("Selected address could not be found.");
      return;
    }

    nav("/delivery", {
      state: {
        address,
      },
    });
  };

  /* ---------------------------------------------
     SAVE NEW ADDRESS
     --------------------------------------------- */

  const saveNewAddress = async () => {
    if (!newAddress.name.trim()) {
      alert("Please enter your full name.");
      return;
    }

    if (!newAddress.phone.trim()) {
      alert("Please enter your mobile number.");
      return;
    }

    if (!newAddress.address.trim()) {
      alert("Please enter your complete address.");
      return;
    }

    if (!newAddress.city.trim()) {
      alert("Please enter your city.");
      return;
    }

    if (!newAddress.state.trim()) {
      alert("Please enter your state.");
      return;
    }

    if (!newAddress.pincode.trim()) {
      alert("Please enter your pincode.");
      return;
    }

    if (newAddress.pincode.trim().length !== 6) {
      alert("Please enter a valid 6-digit pincode.");
      return;
    }

    try {
      setSavingAddress(true);

      const saved = await api("/addresses", {
        method: "POST",
        body: JSON.stringify(newAddress),
      });

      setAddresses((previous) => [
        ...previous,
        saved,
      ]);

      setSelected(saved._id);
      setShowAddressForm(false);

      const addressForDelivery = saved;

      setNewAddress({
        label: "Home",
        name: user?.name || user?.full_name || "",
        phone: user?.phone || "",
        address: "",
        city: "Bellampalli",
        state: "Telangana",
        pincode: "",
      });

      nav("/delivery", {
        state: {
          address: addressForDelivery,
        },
      });
    } catch (err: any) {
      alert(
        err?.message ||
          "Could not save the address. Please try again."
      );
    } finally {
      setSavingAddress(false);
    }
  };

  const applyCoupon = async () => {
    if (!couponCode.trim()) return;
    setCouponLoading(true);
    try {
      const result = await api(`/coupons/validate?code=${encodeURIComponent(couponCode.trim())}&subtotal=${encodeURIComponent(total)}`);
      setCoupon(result);
    } catch (e:any) {
      setCoupon(null);
      alert(e.message);
    } finally {
      setCouponLoading(false);
    }
  };

  /* ---------------------------------------------
     PLACE ORDER
     --------------------------------------------- */

  const place = async () => {
    if (!selected) {
      alert("Please select a delivery address.");
      return;
    }

    if (!cart.length) {
      alert("Your cart is empty.");
      nav("/cart");
      return;
    }

    setLoading(true);

    try {
      const response = await api("/orders", {
        method: "POST",
        body: JSON.stringify({
          items: cart.map((item: CartItem) => ({
            product_id: item.product._id,
            weight: item.weight,
            quantity: item.quantity,
            price: item.price,
          })),

          address_id: selected,

          payment_method: method,
          coupon_code: coupon?.code || undefined,
        }),
      });

      /* -----------------------------------------
         CASH ON DELIVERY
         ----------------------------------------- */

      if (method === "cod") {
        localStorage.setItem(
          "lastOrder",
          response.order_number
        );

        nav(`/success/${response.id}`);
        return;
      }

      /* -----------------------------------------
         RAZORPAY
         ----------------------------------------- */

      // Save the order number before opening checkout so Track Order can
      // find it if the browser session expires during payment confirmation.
      localStorage.setItem("lastOrder", response.order_number);

      const RazorpayWindow: any = window;

      const options = {
        key: response.key_id,

        amount: response.amount,

        currency: "INR",

        name: "Amma Home Foods",

        description: "Order Payment",

        order_id: response.razorpay_order_id,

        prefill: {
          name: user?.name || user?.full_name || "",
          email: user?.email || "",
          contact: user?.phone || "",
        },

        theme: {
          color: "#315b3f",
        },

        handler: async (paymentResponse: any) => {
          try {
            await api(
              `/orders/${response.id}/verify-payment`,
              {
                method: "POST",
                body: JSON.stringify(paymentResponse),
              }
            );

            localStorage.setItem(
              "lastOrder",
              response.order_number
            );

            localStorage.removeItem("ahf:payment-recovery");
            nav(`/success/${response.id}`);
          } catch (error: any) {
            if (error?.status === 401) {
              showToast(
                "Your login session expired during payment confirmation. Do not pay again. Sign in again and check My Orders or Track Order.",
                "info"
              );
              return;
            }
            showToast(
              "We could not complete the browser verification. Do not pay again yet; check your order status or contact Amma Home Foods.",
              "error"
            );
          }
        },
      };

      if (!RazorpayWindow.Razorpay) {
        alert(
          "Payment gateway could not be loaded. Please refresh and try again."
        );
        return;
      }

      const razorpay =
        new RazorpayWindow.Razorpay(options);

      // Store only the backend order identifier and customer-facing number.
      // Never persist Razorpay signatures, payment secrets or credentials.
      localStorage.setItem("ahf:payment-recovery", JSON.stringify({
        orderId: response.id,
        orderNumber: response.order_number,
      }));
      razorpay.open();
    } catch (error: any) {
      alert(
        error?.message ||
          "Something went wrong while placing your order."
      );
    } finally {
      setLoading(false);
    }
  };

  /* ---------------------------------------------
     DELIVERY CHARGE
     --------------------------------------------- */

useEffect(() => {
  api("/delivery-settings")
    .then((data) => {
      setDeliverySettings({
        enabled: Boolean(data?.enabled),
        charge: Number(data?.charge || 0),
      });
    })
    .catch(console.error);
}, []);

const deliveryCharge = deliverySettings.enabled
  ? deliverySettings.charge
  : 0;

const grandTotal = Math.max(0, total - Number(coupon?.discount || 0) + deliveryCharge);
  /* ---------------------------------------------
     PAGE
     --------------------------------------------- */

  return (
    <>
      <Nav />

      <main className="checkout">

        {/* =========================================
            CHECKOUT STEPS
            ========================================= */}

        <div className="steps">
          <span className="active">
            1 Address
          </span>

          <span>
            2 Order
          </span>

          <span>
            3 Payment
          </span>

          <span>
            4 Confirm
          </span>
        </div>

        <div className="checkoutgrid">

          {/* =======================================
              LEFT COLUMN
              ======================================= */}

          <div>

            {/* =====================================
                DELIVERY ADDRESS
                ===================================== */}

            <section className="checkout-address-section">

              <div className="checkout-section-heading">

                <div>
                  <span className="checkout-eyebrow">
                    DELIVERY DETAILS
                  </span>

                  <h2>
                    Where should we deliver?
                  </h2>

                  <p>
                    Choose a saved address or add a
                    new delivery address.
                  </p>
                </div>

                <MapPin size={22} />

              </div>

              <div className="checkout-address-options">

                {/* SAVED ADDRESSES */}

                {addresses.map((address) => {

                  const isSelected =
                    selected === address._id;

                  return (
                    <button
                      key={address._id}
                      type="button"
                      className={`checkout-address-card ${
                        isSelected
                          ? "selected"
                          : ""
                      }`}
                      onClick={() =>
                        chooseAddress(address)
                      }
                    >

                      <div className="checkout-address-icon">
                        <MapPin size={18} />
                      </div>

                      <div className="checkout-address-content">

                        <div className="checkout-address-top">

                          <span>
                            {address.label ||
                              "Home"}
                          </span>

                          {isSelected && (
                            <strong>
                              ✓ SELECTED
                            </strong>
                          )}

                        </div>

                        <h3>
                          {address.name}
                        </h3>

                        <p>
                          {address.address}
                          <br />

                          {address.city}
                          {address.state
                            ? `, ${address.state}`
                            : ""}

                          {" - "}

                          {address.pincode}
                        </p>

                        {address.phone && (
                          <small>
                            {address.phone}
                          </small>
                        )}

                      </div>

                    </button>
                  );
                })}

                {/* ADD NEW ADDRESS */}

                <button
                  type="button"
                  className="checkout-new-address"
                  onClick={() =>
                    setShowAddressForm(true)
                  }
                >

                  <span>
                    +
                  </span>

                  <div>
                    <strong>
                      Add a new address
                    </strong>

                    <small>
                      Enter another delivery location
                    </small>
                  </div>

                </button>

              </div>

              {/* CONTINUE SAVED ADDRESS */}

             {addresses.length > 0 && (
  <button
    type="button"
    className="checkout-continue-address"
    onClick={continueToDelivery}
  >
    <span>Continue with this address</span>
    <span className="checkout-arrow">
      <ArrowRight size={18} />
    </span>
  </button>
)}

            </section>


            {/* =====================================
                NEW ADDRESS MODAL
                ===================================== */}

            {showAddressForm && (
              <div
                className="checkout-address-overlay"
                onMouseDown={(event) => {

                  if (
                    event.target ===
                    event.currentTarget
                  ) {
                    setShowAddressForm(false);
                  }

                }}
              >

                <motion.div
                  className="checkout-address-modal"
                  initial={{
                    opacity: 0,
                    scale: 0.94,
                    y: 20,
                  }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    y: 0,
                  }}
                  transition={{
                    duration: 0.22,
                  }}
                  onMouseDown={(event) =>
                    event.stopPropagation()
                  }
                >

                  {/* MODAL HEADER */}

                  <div className="checkout-modal-header">

                    <div>

                      <span>
                        NEW DELIVERY ADDRESS
                      </span>

                      <h2>
                        Add an address
                      </h2>

                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setShowAddressForm(false)
                      }
                      aria-label="Close"
                    >
                      <X size={20} />
                    </button>

                  </div>


                  {/* ADDRESS TYPE */}

                  <div className="address-type-row">

                    {[
                      "Home",
                      "Work",
                      "Other",
                    ].map((label) => (

                      <button
                        key={label}
                        type="button"
                        className={
                          newAddress.label ===
                          label
                            ? "active"
                            : ""
                        }
                        onClick={() =>
                          setNewAddress({
                            ...newAddress,
                            label,
                          })
                        }
                      >
                        {label}
                      </button>

                    ))}

                  </div>


                  {/* FORM */}

                  <div className="checkout-form-grid">

                    <label>
                      Full name

                      <input
                        value={newAddress.name}
                        onChange={(event) =>
                          setNewAddress({
                            ...newAddress,
                            name:
                              event.target.value,
                          })
                        }
                        placeholder="Enter full name"
                      />
                    </label>


                    <label>
                      Mobile number

                      <input
                        value={newAddress.phone}
                        onChange={(event) =>
                          setNewAddress({
                            ...newAddress,
                            phone:
                              event.target.value,
                          })
                        }
                        placeholder="Enter mobile number"
                        inputMode="tel"
                        maxLength={10}
                      />
                    </label>


                    <label className="full">
                      Address

                      <textarea
                        value={newAddress.address}
                        onChange={(event) =>
                          setNewAddress({
                            ...newAddress,
                            address:
                              event.target.value,
                          })
                        }
                        placeholder="House number, street, locality"
                        rows={3}
                      />
                    </label>


                    <label>
                      City

                      <input
                        value={newAddress.city}
                        onChange={(event) =>
                          setNewAddress({
                            ...newAddress,
                            city:
                              event.target.value,
                          })
                        }
                        placeholder="Enter city"
                      />
                    </label>


                    <label>
                      State

                      <input
                        value={newAddress.state}
                        onChange={(event) =>
                          setNewAddress({
                            ...newAddress,
                            state:
                              event.target.value,
                          })
                        }
                        placeholder="Enter state"
                      />
                    </label>


                    <label>
                      Pincode

                      <input
                        value={newAddress.pincode}
                        onChange={(event) =>
                          setNewAddress({
                            ...newAddress,
                            pincode:
                              event.target.value.replace(
                                /\D/g,
                                ""
                              ),
                          })
                        }
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="6-digit pincode"
                      />
                    </label>

                  </div>


                  {/* MODAL ACTIONS */}

                  <div className="checkout-modal-actions">

                    <button
                      type="button"
                      onClick={() =>
                        setShowAddressForm(false)
                      }
                      disabled={savingAddress}
                    >
                      Cancel
                    </button>

                    <button
                      type="button"
                      className="primary"
                      disabled={savingAddress}
                      onClick={saveNewAddress}
                    >
                      {savingAddress
                        ? "Saving..."
                        : "Save & Continue →"}
                    </button>

                  </div>

                </motion.div>

              </div>
            )}


            {/* =====================================
                PAYMENT METHOD
                ===================================== */}

            <section className="checkoutcard">

              <h2>
                Select Payment Method
              </h2>

              <label className="payment">

                <input
                  type="radio"
                  checked={
                    method === "razorpay"
                  }
                  onChange={() =>
                    setMethod("razorpay")
                  }
                />

                <div>
                  <b>
                    Razorpay
                  </b>

                  <small>
                    UPI, Cards, Netbanking & more
                  </small>
                </div>

              </label>


              <label className="payment">

                <input
                  type="radio"
                  checked={
                    method === "cod"
                  }
                  onChange={() =>
                    setMethod("cod")
                  }
                />

                <div>
                  <b>
                    Cash on Delivery
                  </b>

                  <small>
                    Pay when you receive
                  </small>
                </div>

              </label>

            </section>

          </div>


          {/* =======================================
              RIGHT ORDER SUMMARY
              ======================================= */}

          <aside className="summary">

            <h2>
              Order Summary
            </h2>


            {/* PRODUCTS */}

            {cart.map((item: CartItem) => (

              <p
                key={`${item.product._id}-${item.weight}`}
              >

                <span>
                  {item.product.name}
                  {" · "}
                  {item.weight}
                  {" × "}
                  {item.quantity}
                </span>

                <b>
                  {formatINR(
                    item.price *
                      item.quantity
                  )}
                </b>

              </p>

            ))}


            <hr />


            {/* SUBTOTAL */}

            <p>
              <span>
                Subtotal
              </span>

              <b>
                {formatINR(total)}
              </b>
            </p>


            {/* DELIVERY */}

            <p>
              <span>
                Delivery
              </span>

              <b>
                {deliveryCharge === 0
                  ? "FREE"
                  : formatINR(
                      deliveryCharge
                    )}
              </b>
            </p>


            <div className="checkout-coupon-box">
              <strong>Have a festival coupon?</strong>
              <div className="checkout-coupon-row">
                <input value={couponCode} onChange={(e)=>{setCouponCode(e.target.value.toUpperCase());setCoupon(null)}} placeholder="ENTER COUPON CODE" />
                <button type="button" onClick={applyCoupon} disabled={couponLoading}>{couponLoading ? "Checking…" : "Apply"}</button>
              </div>
              {coupon && <small className="coupon-success">✓ {coupon.code} applied — {formatINR(coupon.discount)} saved</small>}
            </div>

            <hr />


            {/* GRAND TOTAL */}

            <h3>

              <span>
                Total
              </span>

              <b>
                {formatINR(grandTotal)}
              </b>

            </h3>


            {/* PLACE ORDER */}

            <button
              disabled={
                loading ||
                !selected ||
                !cart.length
              }
              className="btn primary wide"
              onClick={place}
            >

              {loading
                ? "Processing..."
                : method === "cod"
                  ? "Place COD Order"
                  : `Pay ${formatINR(
                      grandTotal
                    )}`}

            </button>


            {!selected && (
              <small className="checkout-summary-hint">
                Select a delivery address
                to continue.
              </small>
            )}

          </aside>

        </div>

      </main>

      <Footer />
    </>
  );
}

const LEGAL_PAGES: Record<string, { title: string; summary: string; pdf: string }> = {
  terms: {
    title: "Terms & Conditions",
    summary: "Terms for using Amma Home Foods, placing orders, payments and delivery.",
    pdf: "/legal/Terms-and-Conditions.pdf",
  },
  privacy: {
    title: "Privacy Policy",
    summary: "How account, contact, order and payment-related information is handled.",
    pdf: "/legal/Privacy-Policy.pdf",
  },
  "refund-policy": {
    title: "Refund Policy",
    summary: "Refund requests and the existing returns and refund terms.",
    pdf: "/legal/Cancellation-and-Refund-Policy.pdf",
  },
  "cancellation-policy": {
    title: "Cancellation Policy",
    summary: "Order cancellation requests and the existing cancellation and refund terms.",
    pdf: "/legal/Cancellation-and-Refund-Policy.pdf",
  },
};

function LegalPolicyPage() {
  const policy = window.location.pathname.replace(/^\//, "") || "privacy";
  const page = LEGAL_PAGES[policy];
  const embedded = new URLSearchParams(window.location.search).get("app") === "1";

  if (!page) return <Navigate to="/privacy" replace />;

  return (
    <>
      {!embedded && <Nav />}
      <main className="account" style={{ maxWidth: 1040, margin: "0 auto", padding: embedded ? "22px 14px 30px" : "32px 18px 56px" }}>
        <div className="account-section-head" style={{ marginBottom: 18 }}>
          <div>
            <span className="account-eyebrow">LEGAL · AMMA HOME FOODS</span>
            <h1>{page.title}</h1>
            <p>{page.summary}</p>
          </div>
          <a className="account-add-address-btn" href={page.pdf} target="_blank" rel="noopener noreferrer">Open PDF</a>
        </div>
        <section className="accountcard" style={{ padding: 0, overflow: "hidden" }}>
          <iframe title={page.title} src={page.pdf + "#toolbar=1&navpanes=0"} style={{ display: "block", width: "100%", height: embedded ? "calc(100dvh - 150px)" : "min(78vh, 900px)", minHeight: 520, border: 0 }} />
        </section>
        {!embedded && <p style={{ marginTop: 14, color: "#68756c", fontSize: 13 }}>This document is published by Amma Home Foods. For clarification, contact ammahomefoods02@gmail.com.</p>}
        {!embedded && <Link to="/account" className="account-add-address-btn" style={{ display: "inline-flex", marginTop: 8 }}>Back to Profile</Link>}
      </main>
      {!embedded && <Footer />}
    </>
  );
}

function Account() {
  const { user, setUser, logout } = useApp();
  const nav = useNavigate();

  
  const [savingMarketingConsent, setSavingMarketingConsent] =
    useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);


  const [orders, setOrders] = useState<any[]>([]);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [showPhoneForm, setShowPhoneForm] = useState(false);
  const [newPhone, setNewPhone] = useState(user?.phone || "");
  const [savingPhone, setSavingPhone] = useState(false);
  const [paymentRecovery, setPaymentRecovery] = useState<{ orderId: string; orderNumber?: string } | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("ahf:payment-recovery") || "null");
      return saved?.orderId && /^[a-f0-9]{24}$/i.test(saved.orderId) ? saved : null;
    } catch {
      return null;
    }
  });
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [paymentRecoveryMessage, setPaymentRecoveryMessage] = useState("");

  const emptyForm = {
    label: "Home",
    name: user?.name || user?.full_name || "",
    address: "",
    city: "Bellampalli",
    state: "Telangana",
    pincode: "",
  };

  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (!user) return;

    api("/orders/mine").then(setOrders);

    api("/addresses")
      .then((data: any[]) => {
        setAddresses(Array.isArray(data) ? data : []);
      })
      .catch((err: any) => {
        console.error("Could not load addresses:", err);
      });
  }, [user]);

  if (!user) return <Navigate to="/login" />;

  const checkPaymentRecovery = async () => {
    if (!paymentRecovery?.orderId || checkingPayment) return;
    setCheckingPayment(true);
    setPaymentRecoveryMessage("Checking the payment status securely with Razorpay…");
    try {
      const result = await api(`/orders/${encodeURIComponent(paymentRecovery.orderId)}/reconcile-payment`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (result?.verified === true && result?.paid === true) {
        localStorage.removeItem("ahf:payment-recovery");
        localStorage.setItem("lastOrder", result.order?.order_number || paymentRecovery.orderNumber || "");
        setPaymentRecovery(null);
        setPaymentRecoveryMessage("");
        showToast("Payment confirmed. Your order is being processed.");
        nav(`/success/${paymentRecovery.orderId}`);
      } else {
        setPaymentRecoveryMessage("Razorpay has not confirmed a captured payment yet. Do not pay again. You can check this status again later.");
      }
    } catch {
      setPaymentRecoveryMessage("We could not check the payment status right now. Do not pay again. Please retry later or contact Amma Home Foods.");
    } finally {
      setCheckingPayment(false);
    }
  };

  /* ================================
     OPEN ADD ADDRESS
     ================================ */
  const openAddAddress = () => {
    setEditingAddressId(null);

    setForm({
      label: "Home",
      name: user?.name || user?.full_name || "",
      address: "",
      city: "Bellampalli",
      state: "Telangana",
      pincode: "",
    });

    setShowAddressForm(true);
  };

  /* ================================
     OPEN EDIT ADDRESS
     ================================ */
  const openEditAddress = (a: any) => {
    setEditingAddressId(a._id);

    setForm({
      label: a.label || "Home",
      name: a.name || user?.name || "",
      address: a.address || "",
      city: a.city || "Bellampalli",
      state: a.state || "Telangana",
      pincode: a.pincode || "",
    });

    setShowAddressForm(true);
  };

  /* ================================
     SAVE / UPDATE ADDRESS
     ================================ */
  const saveAddress = async () => {
    if (!form.name.trim()) {
      alert("Please enter your full name.");
      return;
    }

    if (!form.address.trim()) {
      alert("Please enter your complete address.");
      return;
    }

    if (!form.city.trim()) {
      alert("Please enter your city.");
      return;
    }

    if (!form.state.trim()) {
      alert("Please enter your state.");
      return;
    }

    if (!/^\d{6}$/.test(form.pincode.trim())) {
      alert("Please enter a valid 6-digit pincode.");
      return;
    }

    try {
      setSavingAddress(true);

      /* -----------------------------
         UPDATE EXISTING ADDRESS
         ----------------------------- */
      if (editingAddressId) {
        const updated = await api(
          `/addresses/${editingAddressId}`,
          {
            method: "PUT",
            body: JSON.stringify(form),
          }
        );

        setAddresses((previous) =>
          previous.map((item) =>
            item._id === editingAddressId
              ? updated
              : item
          )
        );

        setShowAddressForm(false);
        setEditingAddressId(null);

        showToast("Address updated successfully.");
        return;
      }

      /* -----------------------------
         CREATE NEW ADDRESS
         ----------------------------- */
      const saved = await api("/addresses", {
        method: "POST",
        body: JSON.stringify(form),
      });

      setAddresses((previous) => [
        ...previous,
        saved,
      ]);

      setShowAddressForm(false);

      setForm({
        ...emptyForm,
        name: user?.name || user?.full_name || "",
      });
      showToast("Address saved successfully.");

    } catch (error: any) {
      showToast(
        error?.message ||
          "Could not save the address. Please try again.",
        "error"
      );
    } finally {
      setSavingAddress(false);
    }
  };

const deleteAccount = async () => {
    if (!window.confirm(
      "Permanently delete your Amma Home Foods account? Your saved addresses, profile details, device registrations and notifications will be deleted. Completed order records may be retained in anonymized form where legally required. This cannot be undone."
    )) return;
    if (deletingAccount) return;
    setDeletingAccount(true);
    try {
      await api("/auth/account/delete", {
        method: "POST",
        body: JSON.stringify({ confirmation: "DELETE" }),
      });
      localStorage.removeItem("ahf:payment-recovery");
      localStorage.removeItem("lastOrder");
      await logout();
      showToast("Your account has been deleted.");
      window.location.assign("/");
    } catch (error: any) {
      showToast(error?.message || "Unable to delete your account. Please try again.", "error");
    } finally {
      setDeletingAccount(false);
    }
  };

  const updateMarketingConsent = async (enabled: boolean) => {
  try {
    setSavingMarketingConsent(true);

    const result = await api("/auth/marketing-consent", {
      method: "PUT",
      body: JSON.stringify({ marketing_opt_in: enabled }),
    });

    setUser((previous: UserT | null) =>
  previous
    ? {
        ...previous,
        marketing_opt_in: result.marketing_opt_in,
      }
    : previous
);

    showToast(
      enabled
        ? "Marketing preferences enabled."
        : "You have opted out of marketing emails and WhatsApp promotions."
    );
  } catch (error: any) {
    showToast(
      error?.message || "Could not update marketing preferences.",
      "error"
    );
  } finally {
    setSavingMarketingConsent(false);
  }
};

  const updatePhone = async () => {
    const digits = newPhone.replace(/\D/g, "");
    if (!/^[6-9]\d{9}$/.test(digits)) { showToast("Please enter a valid 10-digit mobile number.", "error"); return; }
    if (digits === String(user?.phone || "").replace(/\D/g, "")) { showToast("Please enter a different mobile number.", "error"); return; }
    try {
      setSavingPhone(true);
      const updatedUser = await api("/auth/phone", { method: "PUT", body: JSON.stringify({ phone: digits }) });
      setUser(updatedUser);
      setAddresses((previous) =>
        previous.map((address) => ({
          ...address,
          phone: updatedUser?.phone || digits,
        }))
      );
      setShowPhoneForm(false);
      setNewPhone(updatedUser?.phone || digits);
      showToast("Mobile number updated successfully. Saved addresses and existing order contact numbers were synchronized.");
    } catch (error: any) { showToast(error?.message || "Could not update mobile number. Please try again.", "error"); }
    finally { setSavingPhone(false); }
  };

  /* ================================
     DELETE ADDRESS
     ================================ */
  const deleteAddress = async (id: string) => {
    if (!window.confirm("Delete this saved address?")) {
      return;
    }

    try {
      await api(`/addresses/${id}`, {
        method: "DELETE",
      });

      setAddresses((previous) =>
        previous.filter((item) => item._id !== id)
      );
      showToast("Address deleted successfully.");
    } catch (error: any) {
      showToast(
        error?.message ||
          "Could not delete address.",
        "error"
      );
    }
  };

  return (
    <>
      <Nav />

      <main className="account">

        {/* ================================
            ACCOUNT HEADER
            ================================ */}
        <div className="accounthead">

          <div className="avatar">
            {(
              user.name ||
              user.full_name ||
              user.email ||
              "U"
            )[0].toUpperCase()}
          </div>

          <div>
            <span>MY ACCOUNT</span>

            <h1>
              Welcome back,{" "}
              {user.name ||
                user.full_name ||
                "Customer"} 👋
            </h1>

            <p>{user.email}</p>
          </div>

          <button
            className="logout"
            onClick={logout}
          >
            <LogOut />
            Logout
          </button>

        </div>

        {user?.role !== "admin" && (
          <section className="accountcard" style={{ marginBottom: 22, padding: 22, border: "1px solid #f1caca" }}>
            <h3 style={{ color: "#a83232", marginTop: 0 }}>Delete account</h3>
            <p style={{ margin: "8px 0 14px", color: "#68756c" }}>
              Permanently remove your customer account and saved personal information. Completed transaction records may be retained in anonymized form where legally required. Active orders must be completed or cancelled first.
            </p>
            <button
              type="button"
              onClick={() => void deleteAccount()}
              disabled={deletingAccount}
              style={{ minHeight: 44, borderRadius: 10, border: "1px solid #efcaca", background: "#fff3f3", color: "#a83232", padding: "0 16px", fontWeight: 700, opacity: deletingAccount ? 0.6 : 1 }}
            >
              {deletingAccount ? "Deleting account…" : "Delete my account"}
            </button>
            <p style={{ margin: "10px 0 0", fontSize: 12 }}>
              <a href="/delete-account" style={{ color: "#286744", textDecoration: "underline" }}>Account deletion instructions</a>
            </p>
          </section>
        )}

        {paymentRecovery?.orderId && (
          <section className="accountcard" style={{ marginBottom: 22, padding: 22 }}>
            <span className="account-eyebrow">PAYMENT STATUS CHECK</span>
            <h3 style={{ margin: "5px 0 6px" }}>Complete payment confirmation</h3>
            <p style={{ margin: "0 0 12px" }}>Order {paymentRecovery.orderNumber || paymentRecovery.orderId} may need a final payment-status check. Do not place the order again or pay a second time.</p>
            {paymentRecoveryMessage && <p role="status" style={{ margin: "0 0 12px", color: "#52665a" }}>{paymentRecoveryMessage}</p>}
            <button type="button" className="account-add-address-btn" onClick={checkPaymentRecovery} disabled={checkingPayment}>
              {checkingPayment ? "Checking securely…" : "Check payment status"}
            </button>
          </section>
        )}

        <section className="accountcard" style={{ marginBottom: 22, padding: 22, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 18, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ width: 46, height: 46, borderRadius: 14, display: "grid", placeItems: "center", background: "#edf7ef", color: "#286744" }}><Phone size={20} /></div>
            <div><span className="account-eyebrow">ACCOUNT MOBILE NUMBER</span><h3 style={{ margin: "5px 0 3px" }}>{user.phone ? `+91 ${user.phone}` : "No mobile number added"}</h3><p style={{ margin: 0 }}>Used for account notifications and WhatsApp alerts.</p></div>
          </div>
          <button type="button" className="account-add-address-btn" onClick={() => { setNewPhone(user.phone || ""); setShowPhoneForm(true); }}>Change number</button>
        </section>

                <section
          className="accountcard"
          style={{ marginBottom: 22, padding: 22 }}
        >
          <h3>Marketing preferences</h3>
          <p>
            Choose whether you receive festival offers, promotions,
            and product updates by email and WhatsApp.
          </p>

          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              cursor: savingMarketingConsent ? "wait" : "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={Boolean(user.marketing_opt_in)}
              disabled={savingMarketingConsent}
              onChange={(e) =>
                updateMarketingConsent(e.target.checked)
              }
            />
            <span>
              Receive marketing emails and WhatsApp promotions from
              Amma Home Foods.
            </span>
          </label>

          <small>
            You can change this preference at any time.
            Order and delivery notifications are separate.
          </small>
        </section>

        {/* ================================
            STATISTICS
            ================================ */}
        <div className="statgrid">

          <div>
            <b>{orders.length}</b>
            <span>Total Orders</span>
          </div>

          <div>
            <b>
              {
                orders.filter(
                  (o) =>
                    o.status === "delivered"
                ).length
              }
            </b>
            <span>Delivered</span>
          </div>

          <div>
            <b>
              {
                orders.filter(
                  (o) =>
                    ![
                      "delivered",
                      "cancelled",
                    ].includes(o.status)
                ).length
              }
            </b>
            <span>Pending</span>
          </div>

          <div>
            <b>{addresses.length}</b>
            <span>Saved Addresses</span>
          </div>

        </div>


        {/* ================================
            ACCOUNT GRID
            ================================ */}
        <div className="accountgrid">

          {/* ORDERS */}

           <section className="accountcard account-orders-panel">

  <div className="account-orders-head">
    <div>
      <span className="account-eyebrow">
        ORDER HISTORY
      </span>

      <h2>My Orders</h2>

      <p>
        View and track all your orders.
      </p>
    </div>

    <div className="account-orders-count">
      <strong>{orders.length}</strong>
      <span>Orders</span>
    </div>
  </div>

  <div className="account-orders-scroll">

    {orders.length === 0 ? (
      <div className="account-orders-empty">
        <div className="account-orders-empty-icon">
          <PackageCheck size={26} />
        </div>

        <h3>No orders yet</h3>

        <p>
          Your orders will appear here after you
          place your first order.
        </p>

        <Link
          to="/pickles"
          className="account-shop-orders-btn"
        >
          Start Shopping
          <ArrowRight size={17} />
        </Link>
      </div>
    ) : (
      orders.map((o) => (
        <Link
          key={o._id}
          to={`/orders/${o._id}`}
          className="orderline"
        >
          <div className="orderline-main">
            <b>{o.order_number}</b>

            <small>
  {o.created_at ? formatIST(o.created_at) : ""}
</small>
          </div>

          <strong>
            {formatINR(o.total)}
          </strong>

          <span
            className={`status ${o.status}`}
          >
            {o.status.replaceAll("_", " ")}
          </span>

          <ArrowRight
            size={17}
            className="orderline-arrow"
          />
        </Link>
      ))
    )}

  </div>

</section>


          {/* ================================
              SAVED ADDRESSES
              ================================ */}
          <section className="account-addresses-premium">

            <div className="account-section-head">

              <div>
                <span className="account-eyebrow">
                  DELIVERY DETAILS
                </span>

                <h2>
                  Saved Addresses
                </h2>

                <p>
                  Manage your delivery
                  addresses for faster checkout.
                </p>
              </div>

              <button
                type="button"
                className="account-add-address-btn"
                onClick={openAddAddress}
              >
                <span>＋</span>
                Add new
              </button>

            </div>


            <div className="account-address-grid">

              {addresses.map((a) => (

                <article
                  className="account-address-card"
                  key={a._id}
                >

                  <div className="account-address-card-top">

                    <div className="account-address-icon">
                      <MapPin size={18} />
                    </div>

                    <div className="account-address-label">
                      {a.label || "Home"}
                    </div>

                  </div>


                  <div className="account-address-info">

                    <h3>
                      {a.name ||
                        user?.name ||
                        "Customer"}
                    </h3>

                    <p>
                      {a.address ||
                        "Address not added"}

                      <br />

                      {a.city ||
                        "Bellampalli"}

                      {a.state
                        ? `, ${a.state}`
                        : ""}

                      {a.pincode
                        ? ` - ${a.pincode}`
                        : ""}
                    </p>

                  </div>


                  <div className="account-address-actions">

                    <button
                      type="button"
                      onClick={() =>
                        openEditAddress(a)
                      }
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        deleteAddress(a._id)
                      }
                    >
                      Delete
                    </button>

                  </div>

                </article>

              ))}


              {/* ADD ADDRESS CARD */}
              <button
                type="button"
                className="account-add-address-card"
                onClick={openAddAddress}
              >

                <div className="account-add-address-icon">
                  <span>＋</span>
                </div>

                <strong>
                  Add another address
                </strong>

                <small>
                  Home, work or another
                  delivery location
                </small>

              </button>

            </div>

          </section>

        </div>


        {/* ================================
            ADDRESS MODAL
            ================================ */}
        <AnimatePresence>

          {showAddressForm && (

            <div
              className="checkout-address-overlay"
              onMouseDown={(event) => {
                if (
                  event.target ===
                  event.currentTarget
                ) {
                  setShowAddressForm(false);
                }
              }}
            >

              <motion.div
                className="checkout-address-modal"
                initial={{
                  opacity: 0,
                  scale: 0.94,
                  y: 20,
                }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  y: 0,
                }}
                exit={{
                  opacity: 0,
                  scale: 0.96,
                  y: 15,
                }}
                transition={{
                  duration: 0.22,
                }}
                onMouseDown={(event) =>
                  event.stopPropagation()
                }
              >

                {/* HEADER */}
                <div className="checkout-modal-header">

                  <div>
                    <span>
                      {editingAddressId
                        ? "UPDATE DELIVERY ADDRESS"
                        : "NEW DELIVERY ADDRESS"}
                    </span>

                    <h2>
                      {editingAddressId
                        ? "Edit address"
                        : "Add an address"}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setShowAddressForm(false)
                    }
                    aria-label="Close"
                  >
                    <X size={20} />
                  </button>

                </div>


                {/* ADDRESS TYPE */}
                <div className="address-type-row">

                  {[
                    "Home",
                    "Work",
                    "Other",
                  ].map((label) => (

                    <button
                      key={label}
                      type="button"
                      className={
                        form.label === label
                          ? "active"
                          : ""
                      }
                      onClick={() =>
                        setForm({
                          ...form,
                          label,
                        })
                      }
                    >
                      {label}
                    </button>

                  ))}

                </div>


                {/* FORM */}
                <div className="checkout-form-grid">

                  <label>
                    Full name

                    <input
                      value={form.name}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          name: e.target.value,
                        })
                      }
                      placeholder="Enter full name"
                    />
                  </label>



                  <label className="full">
                    Address

                    <textarea
                      value={form.address}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          address:
                            e.target.value,
                        })
                      }
                      placeholder="House number, street, locality"
                      rows={3}
                    />
                  </label>


                  <label>
                    City

                    <input
                      value={form.city}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          city: e.target.value,
                        })
                      }
                      placeholder="Enter city"
                    />
                  </label>


                  <label>
                    State

                    <input
                      value={form.state}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          state: e.target.value,
                        })
                      }
                      placeholder="Enter state"
                    />
                  </label>


                  <label>
                    Pincode

                    <input
                      value={form.pincode}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          pincode:
                            e.target.value
                              .replace(/\D/g, "")
                              .slice(0, 6),
                        })
                      }
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="6-digit pincode"
                    />
                  </label>

                </div>


                {/* ACTIONS */}
                <div className="checkout-modal-actions">

                  <button
                    type="button"
                    disabled={savingAddress}
                    onClick={() => {
                      setShowAddressForm(false);
                      setEditingAddressId(null);
                    }}
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    className="primary"
                    disabled={savingAddress}
                    onClick={saveAddress}
                  >
                    {savingAddress
                      ? "Saving..."
                      : editingAddressId
                        ? "Update Address"
                        : "Save Address"}
                  </button>

                </div>

              </motion.div>

            </div>

          )}

        </AnimatePresence>

        <AnimatePresence>
          {showPhoneForm && (
            <div className="checkout-address-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowPhoneForm(false); }}>
              <motion.div className="checkout-address-modal" initial={{ opacity: 0, scale: .94, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: .96, y: 15 }} transition={{ duration: .22 }} onMouseDown={(event) => event.stopPropagation()}>
                <div className="checkout-modal-header"><div><span>ACCOUNT SECURITY</span><h2>Change mobile number</h2></div><button type="button" onClick={() => setShowPhoneForm(false)} aria-label="Close"><X size={20} /></button></div>
                <div className="checkout-form-grid">
                  <label className="full">Current mobile number<input value={user.phone ? `+91 ${user.phone}` : "Not added"} readOnly /></label>
                  <label className="full">New mobile number<input autoFocus value={newPhone} onChange={(e) => setNewPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="Enter new 10-digit number" inputMode="tel" maxLength={10} /></label>
                </div>
                <div className="checkout-modal-actions"><button type="button" disabled={savingPhone} onClick={() => setShowPhoneForm(false)}>Cancel</button><button type="button" className="primary" disabled={savingPhone} onClick={updatePhone}>{savingPhone ? "Updating..." : "Update Number"}</button></div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

      </main>

      <Footer />
    </>
  );
}

function Success() {
  const { id } = useParams();
  const [o, setO] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    api(`/orders/${id}`)
      .then(setO)
      .catch((err) => {
      setError(err?.message || "Could not load your order.");
      })
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <>
        <Nav />
        <main className="success-premium">
          <div className="success-loading">
            <div className="success-loading-ring" />
            <p>Preparing your order details...</p>
          </div>
        </main>
        <Footer />
      </>
    );
  }

  if (error || !o) {
    return (
      <>
        <Nav />
        <main className="success-premium">
          <div className="success-error-card">
            <div className="success-error-icon">!</div>
            <span>ORDER DETAILS</span>
            <h1>Something went wrong</h1>
            <p>{error || "We couldn't load this order."}</p>
            <Link className="success-btn success-btn-primary" to="/">
              Back to Home
            </Link>
          </div>
        </main>
        <Footer />
      </>
    );
  }

  const shipping = o.shipping || {};
  const items = Array.isArray(o.items) ? o.items : [];

  const statusSteps = [
    {
      key: "pending",
      title: "Order placed",
      text: "We've received your order",
    },
    {
      key: "confirmed",
      title: "Confirmed",
      text: "Your order is being prepared",
    },
    {
      key: "processing",
      title: "Processing",
      text: "Our team is preparing it",
    },
    {
      key: "shipped",
      title: "Shipped",
      text: "Your order is on the way",
    },
    {
      key: "delivered",
      title: "Delivered",
      text: "Enjoy your homemade goodness",
    },
  ];

  const statusOrder = [
    "pending",
    "confirmed",
    "processing",
    "packed",
    "ready_to_ship",
    "shipped",
    "in_transit",
    "out_for_delivery",
    "delivered",
  ];

  const currentStatusIndex = statusOrder.indexOf(o.status);
  const safeStatusIndex =
    currentStatusIndex >= 0 ? currentStatusIndex : 0;

  const getStepState = (stepIndex: number) => {
    const stepStatusIndexes = [
      0,
      1,
      2,
      5,
      7,
    ];

    const stepStatusIndex = stepStatusIndexes[stepIndex];

    if (safeStatusIndex > stepStatusIndex) return "done";
    if (safeStatusIndex === stepStatusIndex) return "current";
    return "";
  };

  const formattedDate = o.created_at
  ? new Date(o.created_at).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "long",
      year: "numeric",
    })
  : "Today";

const formattedTime = o.created_at
  ? new Date(o.created_at).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    })
  : "";

  return (
    <>
      <Nav />

      <main className="success-premium">
        <div className="success-shell">

          {/* SUCCESS HERO */}
          <motion.section
            className="success-hero"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55 }}
          >
            <div className="success-orbit success-orbit-one" />
            <div className="success-orbit success-orbit-two" />

            <motion.div
              className="success-check"
              initial={{ scale: 0, rotate: -15 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{
                type: "spring",
                stiffness: 180,
                damping: 12,
                delay: 0.15,
              }}
            >
              <span>✓</span>
            </motion.div>

            <span className="success-eyebrow">
              ORDER CONFIRMED
            </span>

            <h1>
              Thank you,
              <br />
              your order is confirmed.
            </h1>

            <p>
              Amma Home Foods is preparing your homemade
              goodness with care.
            </p>

            <div className="success-order-meta">
              <div>
                <span>ORDER NUMBER</span>
                <strong>{o.order_number}</strong>
              </div>

              <div className="success-meta-divider" />

              <div>
                <span>PLACED ON</span>
                <strong>
                  {formattedDate}
                  {formattedTime ? ` · ${formattedTime}` : ""}
                </strong>
              </div>
            </div>
          </motion.section>

          {/* QUICK ACTIONS */}
          <div className="success-actions">
            <Link
              className="success-btn success-btn-primary"
              to={`/orders/${id}`}
            >
              <span>View Order Details</span>
              <ChevronRight size={18} />
            </Link>

            <Link
              className="success-btn success-btn-secondary"
              to={`/track?order=${o.order_number}`}
            >
              <Truck size={17} />
              <span>Track Order</span>
            </Link>
          </div>

          {/* MAIN GRID */}
          <div className="success-grid">

            {/* LEFT */}
            <div className="success-main-column">

              {/* ORDER STATUS */}
              <motion.section
                className="success-card"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25 }}
              >
                <div className="success-card-heading">
                  <div className="success-heading-icon">
                    <PackageCheck size={20} />
                  </div>

                  <div>
                    <span>FULFILMENT</span>
                    <h2>Order status</h2>
                  </div>

                  <div className="success-live">
                    <i />
                    {String(o.status || "pending").replaceAll(
                      "_",
                      " ",
                    )}
                  </div>
                </div>

                <div className="success-timeline">
                  {statusSteps.map((step, index) => {
                    const state = getStepState(index);

                    return (
                      <div
                        className={`success-timeline-item ${state}`}
                        key={step.key}
                      >
                        <div className="success-timeline-marker">
                          {state === "done" ? "✓" : index + 1}
                        </div>

                        {index < statusSteps.length - 1 && (
                          <div className="success-timeline-line" />
                        )}

                        <div className="success-timeline-content">
                          <strong>{step.title}</strong>
                          <span>{step.text}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.section>

              {/* DELIVERY */}
              <motion.section
                className="success-card"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.32 }}
              >
                <div className="success-card-heading">
                  <div className="success-heading-icon">
                    <MapPin size={20} />
                  </div>

                  <div>
                    <span>DELIVERY</span>
                    <h2>Delivery address</h2>
                  </div>
                </div>

                <div className="success-address">
                  <div className="success-address-top">
                    <strong>
                      {shipping.name || o.customer_name || "Customer"}
                    </strong>

                    <span className="success-address-badge">
                      HOME
                    </span>
                  </div>

                  {shipping.phone && (
                    <div className="success-contact-line">
                      <Phone size={15} />
                      <span>{shipping.phone}</span>
                    </div>
                  )}

                  <p>
                    {shipping.address || "Address not available"}
                    <br />
                    {shipping.city || ""}
                    {shipping.state
                      ? `, ${shipping.state}`
                      : ""}
                    {shipping.pincode
                      ? ` - ${shipping.pincode}`
                      : ""}
                  </p>
                </div>
              </motion.section>

              {/* ORDER ITEMS */}
              <motion.section
                className="success-card"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.39 }}
              >
                <div className="success-card-heading">
                  <div className="success-heading-icon">
                    <ShoppingCart size={20} />
                  </div>

                  <div>
                    <span>YOUR PURCHASE</span>
                    <h2>Your order</h2>
                  </div>

                  <small className="success-item-count">
                    {items.length}{" "}
                    {items.length === 1 ? "item" : "items"}
                  </small>
                </div>

                <div className="success-items">
                  {items.map((item: any, index: number) => (
                    <div
                      className="success-item"
                      key={`${item.product_id || index}-${item.weight || ""}`}
                    >
                      <div className="success-item-image">
                        <div className="success-item-image-inner">
                          <span>AMMA</span>
                        </div>
                      </div>

                      <div className="success-item-info">
                        <strong>
                          {item.name || "Amma Home Foods Product"}
                        </strong>

                        <span>
                          {item.weight || "Standard"} · Qty{" "}
                          {item.quantity || 1}
                        </span>
                      </div>

                      <strong className="success-item-price">
                        {formatINR(
                          Number(item.price || 0) *
                            Number(item.quantity || 1),
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
              </motion.section>
            </div>

            {/* RIGHT SUMMARY */}
            <aside className="success-side-column">

              <motion.section
                className="success-summary-card"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.28 }}
              >
                <div className="success-summary-label">
                  ORDER SUMMARY
                </div>

                <h2>Payment summary</h2>

                <div className="success-summary-rows">
                  <div>
                    <span>Subtotal</span>
                    <strong>{formatINR(o.subtotal || 0)}</strong>
                  </div>

                  <div>
                    <span>Delivery</span>
                    <strong>
                      {formatINR(o.delivery_charge || 0)}
                    </strong>
                  </div>

                  <div className="success-summary-total">
                    <span>Total</span>
                    <strong>{formatINR(o.total || 0)}</strong>
                  </div>
                </div>

                <div className="success-payment">
                  <div className="success-payment-icon">
                    <ShieldCheck size={18} />
                  </div>

                  <div>
                    <strong>
                      {o.payment_method === "cod"
                        ? "Cash on Delivery"
                        : "Online Payment"}
                    </strong>

                    <span>
                      {o.payment_status || "pending"}
                    </span>
                  </div>
                </div>

                <div className="success-secure">
                  <ShieldCheck size={15} />
                  <span>
                    Secure order · Your information is protected
                  </span>
                </div>
              </motion.section>

              {/* CONTACT */}
              <motion.section
                className="success-help-card"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.36 }}
              >
                <span>NEED HELP?</span>
                <h3>We're here for you.</h3>
                <p>
                  Your order information is safely stored.
                  You can view or track it anytime.
                </p>

                {o.email && (
                  <div className="success-help-email">
                    <Mail size={16} />
                    <span>{o.email}</span>
                  </div>
                )}
              </motion.section>
            </aside>
          </div>

          {/* FOOTER MESSAGE */}
          <motion.div
            className="success-thankyou"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5 }}
          >
            <span>MADE WITH CARE BY AMMA HOME FOODS</span>
            <p>
              Authentic taste · Homemade goodness · Delivered
              with love
            </p>
          </motion.div>
        </div>
      </main>

      <Footer />
    </>
  );
}

function OrderDetails() {
  const { id } = useParams(),
    [o, setO] = useState<any>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/orders/${id}`).then(setO);
  }, [id]);
  if (!o)
    return (
      <>
        <Nav />
        <div className="loading">Loading...</div>
      </>
    );
  const download = async () => {
    setBusy(true);
    try {
      const blob = await apiBlob(`/orders/${o._id}/invoice`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${o.order_number}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Nav />
      <main className="odetail">
        <div className="odhead">
          <div>
            <span>ORDER DETAILS</span>
            <h1>{o.order_number}</h1>
          </div>
          <span className={`status ${o.status}`}>
            {o.status.replaceAll("_", " ")}
          </span>
        </div>
        <div className="odgrid">
          <section className="accountcard">
            <h2>Order Items</h2>
            {o.items.map((x: any, i: number) => (
              <div className="orderitem" key={i}>
                <span>
                  {x.name}
                  <small>
                    {x.weight} × {x.quantity}
                  </small>
                </span>
                <b>{formatINR(x.price * x.quantity)}</b>
              </div>
            ))}
            <hr />
            <div className="totals">
              <p>
                Subtotal <b>{formatINR(o.subtotal)}</b>
              </p>
              <p>
                Delivery <b>{formatINR(o.delivery_charge)}</b>
              </p>
              <h3>
                Total <b>{formatINR(o.total)}</b>
              </h3>
            </div>
          </section>
          <aside>
            <div className="accountcard">
              <h2>Payment</h2>
              <p>
                Method <b>{o.payment_method}</b>
              </p>
              <p>
                Status <b>{o.payment_status}</b>
              </p>
              {o.razorpay_order_id && (
                <p>
                  Razorpay Order <b>{o.razorpay_order_id}</b>
                </p>
              )}
              {o.payment_id && (
                <p>
                  Payment ID <b>{o.payment_id}</b>
                </p>
              )}
            </div>
            <div className="accountcard">
              <h2>Delivery</h2>
              <p>
                {o.shipping?.name}
                <br />
                {o.shipping?.phone}
                <br />
                {o.shipping?.address}
                <br />
                {o.shipping?.city}, {o.shipping?.state} - {o.shipping?.pincode}
              </p>
              {o.awb && (
                <p>
                  <b>AWB:</b> {o.awb}
                  <br />
                  <b>Courier:</b> {o.courier || "_Courier assigned_"}
                </p>
              )}
            </div>
            <button
              disabled={busy}
              className="btn primary wide"
              onClick={download}
            >
              Download Invoice PDF
            </button>
          </aside>
        </div>
      </main>
      <Footer />
    </>
  );
}

function Track() {
  const [number, setNumber] = useState(localStorage.getItem("lastOrder") || ""),
    [o, setO] = useState<any>(null),
    [err, setErr] = useState("");
  const search = async () => {
    try {
      setErr("");
      setO(await api(`/orders/track/${encodeURIComponent(number)}`));
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    const n = new URLSearchParams(location.search).get("order");
    if (n) {
      setNumber(n);
      api(`/orders/track/${encodeURIComponent(n)}`)
        .then(setO)
        .catch(() => {});
    }
  }, []);
  const steps = [
    "confirmed",
    "processing",
    "packed",
    "ready_to_ship",
    "shipped",
    "in_transit",
    "out_for_delivery",
    "delivered",
  ];
  return (
    <>
      <Nav />
      <main className="track">
        <div className="pagehero">
          <span>DELIVERY UPDATES</span>
          <h1>Track Your Order</h1>
          <p>Enter your Amma Home Foods order number.</p>
        </div>
        <div className="tracksearch">
          <input
            placeholder="AHF-20260830-ABC123"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
          <button className="btn primary" onClick={search}>
            Track
          </button>
        </div>
        {err && <div className="error">{err}</div>}
        {o && (
          <div className="trackbox">
            <div className="tracktop">
              <div>
                <span>ORDER</span>
                <h2>{o.order_number}</h2>
              </div>
              <span className={`status ${o.status}`}>
                {o.status.replaceAll("_", " ")}
              </span>
            </div>
            {o.awb && (
              <div className="awb">
                <b>AWB</b>
                <strong>{o.awb}</strong>
                <small>{o.courier || "_Courier assigned_"}</small>
              </div>
            )}
            <div className="timeline">
              {steps.map((s) => {
                const reached =
                  steps.indexOf(s) <=
                  Math.max(
                    steps.indexOf(o.status),
                    steps.indexOf(o.shiprocket_status),
                  );
                return (
                  <div className={reached ? "done" : ""}>
                    <i>{reached ? "✓" : "•"}</i>
                    <div>
                      <b>
                        {s
                          .replaceAll("_", " ")
                          .replace(/\b\w/g, (c) => c.toUpperCase())}
                      </b>
                      <small>
                        {(() => {
                          const historyItem = o.status_history?.find(
                            (h: any) => h.status === s
                          );
                          return historyItem?.at
                            ? formatIST(historyItem.at)
                            : "Waiting";
                        })()}
                      </small>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}

function AdminCollectionView({
  title,
  collection,
  data,
}: {
  title: string;
  collection: string;
  data: any[];
}) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();

    if (!q) return data;

    return data.filter((item) =>
      JSON.stringify(item)
        .toLowerCase()
        .includes(q)
    );
  }, [data, search]);

  return (
    <section className="accountcard admincollection">
      <div className="sectionbar">
        <div>
          <span className="admin-eyebrow">
            MONGODB COLLECTION
          </span>

          <h2>{title}</h2>

          <small>
            {filtered.length} of {data.length} records
            {" · "}
            {collection}
          </small>
        </div>

        <div className="adminfilters">
          <input
            type="search"
            placeholder={`Search ${title.toLowerCase()}...`}
            value={search}
            onChange={(e) =>
              setSearch(e.target.value)
            }
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty">
          No records found.
        </div>
      ) : (
        <div className="admincollection-list">
          {filtered.map((item, index) => (
            <div
              className="admincollection-record"
              key={
                item?._id ||
                item?.id ||
                `${collection}-${index}`
              }
            >
              <div className="admincollection-record-head">
                <span>
                  RECORD #{index + 1}
                </span>

                {item?._id && (
                  <code>
                    {String(item._id)}
                  </code>
                )}
              </div>

              <div className="admincollection-fields">
                {Object.entries(item).map(
                  ([key, value]: [
                    string,
                    any
                  ]) => {
                    if (key === "_id") {
                      return null;
                    }

                    let display = value;

                    if (
                      value !== null &&
                      typeof value === "object"
                    ) {
                      try {
                        display = JSON.stringify(
                          value,
                          null,
                          2
                        );
                      } catch {
                        display = String(value);
                      }
                    }

                    return (
                      <div
                        className="admincollection-field"
                        key={key}
                      >
                        <span>
                          {key
                            .replaceAll("_", " ")
                            .replace(/\b\w/g, (c) =>
                              c.toUpperCase()
                            )}
                        </span>

                        <strong>
                          {String(
                            display ?? "—"
                          )}
                        </strong>
                      </div>
                    );
                  }
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Admin() {
  const { user, setUser, authReady, logout } = useApp();

  const [tab, setTab] = useState("dashboard");
  const [mobileAdminOpen, setMobileAdminOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<any>({});
  const [orders, setOrders] = useState<any[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [emails, setEmails] = useState<any[]>([]);
  const [deliverySettings, setDeliverySettings] = useState({
  enabled: false,
  charge: 0,
});
  const [adminCollections, setAdminCollections] = useState<Record<string, any[]>>({
    addresses: [],
    admins: [],
    messages: [],
    password_otps: [],
    sessions: [],
    signup_otps: [],
    users: [],
  });
  const [selected, setSelected] = useState<any>(null);
  const [customerSelected, setCustomerSelected] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [adminAccessChecked, setAdminAccessChecked] = useState(false);

  // Re-check the server session before redirecting away from /admin.
  // The server is authoritative; an outdated in-memory customer profile
  // must not override a valid admin session after 2FA.
  useEffect(() => {
    let active = true;
    if (!authReady) return () => { active = false; };
    if (user?.role === "admin") {
      setAdminAccessChecked(true);
      return () => { active = false; };
    }

    setAdminAccessChecked(false);
    api("/auth/me")
      .then((result: any) => {
        if (!active) return;
        if (result?.user) setUser(result.user);
        setAdminAccessChecked(true);
      })
      .catch(() => {
        if (active) setAdminAccessChecked(true);
      });

    return () => { active = false; };
  }, [authReady, user?.role, setUser]);

  const load = async () => {
    setLoading(true);

    // Load each dashboard service independently. A failure in an optional
    // collection must never prevent orders, products, customers or stats
    // from rendering.
    const safeLoad = async <T,>(label: string, request: Promise<T>, fallback: T): Promise<T> => {
      try {
        return await request;
      } catch (error) {
        console.error(`Admin service failed: ${label}`, error);
        return fallback;
      }
    };

    try {
      const [
        s,
        o,
        p,
        c,
        e,
        deliveryData,
        addresses,
        messages,
        users,
      ] = await Promise.all([
        safeLoad("statistics", api("/admin/stats"), {}),
        safeLoad("orders", api("/admin/orders"), []),
        safeLoad("products", api("/admin/products"), []),
        safeLoad("customers", api("/admin/customers"), []),
        safeLoad("email logs", api("/admin/email-logs"), []),
        safeLoad("delivery settings", api("/admin/delivery-settings"), {}),
        safeLoad("addresses", api("/admin/collection/addresses"), []),
        safeLoad("messages", api("/admin/collection/messages"), []),
        safeLoad("users", api("/admin/collection/users"), []),
      ]);

      setStats(s && typeof s === "object" ? s : {});
      setOrders(Array.isArray(o) ? o : []);
      setProducts(Array.isArray(p) ? p : []);
      setCustomers(Array.isArray(c) ? c : []);
      setEmails(Array.isArray(e) ? e : []);
      setDeliverySettings({
        enabled: Boolean(deliveryData?.enabled),
        charge: Number(deliveryData?.charge || 0),
      });
      setAdminCollections({
        addresses: Array.isArray(addresses) ? addresses : [],
        admins: [],
        messages: Array.isArray(messages) ? messages : [],
        password_otps: [],
        sessions: [],
        signup_otps: [],
        users: Array.isArray(users) ? users : [],
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === "admin") load();
  }, [user]);

  useEffect(() => {
    if (user?.role !== "admin") return;

    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [user]);

  if (!authReady || !adminAccessChecked) {
    return <div role="status" aria-live="polite" className="loading">Verifying administrator session…</div>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== "admin") return <Navigate to="/account" replace />;

  const change = async (id: string, status: string) => {
    await api(`/admin/orders/${id}/status`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    });
    await load();
  };

  const visible = orders.filter(
    (o) =>
      (filter === "all" || o.status === filter) &&
      (query === "" ||
        `${o.order_number} ${o.customer_name} ${o.email} ${o.phone}`
          .toLowerCase()
          .includes(query.toLowerCase())),
  );

  const pendingOrders = orders.filter(
    (o) => o.status === "pending",
  ).length;

  const statusLabels: [string, string][] = [
    ["all", "All"],
    ["pending", "Pending"],
    ["confirmed", "Confirmed"],
    ["processing", "Processing"],
    ["packed", "Packed"],
    ["ready_to_ship", "Ready to Ship"],
    ["shipped", "Shipped"],
    ["out_for_delivery", "Out for Delivery"],
    ["delivered", "Delivered"],
    ["cancelled", "Cancelled"],
    ["payment_failed", "Payment Failed"],
    ["returned", "Returned"],
  ];

  const navGroups = [
  {
    title: "MAIN",
    items: [
      ["dashboard", "Dashboard", LayoutDashboard],
      ["orders", "Orders", ShoppingBag],
      ["customers", "Customers", UsersRound],
      ["addresses", "Addresses", MapPinned],
    ],
  },
  {
  title: "CATALOGUE",
  items: [
    ["products", "Products", Boxes],
    ["delivery", "Delivery Settings", Truck],
    ["home-content", "Home Page Manager", ImageIcon],
  ],
},
  {
    title: "MARKETING",
    items: [
      ["campaigns", "Festival Campaigns", Sparkles],
      ["bulk-orders", "Festival Bulk Orders", ShoppingBag],
    ],
  },
  {
    title: "COMMUNICATION",
    items: [
      ["messages", "Messages", MessagesSquare],
      ["emails", "Emails", Mail],
      ["automation", "WhatsApp & Events", MessageCircle],
    ],
  },
  {
    title: "ACCOUNTS",
    items: [
      ["users", "Users", UsersRound],
    ],
  },
];

  const collectionTabs: Record<
    string,
    { title: string; collection: string; data: any[] }
  > = {
    addresses: {
      title: "Customer Addresses",
      collection: "addresses",
      data: adminCollections.addresses,
    },
    messages: {
      title: "Customer Messages",
      collection: "messages",
      data: adminCollections.messages,
    },
    users: {
      title: "Customer Accounts",
      collection: "users",
      data: adminCollections.users,
    },
  };

  return (
  <>
    {/* ADMIN MOBILE TOP BAR */}
    <header className="admin-mobile-header">
      <div className="admin-mobile-brand">
        <div className="admin-mobile-logo">
          <img src="/logo.jpg" alt="Amma Home Foods" />
        </div>

        <div>
          <strong>AMMA HOME FOODS</strong>
          <small>ADMIN CONTROL CENTER</small>
        </div>
      </div>

      <div className="admin-mobile-actions">
        <button
          type="button"
          className="admin-mobile-menu-button"
          onClick={() => setMobileAdminOpen((v) => !v)}
          aria-expanded={mobileAdminOpen}
        >
          <LayoutDashboard size={17} />
          <span>
            {tab
              .replaceAll("_", " ")
              .replace(/\b\w/g, (c) => c.toUpperCase())}
          </span>
          <ChevronDown
            size={15}
            className={mobileAdminOpen ? "admin-chevron-open" : ""}
          />
        </button>

        <button
          type="button"
          className="admin-mobile-logout"
          onClick={logout}
          aria-label="Logout"
        >
          <LogOut size={17} />
        </button>
      </div>
    </header>

    <AnimatePresence>
  {mobileAdminOpen && (
    <>
      <motion.div
        className="admin-mobile-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={() => setMobileAdminOpen(false)}
      />

      <motion.div
        className="admin-mobile-menu"
        initial={{
          opacity: 0,
          y: -10,
          scale: 0.98,
        }}
        animate={{
          opacity: 1,
          y: 0,
          scale: 1,
        }}
        exit={{
          opacity: 0,
          y: -10,
          scale: 0.98,
        }}
      >
        {/* HEADER */}
        <div className="admin-mobile-menu-head">
          <div>
            <span>CONTROL CENTER</span>
            <strong>Admin Navigation</strong>
          </div>

          <button
            type="button"
            onClick={() => setMobileAdminOpen(false)}
            aria-label="Close admin navigation"
          >
            <X size={18} />
          </button>
        </div>

        {/* NAVIGATION GROUPS */}
        <div className="admin-mobile-menu-grid">
          {navGroups.map((group) => (
            <div
              className="admin-mobile-menu-group"
              key={group.title}
            >
              <small>{group.title}</small>

              {group.items.map(
                ([value, label, Icon]: any) => (
                  <button
                    key={value}
                    type="button"
                    className={
                      tab === value
                        ? "active"
                        : ""
                    }
                    onClick={() => {
                      setTab(value);
                      setMobileAdminOpen(false);
                    }}
                  >
                    <Icon size={17} />

                    <span>{label}</span>

                    {value === "orders" &&
                      pendingOrders > 0 && (
                        <em>{pendingOrders}</em>
                      )}
                  </button>
                )
              )}
            </div>
          ))}
        </div>

        {/* LOGOUT */}
        <button
          type="button"
          className="admin-mobile-menu-logout"
          onClick={logout}
        >
          <LogOut size={17} />
          Logout
        </button>
      </motion.div>
    </>
  )}
</AnimatePresence>

    <main className={sidebarCollapsed ? "admin admin-collapsed" : "admin"}>
        <aside className="adminside">
          <div className="admin-side-header">
            <div className="admin-side-brand-copy">
              <span>AMMA HOME FOODS</span>
              <small>ADMIN CONTROL CENTER</small>
            </div>
            <button type="button" className="admin-sidebar-toggle" onClick={() => setSidebarCollapsed((v) => !v)} aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"} title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}>
              <MenuIcon size={17} />
            </button>
          </div>

         <nav className="admin-side-nav">

  {navGroups.map((group) => (
    <div
      className="admin-nav-group"
      key={group.title}
    >

      <div className="admin-nav-heading">
        <span>{group.title}</span>
      </div>


      <div className="admin-nav-items">

        {group.items.map(
          ([value, label, Icon]: any) => {

            const isActive = tab === value;

            return (
              <button
                key={value}
                type="button"
                className={
                  isActive
                    ? "admin-nav-item active"
                    : "admin-nav-item"
                }
                onClick={() => setTab(value)}
              >

                {/* Active indicator */}

                <span className="admin-nav-active-bar" />


                {/* Icon */}

                <span className="admin-nav-icon">
                  <Icon size={17} strokeWidth={1.8} />
                </span>


                {/* Label */}

                <span className="admin-nav-label">
                  {label}
                </span>


                {/* Pending orders */}

                {value === "orders" &&
                pendingOrders > 0 ? (
                  <em className="admin-nav-badge">
                    {pendingOrders}
                  </em>
                ) : null}


                {/* Arrow */}

                <ChevronRight
                  className="admin-nav-arrow"
                  size={14}
                  strokeWidth={1.8}
                />

              </button>
            );
          }
        )}

      </div>

    </div>
  ))}

</nav>
        </aside>

        <div className="adminmain">
          <div className="admin-workspace-topline">
            <div className="admin-breadcrumb"><span>AMF</span><ChevronRight size={13} /><span>Control Center</span><ChevronRight size={13} /><strong>{tab.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}</strong></div>
            <span className="admin-workspace-status"><i /> LIVE WORKSPACE</span>
          </div>
          <div className="admintop">
            <div>
              <span>CONTROL CENTER</span>
              <h1>
                {tab
                  .replaceAll("_", " ")
                  .replace(/\b\w/g, (c) => c.toUpperCase())}
              </h1>
              <small className="livebadge">
                MongoDB connected · auto-refresh 20s
              </small>
            </div>

            <div className="admin-top-actions">
  <button
    type="button"
    onClick={load}
    disabled={loading}
    aria-label="Refresh dashboard"
  >
    <RefreshCw className={loading ? "spin" : ""} />
  </button>

  <button
    type="button"
    className="admin-logout-button"
    onClick={logout}
  >
    <LogOut size={15} />
    Logout
  </button>
</div>
          </div>

          {tab === "dashboard" && (
  <div className="premium-dashboard">

    {/* =====================================================
        WELCOME / HERO
        ===================================================== */}

    <section className="dashboard-hero">

      <div className="dashboard-hero-content">

        <div className="dashboard-eyebrow">
          <span className="dashboard-live-dot" />
          LIVE BUSINESS OVERVIEW
        </div>

        <h2>
          Good day, Admin.
          <br />
          <span>Here is your store performance.</span>
        </h2>

        <p>
          Monitor orders, revenue, customers and fulfilment
          from one central control center.
        </p>

        <div className="dashboard-hero-actions">

          <button
            type="button"
            className="dashboard-primary-btn"
            onClick={() => setTab("orders")}
          >
            <ShoppingBag size={17} />
            View Orders
            <ArrowRight size={16} />
          </button>

          <button
            type="button"
            className="dashboard-secondary-btn"
            onClick={() => setTab("products")}
          >
            <Boxes size={17} />
            Manage Products
          </button>

        </div>

      </div>

      <div className="dashboard-hero-orb">
        <div className="dashboard-orb-inner">
          <LayoutDashboard size={42} />
        </div>
      </div>

    </section>


    {/* =====================================================
        PRIMARY BUSINESS METRICS
        ===================================================== */}

    <section className="dashboard-section">

      <div className="dashboard-section-heading">

        <div>
          <span>BUSINESS SNAPSHOT</span>
          <h2>Today's Overview</h2>
        </div>

        <div className="dashboard-updated">
          <Activity size={14} />
          Live from MongoDB
        </div>

      </div>


      <div className="dashboard-metric-grid">


        {/* TOTAL ORDERS */}

        <div className="dashboard-metric-card featured">

          <div className="metric-top">

            <div className="metric-icon">
              <ShoppingBag size={20} />
            </div>

            <span className="metric-badge positive">
              <TrendingUp size={12} />
              Live
            </span>

          </div>

          <div className="metric-value">
            {stats.total_orders ?? 0}
          </div>

          <div className="metric-label">
            Total Orders
          </div>

          <div className="metric-footer">
            <span>
              All orders received
            </span>

            <button
              type="button"
              onClick={() => setTab("orders")}
            >
              <ArrowRight size={15} />
            </button>
          </div>

        </div>


        {/* TODAY */}

        <div className="dashboard-metric-card">

          <div className="metric-top">

            <div className="metric-icon">
              <Clock3 size={20} />
            </div>

            <span className="metric-mini-label">
              TODAY
            </span>

          </div>

          <div className="metric-value">
            {stats.today_orders ?? 0}
          </div>

          <div className="metric-label">
            Orders Today
          </div>

          <div className="metric-footer">
            <span>
              New orders today
            </span>
          </div>

        </div>


        {/* REVENUE */}

        <div className="dashboard-metric-card revenue-card">

          <div className="metric-top">

            <div className="metric-icon">
              <IndianRupee size={20} />
            </div>

            <span className="metric-badge positive">
              <TrendingUp size={12} />
              Revenue
            </span>

          </div>

          <div className="metric-value revenue-value">
            {formatINR(
              Math.round(
                stats.total_revenue || 0
              )
            )}
          </div>

          <div className="metric-label">
            Total Revenue
          </div>

          <div className="metric-footer">
            <span>
              Gross order revenue
            </span>
          </div>

        </div>


        {/* CUSTOMERS */}

        <div className="dashboard-metric-card">

          <div className="metric-top">

            <div className="metric-icon">
              <UsersRound size={20} />
            </div>

            <span className="metric-mini-label">
              ACCOUNTS
            </span>

          </div>

          <div className="metric-value">
            {stats.total_users ?? 0}
          </div>

          <div className="metric-label">
            Customers
          </div>

          <div className="metric-footer">

            <span>
              Registered customers
            </span>

            <button
              type="button"
              onClick={() => setTab("customers")}
            >
              <ArrowRight size={15} />
            </button>

          </div>

        </div>

      </div>

    </section>


    {/* =====================================================
        ORDER PIPELINE
        ===================================================== */}

    <section className="dashboard-section">

      <div className="dashboard-section-heading">

        <div>
          <span>FULFILMENT</span>
          <h2>Order Pipeline</h2>
        </div>

        <button
          type="button"
          className="dashboard-text-button"
          onClick={() => setTab("orders")}
        >
          Open order management
          <ArrowRight size={15} />
        </button>

      </div>


      <div className="pipeline-grid">


        <div
          className="pipeline-card warning"
          onClick={() => {
            setFilter("pending");
            setTab("orders");
          }}
        >

          <div className="pipeline-icon">
            <Clock3 size={19} />
          </div>

          <div>
            <strong>
              {stats.pending ?? 0}
            </strong>

            <span>
              Pending
            </span>
          </div>

          <ArrowRight size={16} />

        </div>


        <div
          className="pipeline-card"
          onClick={() => {
            setFilter("confirmed");
            setTab("orders");
          }}
        >

          <div className="pipeline-icon">
            <CheckCircle2 size={19} />
          </div>

          <div>
            <strong>
              {stats.confirmed ?? 0}
            </strong>

            <span>
              Confirmed
            </span>
          </div>

          <ArrowRight size={16} />

        </div>


        <div
          className="pipeline-card"
          onClick={() => {
            setFilter("processing");
            setTab("orders");
          }}
        >

          <div className="pipeline-icon">
            <Activity size={19} />
          </div>

          <div>
            <strong>
              {stats.processing ?? 0}
            </strong>

            <span>
              Processing
            </span>
          </div>

          <ArrowRight size={16} />

        </div>


        <div
          className="pipeline-card"
          onClick={() => {
            setFilter("packed");
            setTab("orders");
          }}
        >

          <div className="pipeline-icon">
            <Package size={19} />
          </div>

          <div>
            <strong>
              {stats.packed ?? 0}
            </strong>

            <span>
              Packed
            </span>
          </div>

          <ArrowRight size={16} />

        </div>


        <div
          className="pipeline-card"
          onClick={() => {
            setFilter("ready_to_ship");
            setTab("orders");
          }}
        >

          <div className="pipeline-icon">
            <Truck size={19} />
          </div>

          <div>
            <strong>
              {stats.ready_to_ship ?? 0}
            </strong>

            <span>
              Ready to Ship
            </span>
          </div>

          <ArrowRight size={16} />

        </div>


        <div
          className="pipeline-card"
          onClick={() => {
            setFilter("shipped");
            setTab("orders");
          }}
        >

          <div className="pipeline-icon">
            <Truck size={19} />
          </div>

          <div>
            <strong>
              {stats.shipped ?? 0}
            </strong>

            <span>
              Shipped
            </span>
          </div>

          <ArrowRight size={16} />

        </div>


        <div
          className="pipeline-card"
          onClick={() => {
            setFilter("out_for_delivery");
            setTab("orders");
          }}
        >

          <div className="pipeline-icon">
            <Truck size={19} />
          </div>

          <div>
            <strong>
              {stats.out_for_delivery ?? 0}
            </strong>

            <span>
              Out for Delivery
            </span>
          </div>

          <ArrowRight size={16} />

        </div>


        <div
          className="pipeline-card success"
          onClick={() => {
            setFilter("delivered");
            setTab("orders");
          }}
        >

          <div className="pipeline-icon">
            <CheckCircle2 size={19} />
          </div>

          <div>
            <strong>
              {stats.delivered ?? 0}
            </strong>

            <span>
              Delivered
            </span>
          </div>

          <ArrowRight size={16} />

        </div>

      </div>

    </section>


    {/* =====================================================
        PAYMENT HEALTH
        ===================================================== */}

    <section className="dashboard-lower-grid">


      <div className="dashboard-panel">

        <div className="dashboard-panel-header">

          <div>
            <span>PAYMENTS</span>
            <h2>Payment Health</h2>
          </div>

          <CreditCard size={21} />

        </div>


        <div className="payment-list">

          <div className="payment-row">

            <div className="payment-row-icon">
              <Clock3 size={17} />
            </div>

            <div>
              <strong>COD Pending</strong>
              <span>Cash collection pending</span>
            </div>

            <b>
              {formatINR(
                Math.round(
                  stats.pending_cod || 0
                )
              )}
            </b>

          </div>


          <div className="payment-row">

            <div className="payment-row-icon">
              <CheckCircle2 size={17} />
            </div>

            <div>
              <strong>Paid Orders</strong>
              <span>Successfully paid orders</span>
            </div>

            <b>
              {stats.paid_orders ?? 0}
            </b>

          </div>


          <div className="payment-row danger">

            <div className="payment-row-icon">
              <CircleAlert size={17} />
            </div>

            <div>
              <strong>Failed Payments</strong>
              <span>Requires attention</span>
            </div>

            <b>
              {stats.failed_payments ?? 0}
            </b>

          </div>

        </div>

      </div>


      {/* DATABASE / SYSTEM */}

      <div className="dashboard-panel system-panel">

        <div className="dashboard-panel-header">

          <div>
            <span>SYSTEM</span>
            <h2>System Status</h2>
          </div>

          <Database size={21} />

        </div>


        <div className="system-status">

          <div className="system-status-main">

            <div className="system-check">
              <CheckCircle2 size={23} />
            </div>

            <div>
              <strong>
                MongoDB Connected
              </strong>

              <span>
                Database is responding normally
              </span>
            </div>

          </div>


          <div className="system-status-line">
            <span>Connection</span>
            <b>Healthy</b>
          </div>

          <div className="system-status-line">
            <span>Dashboard refresh</span>
            <b>20 seconds</b>
          </div>

          <div className="system-status-line">
            <span>Orders loaded</span>
            <b>{orders.length}</b>
          </div>

          <div className="system-status-line">
            <span>Products loaded</span>
            <b>{products.length}</b>
          </div>

        </div>

      </div>

    </section>


    {/* =====================================================
        RECENT ORDERS
        ===================================================== */}

    <section className="dashboard-recent">

      <div className="dashboard-recent-header">

        <div>

          <span>ACTIVITY</span>

          <h2>
            Recent Orders
          </h2>

          <p>
            Latest orders loaded directly from MongoDB
          </p>

        </div>


        <button
          type="button"
          className="dashboard-primary-btn small"
          onClick={() => setTab("orders")}
        >
          View All Orders
          <ArrowRight size={15} />
        </button>

      </div>


      <div className="dashboard-recent-list">

        {orders.slice(0, 6).map((o) => (
          <OrderRow
            key={o._id}
            o={o}
            select={setSelected}
            change={change}
          />
        ))}

        {orders.length === 0 && (
          <div className="dashboard-empty">
            <ShoppingBag size={30} />
            <strong>No orders yet</strong>
            <span>
              New orders will appear here automatically.
            </span>
          </div>
        )}

      </div>

    </section>

  </div>
)}

          {tab === "orders" && (
            <section className="accountcard">
              <div className="sectionbar">
                <div>
                  <h2>Order Management</h2>
                  <small>{orders.length} orders loaded from MongoDB</small>
                </div>

                <div className="adminfilters">
                  <input
                    type="search"
                    placeholder="Search order/customer..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              </div>

              <div className="statuschips">
                {statusLabels.map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    className={filter === value ? "active" : ""}
                    onClick={() => setFilter(value)}
                  >
                    {label}
                    <span>
                      {value === "all"
                        ? orders.length
                        : orders.filter((o) => o.status === value).length}
                    </span>
                  </button>
                ))}
              </div>

              {visible.map((o) => (
                <OrderRow
                  key={o._id}
                  o={o}
                  select={setSelected}
                  change={change}
                />
              ))}
            </section>
          )}

          {tab === "customers" && (
            <section className="accountcard">
              <div className="sectionbar">
                <div>
                  <h2>Customers</h2>
                  <small>
                    Customer accounts and lifetime order metrics
                  </small>
                </div>
              </div>

              {customers.map((c) => (
                <div
                  key={c._id}
                  className="adminorder customerrow"
                  onClick={() => setCustomerSelected(c)}
                >
                  <div>
                    <b>{c.name}</b>
                    <small>
                      {c.email} · {c.phone || "No phone"}
                    </small>
                  </div>

                  <span>{c.order_count || 0} orders</span>
                  <strong>
                    {formatINR(Math.round(c.total_spent || 0))}
                  </strong>
                </div>
              ))}
            </section>
          )}

          {tab === "products" && (
            <ProductAdmin products={products} reload={load} />
          )}
          {tab === "campaigns" && (
            <CampaignStudio />
          )}
          {tab === "bulk-orders" && <BulkOrdersAdmin />}
          {tab === "home-content" && <HomeContentManager api={api} />}

          {tab === "delivery" && (
  <section className="accountcard">
    <div className="sectionbar">
      <div>
        <h2>Delivery Settings</h2>
        <small>Control delivery charges shown at checkout</small>
      </div>
    </div>

    <div style={{ padding: "24px" }}>

      <div style={{ marginBottom: "22px" }}>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          <input
            type="checkbox"
            checked={deliverySettings.enabled}
            onChange={(e) =>
              setDeliverySettings((prev) => ({
                ...prev,
                enabled: e.target.checked,
              }))
            }
          />

          Enable Delivery Charge
        </label>

        <small
          style={{
            display: "block",
            marginTop: "8px",
            opacity: 0.7,
          }}
        >
          OFF = Free delivery. ON = charge will be added to checkout.
        </small>
      </div>

      <div style={{ marginBottom: "22px" }}>
        <label
          style={{
            display: "block",
            marginBottom: "8px",
            fontWeight: 600,
          }}
        >
          Delivery Charge
        </label>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            maxWidth: "300px",
          }}
        >
          <IndianRupee size={18} />

          <input
            type="number"
            min="0"
            value={deliverySettings.charge}
            onChange={(e) =>
              setDeliverySettings((prev) => ({
                ...prev,
                charge: Number(e.target.value),
              }))
            }
            style={{
              width: "100%",
              padding: "12px 14px",
              border: "1px solid #ddd",
              borderRadius: "10px",
              fontSize: "16px",
            }}
          />
        </div>
      </div>

      <button
        type="button"
        className="dashboard-primary-btn"
        onClick={async () => {
          try {
            await api("/admin/delivery-settings", {
              method: "PUT",
              body: JSON.stringify({
                enabled: deliverySettings.enabled,
                charge: Number(deliverySettings.charge || 0),
              }),
            });

            alert("Delivery settings saved successfully.");
            await load();
          } catch (e: any) {
            alert(e.message || "Failed to save delivery settings.");
          }
        }}
      >
        Save Delivery Settings
      </button>

      <div style={{ marginTop: "20px" }}>
        <strong>Status: </strong>
        {deliverySettings.enabled
          ? `Enabled — ₹${deliverySettings.charge}`
          : "Disabled — FREE delivery"}
      </div>

    </div>
  </section>
)}

          {tab === "automation" && (
            <WhatsAppAutomationPanel api={api} />
          )}

          {tab === "emails" && (
            <section className="accountcard">
              <div className="sectionbar">
                <div>
                  <h2>Email Activity</h2>
                  <small>
                    Confirmation, payment, shipment and status delivery logs
                  </small>
                </div>
              </div>

              {emails.map((e) => (
                <div key={e._id} className="adminorder emailrow">
                  <div>
                    <b>{e.kind}</b>
                    <small>
                      {e.recipient} ·{" "}
                      {e.created_at
                        ? formatIST(e.created_at)
                        : ""}
                    </small>
                  </div>

                  <span className={e.sent ? "emailok" : "emailfail"}>
                    {e.sent ? "✓ Sent" : "⚠ Failed"}
                  </span>

                  <small>{e.error || "Delivery accepted"}</small>
                </div>
              ))}
            </section>
          )}

          {collectionTabs[tab] && (
            <AdminCollectionView
              title={collectionTabs[tab].title}
              collection={collectionTabs[tab].collection}
              data={collectionTabs[tab].data}
            />
          )}
        </div>

        {selected && (
          <OrderDrawer
            o={selected}
            close={() => setSelected(null)}
            change={change}
            reload={load}
          />
        )}

        {customerSelected && (
          <CustomerDrawer
            c={customerSelected}
            close={() => setCustomerSelected(null)}
            openOrder={setSelected}
          />
        )}
      </main>
    </>
  );
}

function OrderRow({
  o,
  select,
  change,
}: {
  o: any;
  select: (o: any) => void;
  change: (id: string, status: string) => void;
}) {
  const statuses = [
    "pending",
    "confirmed",
    "processing",
    "packed",
    "ready_to_ship",
    "shipped",
    "in_transit",
    "out_for_delivery",
    "delivered",
    "cancelled",
    "payment_failed",
    "returned",
  ];
  return (
    <div className="adminorder" onClick={() => select(o)}>
      <div>
        <b>{o.order_number}</b>
        <small>
          {o.customer_name} · {o.email} · {o.phone || "No phone"}
        </small>
        <small>
          {o.created_at ? formatIST(o.created_at) : ""}
        </small>
        <small>
          {o.source === "whatsapp" ? "WhatsApp order" : o.source ? String(o.source).replaceAll("_", " ") : "Website order"}
        </small>
      </div>
      <span>{formatINR(Number(o.total || 0))}</span>
      <span className="paymini">
        {o.payment_method?.toUpperCase()} · {o.payment_status}
      </span>
      <span className={`status ${o.status}`}>
        {String(o.status).replaceAll("_", " ")}
      </span>
      <select
        value={o.status}
        onChange={(e) => {
          e.stopPropagation();
          change(o._id, e.target.value);
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {statuses.map((s) => (
          <option key={s} value={s}>
            {s.replaceAll("_", " ")}
          </option>
        ))}
      </select>
    </div>
  );
}
function OrderDrawer({
  o,
  close,
  change,
  reload,
}: {
  o: any;
  close: () => void;
  change: (id: string, status: string) => Promise<void>;
  reload: () => Promise<void>;
}) {
  const [full, setFull] = useState<any>(o),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState("");
  const [courierId, setCourierId] = useState("");
  useEffect(() => {
    api(`/admin/orders/${o._id}`).then(setFull);
  }, [o._id]);
  const status = async (v: string) => {
    setBusy(true);
    try {
      await change(full._id, v);
      setFull({ ...full, status: v });
      setMsg("Order status updated");
    } finally {
      setBusy(false);
    }
  };
  const download = async () => {
    setBusy(true);
    try {
      const blob = await apiBlob(`/admin/orders/${full._id}/invoice`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${full.order_number}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  };
  const ship = async () => {
    setBusy(true);
    setMsg("");
    try {
      const r = await api(`/admin/orders/${full._id}/shiprocket`, { method: "POST" });
      const latest = r?.order || r;
      setFull((current: any) => ({ ...current, ...latest, shiprocket: r }));
      setMsg(
        r?.ok === false
          ? (r?.message || "Shiprocket did not return a complete shipment. Use Recover Existing Shipment; do not create another shipment.")
          : (r?.message || "Shiprocket shipment created. Assign a courier to generate the AWB.")
      );
      await reload();
    } catch (e: any) {
      setMsg(e.message || "Could not create the Shiprocket shipment.");
    } finally {
      setBusy(false);
    }
  };
  const reconcileShipment = async () => {
    setBusy(true);
    setMsg("");
    try {
      const r = await api(`/admin/orders/${full._id}/shiprocket/reconcile`, {
        method: "POST",
      });
      if (r?.order) setFull((current: any) => ({ ...current, ...r.order }));
      setMsg(r?.message || "Shiprocket reconciliation completed.");
      await reload();
    } catch (e: any) {
      setMsg(e.message || "Could not recover the existing Shiprocket shipment.");
    } finally {
      setBusy(false);
    }
  };
  const assignCourier = async () => {
    setBusy(true);
    setMsg("");
    try {
      const courier = courierId.trim();
      const r = await api(`/admin/orders/${full._id}/shiprocket/assign`, {
        method: "POST",
        body: JSON.stringify(courier ? { courier_id: Number(courier) } : {}),
      });
      const latest = r?.order || {};
      setFull((current: any) => ({ ...current, ...latest, awb: r?.awb || latest.awb, courier: r?.courier || latest.courier, tracking_url: r?.tracking_url || latest.tracking_url }));
      setMsg(r?.awb ? "Courier assigned and AWB generated." : "Shiprocket accepted the courier assignment. Check the shipment response.");
      await reload();
    } catch (e: any) {
      setMsg(e.message || "Courier assignment failed.");
    } finally {
      setBusy(false);
    }
  };
  const refreshTracking = async () => {
    setBusy(true);
    setMsg("");
    try {
      const r = await api(`/admin/orders/${full._id}/shiprocket/refresh`, { method: "POST" });
      if (r?.order) setFull((current: any) => ({ ...current, ...r.order }));
      setMsg(r?.message || "Tracking information refreshed from Shiprocket.");
      await reload();
    } catch (e: any) {
      setMsg(e.message || "Tracking refresh failed.");
    } finally {
      setBusy(false);
    }
  };
  const cancelShipment = async () => {
    if (!window.confirm("Cancel this Shiprocket shipment? This cannot be undone here.")) return;
    setBusy(true);
    setMsg("");
    try {
      await api(`/admin/orders/${full._id}/shiprocket/cancel`, { method: "POST" });
      setFull((current: any) => ({ ...current, status: "cancelled", shiprocket_status: "cancelled" }));
      setMsg("Shiprocket shipment cancellation requested.");
      await reload();
    } catch (e: any) {
      setMsg(e.message || "Shipment cancellation failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="drawerback" onClick={close}>
      <motion.aside
        className="drawer"
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="close" onClick={close}>
          <X />
        </button>
        <span>ORDER DETAILS</span>
        <h2>{full.order_number}</h2>
        <span className={`status ${full.status}`}>
          {String(full.status).replaceAll("_", " ")}
        </span>
        <section>
          <h3>Customer Account</h3>
          <p>
            <b>{full.customer_name}</b>
            <br />
            {full.email}
            <br />
            {full.phone || "No phone"}
            <br />
            <small>Account ID: {full.user_id || "_"}</small>
          </p>
        </section>
        <section>
          <h3>Delivery Address</h3>
          <p>
            {full.shipping?.name}
            <br />
            {full.shipping?.phone}
            <br />
            {full.shipping?.address}
            <br />
            {full.shipping?.city}, {full.shipping?.state} -{" "}
            {full.shipping?.pincode}
          </p>
        </section>
        <section>
          <h3>Items</h3>
          {full.items?.map((i: any, idx: number) => (
            <div key={idx} className="draweritem">
              <span>
                <b>{i.name}</b>
                <small>
                  {i.weight} × {i.quantity}
                </small>
              </span>
              <strong>{formatINR(Number(i.price * i.quantity))}</strong>
            </div>
          ))}
        </section>
        <section>
          <h3>Payment</h3>
          <p>
            <b>{full.payment_method?.toUpperCase()}</b> ·{" "}
            <span className={`status ${full.payment_status}`}>
              {full.payment_status}
            </span>
            <br />
            Amount: {formatINR(Number(full.total || 0))}
            <br />
            {full.payment_method === "razorpay" && (
              <>
                Razorpay Order: {full.razorpay_order_id || "_"}
                <br />
                Razorpay Payment: {full.payment_id || "_"}
                <br />
              </>
            )}
            COD Collected:{" "}
            {full.cod_collected_at
  ? formatIST(full.cod_collected_at)
  : "No"}
          </p>
          {full.payment_method === "cod" && full.payment_status !== "paid" && (
            <button
              className="btn secondary wide"
              onClick={async () => {
                await api(`/admin/orders/${full._id}/cod-collected`, {
                  method: "POST",
                });
                setFull({
                  ...full,
                  payment_status: "paid",
                  cod_collected_at: new Date().toISOString(),
                });
                await reload();
              }}
            >
              Mark COD Collected
            </button>
          )}
        </section>
        <section>
          <h3>Email Activity</h3>
          {(full.email_logs || []).length ? (
            full.email_logs.map((e: any, i: number) => (
              <p key={i}>
                <b>{e.kind}</b> · {e.sent ? "✓ Sent" : "⚠ Failed"}
                <br />
                <small>
                  {e.created_at ? formatIST(e.created_at) : ""}
                </small>
              </p>
            ))
          ) : (
            <p>No email logs returned for this order.</p>
          )}
        </section>
        <section>
          <h3>Shiprocket Fulfilment</h3>
          <p>
            Shiprocket Order ID: {full.shiprocket_order_id || "_"}
            <br />
            Shipment ID: {full.shipment_id || "_"}
            <br />
            AWB: {full.awb || full.awb_code || "_"}
            <br />
            Courier: {full.courier || full.courier_name || "_"}
            <br />
            Shipment status: {full.shiprocket_status || "_"}
            <br />
            Current location: {full.current_location || "_"}
            <br />
            Expected delivery: {full.estimated_delivery || "_"}
            <br />
            Last tracking update: {full.last_tracking_update ? formatIST(full.last_tracking_update) : "_"}
            <br />
            Shipment created: {full.shiprocket_created_at ? formatIST(full.shiprocket_created_at) : "_"}
          </p>
          {!full.shipment_id && !full.shiprocket_order_id && !full.shiprocket_created_at && !["created", "order_created"].includes(String(full.shiprocket_status || "").toLowerCase()) && (
            <button className="btn secondary wide" disabled={busy} onClick={ship}>
              Create Shiprocket Shipment
            </button>
          )}
          {!full.shipment_id && (full.shiprocket_order_id || full.shiprocket_created_at || ["created", "order_created"].includes(String(full.shiprocket_status || "").toLowerCase())) && (
            <div className="draweractions" style={{ marginTop: 10 }}>
              <p role="status">
                A Shiprocket creation attempt is already recorded, but its shipment ID is missing. Recover the existing record before any further shipment action.
              </p>
              <button className="btn secondary wide" disabled={busy} onClick={reconcileShipment}>
                {busy ? "Checking Shiprocket…" : "Recover Existing Shipment Details"}
              </button>
              <button
                className="btn secondary wide"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(
                    "Retry creating this Shiprocket order using the SAME Amma Home Foods order reference? Shiprocket's adhoc-order API is idempotent for the same order_id: it returns the existing order if present, otherwise creates it. No courier or AWB will be assigned by this action."
                  )) return;
                  void ship();
                }}
              >
                {busy ? "Submitting safely…" : "Retry Shiprocket Order (Same Order Reference)"}
              </button>
            </div>
          )}
          {full.shipment_id && (
            <>
              <div className="draweractions" style={{ marginTop: 10 }}>
                <input
                  aria-label="Optional Shiprocket courier ID"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="Courier ID (optional)"
                  value={courierId}
                  onChange={(event) => setCourierId(event.target.value.replace(/[^0-9]/g, ""))}
                  disabled={busy}
                />
                <button className="btn secondary" disabled={busy || Boolean(full.awb || full.awb_code)} onClick={assignCourier}>
                  {full.awb || full.awb_code ? "AWB Assigned" : "Assign Courier / Generate AWB"}
                </button>
                <button className="btn secondary" disabled={busy || !(full.awb || full.awb_code)} onClick={refreshTracking}>
                  <RefreshCw size={15} /> Refresh Tracking
                </button>
                {full.tracking_url && (
                  <a className="btn secondary" href={full.tracking_url} target="_blank" rel="noreferrer">
                    Track Shipment
                  </a>
                )}
                {full.status !== "delivered" && full.status !== "cancelled" && full.shiprocket_status !== "cancelled" && (
                  <button className="btn secondary" disabled={busy} onClick={cancelShipment}>
                    Cancel Shipment
                  </button>
                )}
              </div>
            </>
          )}
          {(full.tracking_history || []).length > 0 && (
            <div className="tracking-history">
              <h4>Courier tracking events</h4>
              {(full.tracking_history || []).slice(0, 12).map((event: any, index: number) => (
                <p key={index}>
                  <b>{event.activity || event.status || "Shipment update"}</b>
                  {event.location ? ` · ${event.location}` : ""}
                  <br />
                  <small>{event.date || event.at ? formatIST(event.date || event.at) : "Time unavailable"}</small>
                </p>
              ))}
            </div>
          )}
          {full.tracking_url && (
            <p><a href={full.tracking_url} target="_blank" rel="noreferrer">Open carrier tracking page</a></p>
          )}
        </section>
        <section>
          <h3>Order Timeline</h3>
          {full.status_history?.map((h: any, i: number) => (
            <p key={i}>
              <b>{String(h.status).replaceAll("_", " ")}</b> ·{" "}
              {h.at ? formatIST(h.at) : ""} ·{" "}
{h.source || h.by || "system"}
            </p>
          ))}
        </section>
        <div className="drawercontrols">
          <select
            disabled={busy}
            value={full.status}
            onChange={(e) => status(e.target.value)}
          >
            {[
              "pending",
              "confirmed",
              "processing",
              "packed",
              "ready_to_ship",
              "shipped",
              "in_transit",
              "out_for_delivery",
              "delivered",
              "cancelled",
              "payment_failed",
              "returned",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <button
            className="btn primary wide"
            disabled={busy}
            onClick={download}
          >
            Download Invoice PDF
          </button>
        </div>
        {msg && <div className="success">{msg}</div>}
      </motion.aside>
    </div>
  );
}
function CustomerDrawer({
  c,
  close,
  openOrder,
}: {
  c: any;
  close: () => void;
  openOrder: (o: any) => void;
}) {
  const [data, setData] = useState<any>(c);
  useEffect(() => {
    api(`/admin/customers/${c._id}`)
      .then(setData)
      .catch(() => {});
  }, [c._id]);
  return (
    <div className="drawerback" onClick={close}>
      <motion.aside
        className="drawer"
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="close" onClick={close}>
          <X />
        </button>
        <span>CUSTOMER PROFILE</span>
        <h2>{data.name}</h2>
        <section>
          <h3>Account</h3>
          <p>
            {data.email}
            <br />
            {data.phone || "No phone"}
            <br />
            Created:{" "}
            {data.created_at ? formatIST(data.created_at) : "_"}
            <br />
            Orders: {data.order_count || 0}
            <br />
            Lifetime paid: {formatINR(Math.round(data.total_spent || 0))}
          </p>
        </section>
        <section>
          <h3>This Customer's Orders</h3>
          {(data.orders || []).map((o: any) => (
            <button
              key={o._id}
              className="customerorder"
              onClick={() => openOrder(o)}
            >
              <b>{o.order_number}</b>
              <span>{formatINR(o.total)}</span>
              <small>
                {o.status} · {o.payment_status}
              </small>
            </button>
          ))}
        </section>
      </motion.aside>
    </div>
  );
}

function BulkOfferPricing({ products, reload }: any) {
  const [rows, setRows] = useState<any[]>([]);
  const [startAt, setStartAt] = useState("2026-10-13T00:00");
  const [endAt, setEndAt] = useState("2026-10-20T23:59");
  const [label, setLabel] = useState("Dasara Offer");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    setRows((products || []).map((p: any) => {
      const source = Array.isArray(p.prices) && p.prices.length ? p.prices : (p.variants || []);
      return {
        product_id: p._id,
        name: p.name,
        category: p.category,
        offer_active: !!p.offer_active,
        variants: source.map((v: any) => {
          const existing = (p.variants || []).find((x: any) => String(x.weight) === String(v.weight));
          return { weight: v.weight, price: Number(v.price || 0), regular_price: Number(existing?.regular_price || 0) };
        }),
      };
    }));
    const first = (products || []).find((p: any) => p.offer_start_at || p.offer_end_at);
    if (first?.offer_start_at) setStartAt(String(first.offer_start_at).slice(0, 16));
    if (first?.offer_end_at) setEndAt(String(first.offer_end_at).slice(0, 16));
    if (first?.offer_label) setLabel(first.offer_label);
  }, [products]);

  const updateRow = (productId: string, patch: any) => setRows((current) => current.map((row) => row.product_id === productId ? { ...row, ...patch } : row));
  const updateVariant = (productId: string, weight: string, value: number) => setRows((current) => current.map((row) => row.product_id !== productId ? row : { ...row, variants: row.variants.map((v: any) => v.weight === weight ? { ...v, regular_price: value } : v) }));
  const visible = rows.filter((r) => `${r.name} ${r.category}`.toLowerCase().includes(search.toLowerCase()));

  const save = async () => {
    setSaving(true);
    try {
      const result = await api("/admin/products/bulk-offers", {
        method: "PUT",
        body: JSON.stringify({ products: rows.map((r) => ({
          product_id: r.product_id,
          offer_active: r.offer_active,
          offer_start_at: startAt || null,
          offer_end_at: endAt || null,
          offer_label: label,
          variants: r.variants.map((v: any) => ({ weight: v.weight, regular_price: Number(v.regular_price || 0) })),
        })) }),
      });
      showToast(`Saved festive pricing for ${result.updated} products.`);
      await reload();
    } catch (e: any) {
      showToast(e?.message || "Could not save festive prices.", "error");
    } finally { setSaving(false); }
  };

  return <section className="accountcard" style={{ marginBottom: 22 }}>
    <div className="sectionbar"><div><h2>Festival Product Offers <small>Bulk pricing control</small></h2><small>Set regular prices per pack size, schedule the offer, and enable products in one save.</small></div><button className="btn primary" type="button" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save all offer settings"}</button></div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 12, padding: "12px 0 18px" }}>
      <label>Offer label<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Dasara Offer" /></label>
      <label>Starts at<input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} /></label>
      <label>Ends at<input type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} /></label>
      <label>Find product<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search all products" /></label>
    </div>
    <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}><thead><tr><th style={{ textAlign: "left", padding: 10 }}>Product</th><th style={{ textAlign: "left", padding: 10 }}>Pack size</th><th style={{ textAlign: "right", padding: 10 }}>Current offer price</th><th style={{ textAlign: "right", padding: 10 }}>Regular price</th><th style={{ textAlign: "center", padding: 10 }}>Enable</th></tr></thead><tbody>{visible.flatMap((row) => row.variants.map((v: any, i: number) => <tr key={`${row.product_id}-${v.weight}`} style={{ borderTop: "1px solid #e7ece8" }}>
      {i === 0 && <td rowSpan={row.variants.length} style={{ padding: 10, verticalAlign: "top", minWidth: 180 }}><strong>{row.name}</strong><small style={{ display: "block", color: "#718078" }}>{row.category}</small></td>}
      <td style={{ padding: 10 }}>{v.weight}</td><td style={{ padding: 10, textAlign: "right", fontWeight: 700 }}>₹{Number(v.price).toLocaleString("en-IN")}</td>
      <td style={{ padding: 8, textAlign: "right" }}><input aria-label={`${row.name} ${v.weight} regular price`} type="number" min={0} value={v.regular_price || ""} placeholder="Enter verified price" style={{ width: 150, textAlign: "right" }} onChange={(e) => updateVariant(row.product_id, v.weight, Number(e.target.value || 0))} /></td>
      {i === 0 && <td rowSpan={row.variants.length} style={{ padding: 10, textAlign: "center", verticalAlign: "top" }}><input aria-label={`Enable offer for ${row.name}`} type="checkbox" checked={row.offer_active} onChange={(e) => updateRow(row.product_id, { offer_active: e.target.checked })} /></td>}
    </tr>))}</tbody></table></div>
    <p style={{ color: "#65736a", fontSize: 12, lineHeight: 1.5, marginTop: 12 }}>Safety check: only a verified normal selling price higher than the current offer price produces a discount badge. Leave a regular price blank until verified; no invented discounts are published. The backend recalculates order totals from the saved product and weight.</p>
  </section>;
}

function ProductAdmin({ products, reload }: any) {
  const emptyForm = {
    name: "",
    subtitle: "",
    description: "",
    category: "Pickles",
    images: [],
    variants: [{ weight: "1kg", price: 0, regular_price: 0 }],
    prices: [],
    offer_active: false,
    offer_start_at: "2026-10-13T00:00",
    offer_end_at: "2026-10-20T23:59",
    offer_label: "Dasara Offer",
    tags: [],
    isVeg: true,
    rating: 0,
    reviews: 0,
    is_active: true,
    featured: false,
    show_home: false,
    show_gallery: false,
    gallery_order: 0,
  };

  const [f, setF] = useState<any>(emptyForm);
  const [file, setFile] = useState<File | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /*
   * MongoDB compatibility:
   * Old products use `image`.
   * Newer products use `images`.
   */
  const getProductImage = (p: any) => {
  const raw =
    p?.images?.[0] ||
    p?.image ||
    p?.image_url ||
    p?.imageUrl ||
    p?.thumbnail ||
    p?.photo ||
    "";

  if (!raw) return "/logo.jpg";

  // Already a complete URL
  if (/^https?:\/\//i.test(raw)) return raw;

  // Keep frontend/public assets
  if (raw.startsWith("/assets/") || raw.startsWith("/images/")) {
    return raw;
  }

  // Backend-uploaded image
  if (raw.startsWith("/")) {
    return `${API}${raw}`;
  }

  return `${API}/${raw}`;
};

  const startCreate = () => {
    setEditingId(null);
    setF({
      ...emptyForm,
      variants: [{ weight: "1kg", price: 0, regular_price: 0 }],
      offer_active: false,
    });
    setFile(null);
  };

  const editProduct = (p: any) => {
    setEditingId(p._id);

    setF({
      name: p.name || "",
      subtitle: p.subtitle || "",
      description: p.description || "",
      category: p.category || "Pickles",

      /*
       * Support both:
       * images: [...]
       * image: "..."
       */
      images:
        Array.isArray(p.images) && p.images.length
          ? [...p.images]
          : p.image
          ? [p.image]
          : [],

      variants:
        Array.isArray(p.prices) && p.prices.length
          ? p.prices.map((v: any) => {
              const existing = (p.variants || []).find((x: any) => String(x.weight) === String(v.weight));
              return { weight: v.weight || "", price: Number(v.price || 0), regular_price: Number(existing?.regular_price || 0) };
            })
          : Array.isArray(p.variants) && p.variants.length
            ? p.variants.map((v: any) => ({ weight: v.weight || "", price: Number(v.price || 0), regular_price: Number(v.regular_price || 0) }))
            : [{ weight: "1kg", price: 0, regular_price: 0 }],
      prices: Array.isArray(p.prices) ? [...p.prices] : [],
      offer_active: !!p.offer_active,
      offer_start_at: String(p.offer_start_at || "2026-10-13T00:00").slice(0, 16),
      offer_end_at: String(p.offer_end_at || "2026-10-20T23:59").slice(0, 16),
      offer_label: p.offer_label || "Dasara Offer",

      tags: Array.isArray(p.tags) ? [...p.tags] : [],

      isVeg: p.isVeg !== false,
      rating: Number(p.rating || 0),
      reviews: Number(p.reviews || 0),

      is_active: p.is_active !== false,
      featured: !!p.featured,
      show_home: !!p.show_home,
      show_gallery: !!p.show_gallery,
      gallery_order: Number(p.gallery_order || 0),
    });

    setFile(null);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  const save = async () => {
    if (!f.name.trim()) {
      alert("Please enter a product name.");
      return;
    }

    setSaving(true);

    try {
      let savedProduct: any;

      if (editingId) {
        /*
         * EDIT EXISTING PRODUCT
         */
        savedProduct = await api(`/admin/products/${editingId}`, {
          method: "PUT",
          body: JSON.stringify({
            ...f,
            prices: f.variants.map((v: any) => ({ weight: v.weight, price: Number(v.price || 0) })),
            name: f.name.trim(),
          }),
        });

        /*
         * Upload replacement/new primary image if selected.
         */
        if (file) {
          const fd = new FormData();
          fd.append("file", file);

          const imageResponse = await fetch(`${API}/admin/products/${editingId}/image?replace=true`, {
            method: "POST", credentials: "include",
            headers: csrfToken ? { "X-CSRF-Token": csrfToken } : {}, body: fd,
          });

          if (!imageResponse.ok) {
            const text = await imageResponse.text();
            throw new Error(
              text || "Image upload failed."
            );
          }
        }

        alert(`${f.name} updated successfully.`);
      } else {
        /*
         * CREATE NEW PRODUCT
         */
        savedProduct = await api("/admin/products", {
          method: "POST",
          body: JSON.stringify(f),
        });

        if (file) {
          const fd = new FormData();
          fd.append("file", file);

          const imageResponse = await fetch(`${API}/admin/products/${savedProduct._id}/image`, {
            method: "POST", credentials: "include",
            headers: csrfToken ? { "X-CSRF-Token": csrfToken } : {}, body: fd,
          });

          if (!imageResponse.ok) {
            const text = await imageResponse.text();
            throw new Error(
              text || "Image upload failed."
            );
          }
        }

        alert(`${f.name} created successfully.`);
      }

      startCreate();
      await reload();
    } catch (error: any) {
      console.error(error);
      alert(
        error?.message ||
          "Unable to save product. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (p: Product) => {
    try {
      await api(
        `/admin/products/${p._id}/status?is_active=${!p.is_active}`,
        {
          method: "PATCH",
        }
      );

      await reload();
    } catch (error: any) {
      alert(
        error?.message ||
          "Unable to change product status."
      );
    }
  };

  const del = async (p: Product) => {
    if (!confirm(`Delete ${p.name}?`)) return;

    try {
      await api(`/admin/products/${p._id}`, {
        method: "DELETE",
      });

      if (editingId === p._id) {
        startCreate();
      }

      await reload();
    } catch (error: any) {
      alert(
        error?.message ||
          "Unable to delete product."
      );
    }
  };

  return (
    <section className="accountcard">
      <div className="sectionbar">
        <div>
          <h2>
            Products <small>Master catalogue</small>
          </h2>

          <small>
            All products are loaded directly from MongoDB
          </small>
        </div>

        {editingId && (
          <button
            type="button"
            className="btn"
            onClick={startCreate}
          >
            + New Product
          </button>
        )}
      </div>

      <div className="productform">

        {editingId && (
          <div
            style={{
              padding: "12px 16px",
              marginBottom: "12px",
              borderRadius: "12px",
              background: "#eef7f0",
              fontWeight: 600,
            }}
          >
            Editing: {f.name}
          </div>
        )}

        <input
          placeholder="Product name"
          value={f.name}
          onChange={(e) =>
            setF({
              ...f,
              name: e.target.value,
            })
          }
        />

        <input
          placeholder="Subtitle"
          value={f.subtitle}
          onChange={(e) =>
            setF({
              ...f,
              subtitle: e.target.value,
            })
          }
        />

        <select
          value={f.category}
          onChange={(e) =>
            setF({
              ...f,
              category: e.target.value,
            })
          }
        >
          <option>Pickles</option>
          <option>Pindi Vantalu</option>
        </select>

        <textarea
          placeholder="Description"
          value={f.description}
          onChange={(e) =>
            setF({
              ...f,
              description: e.target.value,
            })
          }
        />

        {/* EXISTING IMAGE */}
        {f.images?.length > 0 && (
          <div style={{ margin: "10px 0" }}>
            <strong>Current Image</strong>

            <div
              style={{
                marginTop: "8px",
                width: "120px",
                height: "120px",
                borderRadius: "12px",
                overflow: "hidden",
                border: "1px solid #ddd",
                background: "#f5f5f5",
              }}
            >
              <img
                src={f.images[0]}
                alt={f.name}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                }}
                onError={(e) => {
                  e.currentTarget.src =
                    "/logo.jpg";
                }}
              />
            </div>
          </div>
        )}

        {/* NEW IMAGE */}
        <label>
          {editingId
            ? "Replace / Upload Product Image"
            : "Product Image"}
        </label>

        <input
          type="file"
          accept="image/*"
          onChange={(e) =>
            setFile(
              e.target.files?.[0] || null
            )
          }
        />

        {file && (
          <small>
            Selected: {file.name}
          </small>
        )}

        {/* VARIANTS */}
        <div>
          <strong>Pack Sizes / Prices</strong>
          <small style={{ display: "block", color: "#66736b", marginTop: 4 }}>Sale price is the current catalogue price. Regular price is the genuine normal selling price used to calculate the festival saving.</small>
        </div>
        <div className="offer-admin-panel" style={{ border: "1px solid #d9e6dc", borderRadius: 14, padding: 16, margin: "12px 0", background: "#f5faf6" }}>
          <strong>Festive offer controls</strong>
          <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "12px 0" }}>
            <input type="checkbox" checked={!!f.offer_active} onChange={(e) => setF({ ...f, offer_active: e.target.checked })} /> Enable scheduled offer for this product
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 12 }}>
            <label>Offer label<input value={f.offer_label || "Dasara Offer"} onChange={(e) => setF({ ...f, offer_label: e.target.value })} placeholder="Dasara Offer" /></label>
            <label>Offer starts<input type="datetime-local" value={f.offer_start_at || ""} onChange={(e) => setF({ ...f, offer_start_at: e.target.value })} /></label>
            <label>Offer ends<input type="datetime-local" value={f.offer_end_at || ""} onChange={(e) => setF({ ...f, offer_end_at: e.target.value })} /></label>
          </div>
          <small style={{ display: "block", marginTop: 8, color: "#66736b" }}>Offers only activate when the regular price is higher than the sale price and the current time is inside this schedule. Verify the regular price before enabling.</small>
        </div>

        {f.variants.map(
          (v: any, i: number) => (
            <div
              className="variantform"
              key={i}
            >
              <input
                placeholder="Weight"
                value={v.weight}
                onChange={(e) => {
                  const a = [...f.variants];

                  a[i] = {
                    ...v,
                    weight: e.target.value,
                  };

                  setF({
                    ...f,
                    variants: a,
                  });
                }}
              />

              <input
                type="number"
                placeholder="Price"
                value={v.price}
                onChange={(e) => {
                  const a = [...f.variants];

                  a[i] = {
                    ...v,
                    price: Number(
                      e.target.value
                    ),
                  };

                  setF({
                    ...f,
                    variants: a,
                  });
                }}
              />
              <input
                type="number"
                min="0"
                placeholder="Regular price (optional)"
                value={v.regular_price || ""}
                onChange={(e) => {
                  const a = [...f.variants];
                  a[i] = { ...v, regular_price: Number(e.target.value || 0) };
                  setF({ ...f, variants: a });
                }}
              />

              {f.variants.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const a =
                      f.variants.filter(
                        (_: any, index: number) =>
                          index !== i
                      );

                    setF({
                      ...f,
                      variants: a,
                    });
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          )
        )}

        <button
          type="button"
          onClick={() =>
            setF({
              ...f,
              variants: [
                ...f.variants,
                {
                  weight: "",
                  price: 0,
                  regular_price: 0,
                },
              ],
            })
          }
        >
          + Weight
        </button>

        {/* TAGS */}
        <input
          placeholder="Tags (comma separated)"
          value={(f.tags || []).join(", ")}
          onChange={(e) =>
            setF({
              ...f,
              tags: e.target.value
                .split(",")
                .map((x: string) =>
                  x.trim()
                )
                .filter(Boolean),
            })
          }
        />

        {/* FLAGS */}
        <label>
          <input
            type="checkbox"
            checked={f.isVeg}
            onChange={(e) =>
              setF({
                ...f,
                isVeg: e.target.checked,
              })
            }
          />{" "}
          Veg
        </label>

        <label>
          <input
            type="checkbox"
            checked={f.is_active}
            onChange={(e) =>
              setF({
                ...f,
                is_active:
                  e.target.checked,
              })
            }
          />{" "}
          Active
        </label>

        <label>
          <input
            type="checkbox"
            checked={f.featured}
            onChange={(e) =>
              setF({
                ...f,
                featured:
                  e.target.checked,
              })
            }
          />{" "}
          Featured
        </label>

        <label>
          <input
            type="checkbox"
            checked={f.show_home}
            onChange={(e) =>
              setF({
                ...f,
                show_home:
                  e.target.checked,
              })
            }
          />{" "}
          Home Showcase
        </label>

        <label>
          <input
            type="checkbox"
            checked={f.show_gallery}
            onChange={(e) =>
              setF({
                ...f,
                show_gallery:
                  e.target.checked,
              })
            }
          />{" "}
          Gallery
        </label>

        <input
          type="number"
          placeholder="Gallery order"
          value={f.gallery_order}
          onChange={(e) =>
            setF({
              ...f,
              gallery_order:
                Number(e.target.value) || 0,
            })
          }
        />

        <div
          style={{
            display: "flex",
            gap: "10px",
          }}
        >
          <button
            className="btn primary"
            type="button"
            onClick={save}
            disabled={saving}
          >
            {saving
              ? "Saving..."
              : editingId
              ? "Save Changes"
              : "Create Product"}
          </button>

          {editingId && (
            <button
              className="btn"
              type="button"
              onClick={startCreate}
              disabled={saving}
            >
              Cancel Edit
            </button>
          )}
        </div>
      </div>

      <BulkOfferPricing products={products} reload={reload} />

      {/* MONGODB PRODUCTS */}
      <div className="adminproductlist">
        {products.map((p: Product) => (
          <div key={p._id}>

            <img
              src={getProductImage(p)}
              alt={p.name}
              onError={(e) => {
                e.currentTarget.src =
                  "/logo.jpg";
              }}
            />

            <b>{p.name}</b>

            <span>{p.category}</span>

            <span
              className={
                p.is_active
                  ? "on"
                  : "off"
              }
            >
              {p.is_active
                ? "Active"
                : "Inactive"}
            </span>

            {/* EDIT */}
            <button
              type="button"
              onClick={() =>
                editProduct(p)
              }
            >
              Edit
            </button>

            {/* ACTIVATE / DEACTIVATE */}
            <button
              type="button"
              onClick={() =>
                toggle(p)
              }
            >
              {p.is_active
                ? "Deactivate"
                : "Activate"}
            </button>

            {/* DELETE */}
            <button
              type="button"
              onClick={() =>
                del(p)
              }
            >
              Delete
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function CustomerLoginRoute() {
  const { user, authReady } = useApp();
  if (!authReady) return <div style={{ minHeight: "60vh", display: "grid", placeItems: "center" }}>Loading your secure session…</div>;
  return user ? <Navigate to={user.role === "admin" ? "/admin" : "/account"} replace /> : <Login />;
}

function BulkOrderRoute() { return <BulkOrder />; }

function App() {
  return (
    <Provider>
      <SiteToast />
      <NetworkStatusBanner />
      <PushOptIn />
      <GlobalFestiveEffects />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/pickles" element={<ProductPage category="Pickles" />} />
        <Route
          path="/pindi-vantalu"
          element={<ProductPage category="Pindi Vantalu" />}
        />
        <Route path="/product/:id" element={<ProductDetail />} />
        <Route path="/login" element={<CustomerLoginRoute />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/verify-otp" element={<VerifyOTP />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/password-success" element={<PasswordSuccess />} />
        <Route path="/cart" element={<Cart />} />
        <Route path="/delivery" element={<DeliveryDetails />} />
        <Route path="/checkout" element={<PremiumCheckout />} />
        <Route path="/bulk-quote/:token" element={<BulkQuoteCheckout />} />
        <Route path="/bulk-orders" element={<BulkOrderRoute />} />
        <Route path="/bulk-order" element={<Navigate to="/bulk-orders" replace />} />
        <Route path="/privacy" element={<LegalPolicyPage />} />
        <Route path="/terms" element={<LegalPolicyPage />} />
        <Route path="/refund-policy" element={<LegalPolicyPage />} />
        <Route path="/cancellation-policy" element={<LegalPolicyPage />} />
        <Route path="/account" element={<Account />} />
        <Route path="/success/:id" element={<PremiumSuccess />} />
        <Route path="/orders/:id" element={<PremiumOrderDetails />} />
        <Route path="/track" element={<PremiumTrackOrder />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Provider>
  );
}
const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

createRoot(
  document.getElementById("root")!
).render(
  <GoogleOAuthProvider
    clientId={GOOGLE_CLIENT_ID}
  >
    <BrowserRouter>
      <ScrollToTop />

      {/* Dynamic SEO for every React route */}
      <SEO />

      <App />
    </BrowserRouter>
  </GoogleOAuthProvider>
);