import "./CampaignSuite.css";
import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  BarChart3,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Clock3,
  Copy,
  Eye,
  FileText,
  GripVertical,
  Image as ImageIcon,
  LayoutDashboard,
  Mail,
  MessageCircle,
  Search,
  Users,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Wand2,
  Zap,
} from "lucide-react";

const API = (import.meta.env.VITE_API_URL || "http://localhost:8000/api").replace(/\/$/, "");
const WHATSAPP_NUMBER = "919010420155";

const whatsappUrl = (message: string) =>
  `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;

async function req(path: string, opts: any = {}) {
  const token = localStorage.getItem("token");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(opts.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const method = (opts.method || "GET").toUpperCase();
  const csrf = sessionStorage.getItem("ahf:csrf");
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrf) headers["X-CSRF-Token"] = csrf;

  const r = await fetch(`${API}${path}`, { ...opts, headers, credentials: "include" });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(d?.detail || "Request failed");
  return d;
}

const formatDate = (value: any) =>
  value
    ? new Date(value).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "—";

const formatDateTime = (value: any) =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const statusMeta: Record<string, { label: string; tone: string }> = {
  approved: { label: "Approved", tone: "success" },
  pending_approval: { label: "Needs approval", tone: "warning" },
  draft: { label: "Draft", tone: "neutral" },
  rejected: { label: "Rejected", tone: "danger" },
};

const festivalTheme = (campaign: any) => {
  const key = String(campaign?.theme || campaign?.event_slug || campaign?.event || "").toLowerCase();
  if (key.includes("ganesh") || key.includes("vinay")) return "ganesh";
  if (key.includes("bathukamma")) return "bathukamma";
  if (key.includes("dasara") || key.includes("vijaya")) return "dasara";
  if (key.includes("diwali") || key.includes("deepavali")) return "diwali";
  if (key.includes("kartika")) return "kartika";
  if (key.includes("christmas")) return "christmas";
  return "default";
};

function StatCard({
  icon: Icon,
  label,
  value,
  helper,
  tone = "green",
}: {
  icon: any;
  label: string;
  value: string | number;
  helper: string;
  tone?: string;
}) {
  return (
    <div className={`mk-stat-card tone-${tone}`}>
      <div className="mk-stat-icon"><Icon size={18} /></div>
      <div className="mk-stat-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{helper}</small>
      </div>
    </div>
  );
}

function SectionTitle({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mk-section-title">
      <div>
        <span>{eyebrow}</span>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}

function EmptyState({ icon: Icon = Megaphone, title, text }: any) {
  return (
    <div className="mk-empty">
      <div className="mk-empty-icon"><Icon size={25} /></div>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}


/** Global, schedule-aware festive layer mounted once by App. */
export function GlobalFestiveEffects() {
  const [campaign, setCampaign] = useState<any>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try { const c = await req("/campaigns/active"); if (alive) setCampaign(c || null); }
      catch { if (alive) setCampaign(null); }
    };
    load();
    const id = window.setInterval(load, 60_000);
    return () => { alive = false; window.clearInterval(id); };
  }, []);
  const now = Date.now();
  const starts = campaign?.start_at ? new Date(campaign.start_at).getTime() : 0;
  const ends = campaign?.end_at ? new Date(campaign.end_at).getTime() : Number.POSITIVE_INFINITY;
  const live = Boolean(campaign) && campaign.show_festive_effects !== false && now >= starts && now <= ends;
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("ahf-festival-live", live);
    root.dataset.ahfFestival = live ? festivalTheme(campaign) : "off";
    return () => { root.classList.remove("ahf-festival-live"); delete root.dataset.ahfFestival; };
  }, [live, campaign?._id, campaign?.theme, campaign?.event_slug, campaign?.event]);
  if (!live) return null;
  const theme = festivalTheme(campaign);
  return <div className={`ahf-global-festive-layer theme-${theme}`} aria-hidden="true">
    <span className="ahf-festive-glow ahf-glow-a" />
    <span className="ahf-festive-glow ahf-glow-b" />
    <span className="ahf-festive-spark ahf-spark-a">✦</span>
    <span className="ahf-festive-spark ahf-spark-b">✧</span>
    <span className="ahf-festive-spark ahf-spark-c">✦</span>
    {theme === "christmas" ? (
      <>
        <span className="ahf-christmas-flake flake-a">❄</span>
        <span className="ahf-christmas-flake flake-b">✧</span>
        <span className="ahf-christmas-flake flake-c">❄</span>
        <span className="ahf-christmas-flake flake-d">✦</span>
      </>
    ) : (
      <>
        <span className="ahf-festive-diya ahf-diya-left">🪔</span>
        <span className="ahf-festive-diya ahf-diya-right">🪔</span>
      </>
    )}
  </div>;
}

/* ============================================================
   CUSTOMER-FACING FESTIVAL EXPERIENCE
   ============================================================ */

export function CampaignExperience({
  onAddToCart,
}: {
  onAddToCart?: (product: any, weight: string) => void;
}) {
  const [campaign, setCampaign] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [remaining, setRemaining] = useState("");
  const [countdownLabel, setCountdownLabel] = useState("OFFER ENDS IN");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;

    const load = async () => {
      try {
        const c = await req("/campaigns/active");
        if (!alive) return;
        setCampaign(c);

        if (c?.featured_category) {
          const result = await req(
            `/products?category=${encodeURIComponent(c.featured_category)}`
          );
          if (alive) {
            setProducts(
              Array.isArray(result)
                ? result.filter((p: any) => p.is_active !== false).slice(0, 6)
                : []
            );
          }
        }
      } catch (error) {
        console.error("Campaign loading failed:", error);
      } finally {
        if (alive) setLoaded(true);
      }
    };

    load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!campaign) {
      setRemaining("");
      return;
    }
    const update = () => {
      const now = Date.now();
      const start = campaign.start_at ? new Date(campaign.start_at).getTime() : 0;
      const end = campaign.end_at ? new Date(campaign.end_at).getTime() : Number.POSITIVE_INFINITY;
      const upcoming = Number.isFinite(start) && start > now;
      if (!upcoming && !Number.isFinite(end)) {
        setCountdownLabel("OFFER LIVE");
        setRemaining("");
        return;
      }
      setCountdownLabel(upcoming ? "OFFER STARTS IN" : "OFFER ENDS IN");
      const difference = (upcoming ? start : end) - now;
      if (difference <= 0) {
        setRemaining(upcoming ? "Offer is starting" : "Campaign ended");
        return;
      }
      const d = Math.floor(difference / 86400000);
      const h = Math.floor((difference % 86400000) / 3600000);
      const m = Math.floor((difference % 3600000) / 60000);
      const sec = Math.floor((difference % 60000) / 1000);
      setRemaining(`${String(d).padStart(2, "0")} : ${String(h).padStart(2, "0")} : ${String(m).padStart(2, "0")} : ${String(sec).padStart(2, "0")}`);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [campaign?.start_at, campaign?.end_at, campaign?._id]);

  if (!loaded || !campaign) return null;

  const theme = festivalTheme(campaign);
  const eventName = campaign.event || "Festival";
  const categoryLink = campaign.featured_category === "Pindi Vantalu" ? "/pindi-vantalu" : "/pickles";

  const track = (type: string) => {
    req(`/campaigns/${campaign._id}/event`, {
      method: "POST",
      body: JSON.stringify({ type }),
    }).catch(() => {});
  };

  const orderMessage = `Hi Amma Home Foods! I would like to order your ${eventName} festival specials. Please share the available products and prices.`;

  const getImage = (p: any) => p?.images?.[0] || p?.image || p?.image_url || "/placeholder.jpg";
  const getVariant = (p: any) => {
    if (Array.isArray(p?.prices) && p.prices.length) return p.prices[0];
    return Array.isArray(p?.variants) && p.variants.length ? p.variants[0] : null;
  };
  const getOfferPricing = (p: any, v: any) => {
    const sale = Number(v?.price || 0);
    const regular = Number(v?.regular_price || 0);
    const now = Date.now();
    const start = p?.offer_start_at ? new Date(p.offer_start_at).getTime() : 0;
    const end = p?.offer_end_at ? new Date(p.offer_end_at).getTime() : Number.POSITIVE_INFINITY;
    const live = Boolean(p?.offer_active) && now >= start && now <= end && regular > sale;
    if (p?.offer_active && regular > sale && !live) return { price: regular, regular, saved: 0, percent: 0, live: false };
    return { price: sale, regular: live ? regular : sale, saved: live ? regular - sale : 0, percent: live && regular ? Math.round((regular-sale)*100/regular) : 0, live };
  };

  const offerSection = campaign.show_offer !== false && campaign.offer_text ? (
    <section className={`mk-offer-ribbon theme-${theme}`}>
          <div className="mk-offer-ribbon-glow" aria-hidden="true" />
          <div className="mk-offer-ribbon-mark"><Sparkles size={22} /></div>
          <div className="mk-offer-ribbon-copy">
            <span>THE {eventName.toUpperCase()} EDITION</span>
            <h2>{campaign.offer_text}</h2>
            <p>Thoughtfully prepared festive favourites from our kitchen to your table.</p>
          </div>
          <Link to={campaign.cta_link || categoryLink} className="mk-offer-ribbon-cta" onClick={() => track("cta_click")}>
            {campaign.cta_text || "Explore the collection"} <ChevronRight size={17} />
          </Link>
        </section>
  ) : null;

  const productsSection = products.length > 0 ? (
    <section className="mk-products">
          <SectionTitle
            eyebrow={`✦ ${eventName.toUpperCase()} COLLECTION`}
            title={campaign.featured_category === "Pindi Vantalu" ? "Festival Favourites" : `${eventName} Collection`}
            description="Handpicked from the Amma Home Foods catalogue."
            action={<Link to={categoryLink} className="mk-text-link">View all <ChevronRight size={15} /></Link>}
          />

          <div className="mk-product-grid">
            {products.map((product: any, index: number) => {
              const variant = getVariant(product);
              const pricing = getOfferPricing(product, variant);
              const price = pricing.price ?? product?.price ?? 0;
              const weight = variant?.weight || "";
              return (
                <motion.article
                  key={product._id}
                  className="mk-product-card"
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.1 }}
                  transition={{ delay: index * 0.04 }}
                >
                  <Link
                    to={`/product/${product._id}`}
                    className="mk-product-image"
                    onClick={() => track("product_click")}
                  >
                    <img src={getImage(product)} alt={product.name} loading="lazy" />
                    {product.featured && <span>BEST SELLER</span>}
                  </Link>
                  <div className="mk-product-body">
                    <div className="mk-stars">★★★★★ <small>Premium selection</small></div>
                    <Link to={`/product/${product._id}`} onClick={() => track("product_click")}>
                      <h3>{product.name}</h3>
                    </Link>
                    <p>{product.subtitle || product.description || "Traditional homemade favourite"}</p>
                    <div className="mk-product-bottom">
                      <div className="mk-product-price">
                        {pricing.live && <><small className="mk-sale-label">{product.offer_label || "FESTIVE OFFER"} · {pricing.percent}% OFF</small><del>₹{Number(pricing.regular).toLocaleString("en-IN")}</del></>}
                        <strong>₹{Number(price).toLocaleString("en-IN")}</strong>
                        {weight && <small>/ {weight}</small>}
                        {pricing.live && <small className="mk-saved-line">You save ₹{Number(pricing.saved).toLocaleString("en-IN")}</small>}
                      </div>
                      <button
                        type="button"
                        className="mk-add"
                        disabled={!variant}
                        onClick={() => {
                          if (!variant) return;
                          onAddToCart?.(product, weight);
                          track("add_to_cart");
                        }}
                      >
                        <Plus size={16} /> Add
                      </button>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </div>
        </section>
  ) : null;

  const contactSection = (
    <section className="mk-campaign-contact">
        <div className="mk-contact-inner">
          <div>
            <span>NEED HELP WITH YOUR ORDER?</span>
            <h2>Talk to Amma Home Foods.</h2>
            <p>Ask about products, quantities, festival packs or delivery. Our team can help you on WhatsApp.</p>
          </div>
          <div className="mk-contact-actions">
            <a
              href={whatsappUrl(`Hi Amma Home Foods! I need help with my ${eventName} order.`)}
              target="_blank"
              rel="noopener noreferrer"
              className="mk-btn mk-btn-dark"
              onClick={() => track("contact_click")}
            >
              Chat on WhatsApp <Send size={16} />
            </a>
            <span>+91 90104 20155</span>
          </div>
        </div>
      </section>
  );

  const sectionOrder = Array.isArray(campaign.sections) ? campaign.sections : ["offer", "products", "contact"];
  const visibleSections: string[] = Array.from(new Set((sectionOrder as unknown[]).filter((key): key is string => typeof key === "string" && ["offer", "products", "contact"].includes(key))));

  return (
    <section className={`premium-campaign premium-campaign-v2 campaign-${theme}`}>
      {campaign.show_announcement !== false && (
        <div className="mk-public-marquee">
          <div className="mk-marquee-track">
            <span>✦ {campaign.announcement || `${eventName} Specials are now live`}</span>
            <b>•</b>
            <span>{campaign.show_offer !== false ? (campaign.offer_text || "Authentic homemade favourites for your celebration") : (campaign.announcement || `${eventName} Specials`)}</span>
            <b>•</b>
            <span>Free assistance on WhatsApp · +91 90104 20155</span>
            <b>•</b>
            <span>Shop Festival Collection</span>
            <b>•</b>
          </div>
        </div>
      )}

      <section
        className={`mk-festival-hero ${campaign.hero_image ? "has-artwork" : ""}`}
        style={
          campaign.hero_image
            ? {
                backgroundImage: `linear-gradient(90deg, rgba(5,20,13,.78) 0%, rgba(5,20,13,.52) 42%, rgba(5,20,13,.10) 78%), linear-gradient(0deg, rgba(5,20,13,.30), transparent 55%), url(${JSON.stringify(campaign.hero_image)})`,
              }
            : undefined
        }
      >
        <div className="mk-hero-orb orb-one" />
        <div className="mk-hero-orb orb-two" />
        <div className="mk-hero-grid" />

        <div className="mk-hero-inner">
          <motion.div
            className="mk-hero-copy"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
          >
            <span className="mk-public-kicker">✦ {campaign.eyebrow || `SHUBH ${eventName.toUpperCase()}`} ✦</span>
            {campaign.show_offer !== false && campaign.offer_text && (
              <div className="mk-hero-offer-pill"><Sparkles size={14} /> <span>{campaign.offer_text}</span></div>
            )}
            <h1>{campaign.hero_title || `${eventName} Specials`}</h1>
            <p>
              {campaign.hero_subtitle ||
                "Bring home authentic homemade flavours, crafted with care for every family celebration."}
            </p>

            <div className="mk-hero-proof">
              <span><i>✓</i> Homemade</span>
              <span><i>✓</i> Freshly packed</span>
              <span><i>✓</i> Premium ingredients</span>
            </div>

            <div className="mk-hero-actions">
              <Link
                to={campaign.cta_link || categoryLink}
                className="mk-btn mk-btn-gold"
                onClick={() => track("cta_click")}
              >
                {campaign.cta_text || "Shop Festival Specials"} <ChevronRight size={17} />
              </Link>
              <a
                href={whatsappUrl(orderMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="mk-btn mk-btn-glass"
                onClick={() => track("contact_click")}
              >
                Order on WhatsApp <Send size={16} />
              </a>
            </div>

            {campaign.show_countdown !== false && remaining && (
              <div className="mk-countdown-card">
                <div>
                  <Clock3 size={16} />
                  <span>{countdownLabel}</span>
                </div>
                <strong>{remaining}</strong>
                <small>Days&nbsp;&nbsp; Hours&nbsp;&nbsp; Minutes&nbsp;&nbsp; Seconds</small>
              </div>
            )}
          </motion.div>

        </div>
      </section>

      <section className="mk-trust-row">
        {[
          ["🌾", "Traditional recipes", "Authentic homemade flavour"],
          ["🥣", "Small-batch preparation", "Made with care"],
          ["📦", "Hygienic packing", "Packed fresh for orders"],
          ["💬", "Easy WhatsApp ordering", "+91 90104 20155"],
        ].map(([icon, title, sub]) => (
          <div key={title}>
            <span>{icon}</span>
            <div><strong>{title}</strong><small>{sub}</small></div>
          </div>
        ))}
      </section>

      {visibleSections.map((key) => (
        <React.Fragment key={key}>
          {key === "offer" ? offerSection : key === "products" ? productsSection : key === "contact" ? contactSection : null}
        </React.Fragment>
      ))}

      <section className="mk-campaign-footer">
        <div className="mk-footer-brand">
          <div className="mk-footer-mark">AMMA</div>
          <div><strong>HOME FOODS</strong><small>Traditional taste, thoughtfully made.</small></div>
        </div>
        <div className="mk-footer-links">
          <Link to={categoryLink}>Shop collection</Link>
          <a
            href={whatsappUrl(orderMessage)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => track("contact_click")}
          >
            WhatsApp orders <Send size={14} />
          </a>
        </div>
        <div className="mk-footer-copy">© {new Date().getFullYear()} Amma Home Foods</div>
      </section>
    </section>
  );
}

/* ============================================================
   ADMIN MARKETING CONTROL CENTER
   ============================================================ */

export function CampaignStudio() {
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [tab, setTab] = useState("overview");
  const [selected, setSelected] = useState<any>(null);
  const [ai, setAi] = useState({
    event: "Deepavali",
    offer: "10% OFF",
    products: "Pindi Vantalu",
    tone: "premium, warm, festive",
  });
  const [aiResult, setAiResult] = useState<any>(null);
  const [calendarMonth, setCalendarMonth] = useState(new Date(2026, 8, 1));
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");

  const load = async () => {
    setRefreshing(true);
    try {
      setCampaigns((await req("/admin/campaigns")) || []);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load().catch((e) => alert(e.message));
  }, []);

  const upcoming = useMemo(
    () =>
      campaigns
        .filter((c) => c.start_at)
        .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()),
    [campaigns]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return upcoming;
    return upcoming.filter((c) =>
      [c.name, c.event, c.approval_status, c.featured_category].join(" ").toLowerCase().includes(q)
    );
  }, [upcoming, query]);

  const active = campaigns.filter((c) => c.approval_status === "approved").length;
  const drafts = campaigns.filter((c) => c.approval_status === "draft").length;
  const approvals = campaigns.filter((c) => c.approval_status === "pending_approval").length;

  const create = () => {
    setSelected({
      name: "New Festival Campaign",
      event: "",
      event_slug: "festival",
      start_at: "",
      end_at: "",
      priority: 50,
      approval_status: "draft",
      show_countdown: true,
      show_announcement: true,
      show_festive_effects: true,
      show_offer: true,
      featured_category: "Pindi Vantalu",
      sections: ["offer", "products", "contact"],
    });
    setTab("editor");
  };

  const save = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      if (selected._id) {
        await req(`/admin/campaigns/${selected._id}`, {
          method: "PUT",
          body: JSON.stringify(selected),
        });
      } else {
        await req("/admin/campaigns", {
          method: "POST",
          body: JSON.stringify(selected),
        });
      }
      await load();
      setTab("campaigns");
      setSelected(null);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  const approve = async (id: string) => {
    try {
      await req(`/admin/campaigns/${id}/approve`, { method: "POST" });
      await load();
    } catch (e: any) {
      alert(e.message);
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this campaign permanently?")) return;
    try {
      await req(`/admin/campaigns/${id}`, { method: "DELETE" });
      await load();
    } catch (e: any) {
      alert(e.message);
    }
  };

  const aiGenerate = async () => {
    setBusy(true);
    try {
      setAiResult(await req("/admin/marketing/ai-generate", {
        method: "POST",
        body: JSON.stringify(ai),
      }));
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  const aiImage = async () => {
    setBusy(true);
    try {
      const prompt = `Premium editorial ecommerce hero image for Amma Home Foods, Telangana homemade pickles and Pindi Vantalu, ${ai.event}, elegant Indian festive styling, authentic food photography, warm premium lighting, no text, no logos`;
      const d = await req(`/admin/marketing/ai-image?prompt=${encodeURIComponent(prompt)}`, { method: "POST" });
      setAiResult((r: any) => ({ ...(r || {}), hero_image: d.url }));
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  const useAI = () => {
    if (!aiResult) return;
    setSelected((current: any) => ({
      ...(current || {
        name: `${ai.event} Campaign`,
        event: ai.event,
        event_slug: ai.event.toLowerCase().replace(/\s+/g, "-"),
        featured_category: ai.products,
        approval_status: "draft",
      }),
      ...aiResult,
      approval_status: "draft",
    }));
    setTab("editor");
  };

  const monthDays = () => {
    const y = calendarMonth.getFullYear();
    const m = calendarMonth.getMonth();
    const first = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    return [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => new Date(y, m, i + 1))];
  };

  const tabs = [
    ["overview", "Overview", LayoutDashboard],
    ["campaigns", "Campaigns", Megaphone],
    ["calendar", "Calendar", CalendarDays],
    ["ai", "AI Studio", Sparkles],
    ["media", "Media", ImageIcon],
    ["offers", "Offers", Tag],
    ["analytics", "Analytics", BarChart3],
    ["channels", "Channels", Send],
    ["custom-messaging", "Custom Messaging", Users],
  ] as const;

  return (
    <div className="mk-studio">
      <div className="mk-studio-shell">
        <aside className="mk-studio-side">
          <div className="mk-side-brand">
            <div className="mk-side-logo">AMMA</div>
            <div><strong>HOME FOODS</strong><small>MARKETING OS</small></div>
          </div>

          <div className="mk-side-label">WORKSPACE</div>
          <nav>
            {tabs.map(([value, label, Icon]) => (
              <button
                key={value}
                className={tab === value ? "active" : ""}
                onClick={() => setTab(value)}
              >
                <Icon size={17} />
                <span>{label}</span>
                {value === "campaigns" && approvals > 0 && <b>{approvals}</b>}
              </button>
            ))}
          </nav>

          <div className="mk-side-bottom">
            <div className="mk-system-status"><i /> Marketing system online</div>
            <small>Campaign automation · v2</small>
          </div>
        </aside>

        <main className="mk-studio-main">
          <header className="mk-studio-header">
            <div>
              <span className="mk-breadcrumb">MARKETING / {tabs.find((t) => t[0] === tab)?.[1]?.toUpperCase()}</span>
              <h1>{tab === "overview" ? "Marketing Command Center" : tabs.find((t) => t[0] === tab)?.[1]}</h1>
            </div>
            <div className="mk-header-actions">
              <button className="mk-icon-btn" title="Refresh" onClick={() => load()} disabled={refreshing}>
                <RefreshCw size={17} className={refreshing ? "mk-spin" : ""} />
              </button>
              <button className="mk-create-btn" onClick={create}>
                <Plus size={17} /> New campaign
              </button>
            </div>
          </header>

          {tab === "overview" && (
            <OverviewTab
              campaigns={campaigns}
              active={active}
              drafts={drafts}
              approvals={approvals}
              onOpen={(c: any) => { setSelected(c); setTab("editor"); }}
              onCreate={create}
              onApprove={approve}
            />
          )}

          {tab === "campaigns" && (
            <CampaignsTab
              campaigns={filtered}
              query={query}
              setQuery={setQuery}
              onCreate={create}
              onEdit={(c: any) => { setSelected(c); setTab("editor"); }}
              onApprove={approve}
              onDelete={remove}
            />
          )}

          {tab === "editor" && selected && (
            <CampaignEditor
              value={selected}
              setValue={setSelected}
              save={save}
              busy={busy}
              onBack={() => { setTab("campaigns"); setSelected(null); }}
            />
          )}

          {tab === "calendar" && (
            <CalendarTab
              campaigns={campaigns}
              calendarMonth={calendarMonth}
              setCalendarMonth={setCalendarMonth}
              monthDays={monthDays}
              onEdit={(c: any) => { setSelected(c); setTab("editor"); }}
            />
          )}

          {tab === "ai" && (
            <AIStudio
              ai={ai}
              setAi={setAi}
              result={aiResult}
              busy={busy}
              onGenerate={aiGenerate}
              onImage={aiImage}
              onUse={useAI}
            />
          )}

          {tab === "media" && <MediaManager />}
          {tab === "offers" && <OfferManager />}
          {tab === "analytics" && <Analytics campaigns={campaigns} />}
          {tab === "channels" && <ChannelManager campaigns={campaigns} />}
          {tab === "custom-messaging" && <CustomMessaging campaigns={campaigns} />}
        </main>
      </div>
    </div>
  );
}

function OverviewTab({ campaigns, active, drafts, approvals, onOpen, onCreate, onApprove }: any) {
  const next = campaigns
    .filter((c: any) => c.start_at)
    .sort((a: any, b: any) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())[0];

  return (
    <div className="mk-page">
      <div className="mk-welcome">
        <div>
          <span>AMMA HOME FOODS · MARKETING</span>
          <h2>Plan once. Publish beautifully.</h2>
          <p>Run festival campaigns from one place — schedule, AI content, offers, media, analytics and channels.</p>
        </div>
        <button className="mk-btn mk-btn-dark" onClick={onCreate}><Sparkles size={16} /> Build campaign</button>
      </div>

      <div className="mk-stat-grid">
        <StatCard icon={Zap} label="Approved campaigns" value={active} helper="Ready for automatic publishing" />
        <StatCard icon={Clock3} label="Awaiting approval" value={approvals} helper="Admin review required" tone="gold" />
        <StatCard icon={FileText} label="Draft campaigns" value={drafts} helper="Work in progress" tone="slate" />
        <StatCard icon={CalendarDays} label="Festival calendar" value={campaigns.length} helper="Campaigns in your workspace" tone="purple" />
      </div>

      <div className="mk-overview-grid">
        <section className="mk-panel mk-next-panel">
          <div className="mk-panel-head">
            <div><span>NEXT CAMPAIGN</span><h3>{next?.name || "No campaign scheduled"}</h3></div>
            {next && <button onClick={() => onOpen(next)}>Open <ChevronRight size={15} /></button>}
          </div>
          {next ? (
            <div className={`mk-next-visual theme-${festivalTheme(next)}`}>
              <div>
                <small>{next.event}</small>
                <strong>{next.hero_title || `${next.event} Specials`}</strong>
                <p>{next.offer_text || "Festival collection"}</p>
              </div>
              <div className="mk-next-date"><b>{formatDate(next.start_at)}</b><span>→</span><b>{formatDate(next.end_at)}</b></div>
            </div>
          ) : (
            <EmptyState icon={CalendarDays} title="Your calendar is clear" text="Create the first campaign to start your festival marketing plan." />
          )}
        </section>

        <section className="mk-panel">
          <div className="mk-panel-head"><div><span>WORKFLOW</span><h3>Campaign readiness</h3></div></div>
          <div className="mk-workflow">
            {[
  {
    n: "01",
    title: "Draft",
    text: "Create campaign structure",
    done: drafts > 0 || campaigns.length > 0,
  },
  {
    n: "02",
    title: "AI & media",
    text: "Create premium creative",
    done: true,
  },
  {
    n: "03",
    title: "Approval",
    text: "Admin reviews content",
    done: approvals === 0,
  },
  {
    n: "04",
    title: "Publish",
    text: "Automatic on schedule",
    done: active > 0,
  },
].map(({ n, title, text, done }) => (
  <div key={n} className={done ? "done" : ""}>
    <b>{done ? <Check size={14} /> : n}</b>
    <div>
      <strong>{title}</strong>
      <small>{text}</small>
    </div>
  </div>
))}
          </div>
        </section>
      </div>

      <section className="mk-panel">
        <div className="mk-panel-head">
          <div><span>UPCOMING</span><h3>Festival calendar at a glance</h3></div>
          <button onClick={() => onOpen(campaigns[0])} disabled={!campaigns[0]}>Manage <ChevronRight size={15} /></button>
        </div>
        <div className="mk-timeline">
          {campaigns.slice(0, 6).map((c: any, i: number) => (
            <button key={c._id || i} onClick={() => onOpen(c)} className={`mk-timeline-item theme-${festivalTheme(c)}`}>
              <div className="mk-timeline-dot" />
              <small>{formatDate(c.start_at)}</small>
              <strong>{c.event || c.name}</strong>
              <span>{statusMeta[c.approval_status]?.label || c.approval_status || "Draft"}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function campaignLifecycle(c: any) {
  if (c?.approval_status !== "approved") return statusMeta[c?.approval_status] || statusMeta.draft;
  const now = Date.now();
  const start = c?.start_at ? new Date(c.start_at).getTime() : 0;
  const end = c?.end_at ? new Date(c.end_at).getTime() : 0;
  if (end && end < now) return { label: "Ended", tone: "neutral" };
  if (start && start > now) return { label: "Offer starts soon", tone: "warning" };
  if (end && end - now <= 48 * 60 * 60 * 1000) return { label: "Offer ends soon", tone: "warning" };
  if (start && start <= now && (!end || end >= now)) return { label: "Offer live", tone: "success" };
  return statusMeta.approved;
}

function CampaignsTab({ campaigns, query, setQuery, onCreate, onEdit, onApprove, onDelete }: any) {
  return (
    <div className="mk-page">
      <SectionTitle
        eyebrow="CAMPAIGN LIBRARY"
        title="Festival campaigns"
        description="Every campaign has a schedule, approval state and publishing configuration."
        action={<button className="mk-create-btn" onClick={onCreate}><Plus size={16} /> Create campaign</button>}
      />

      <div className="mk-toolbar">
        <div className="mk-search"><Eye size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search campaigns, festivals or categories..." /></div>
        <span>{campaigns.length} campaign{campaigns.length === 1 ? "" : "s"}</span>
      </div>

      <div className="mk-campaign-table">
        <div className="mk-table-head">
          <span>CAMPAIGN</span><span>SCHEDULE</span><span>COLLECTION</span><span>STATUS</span><span />
        </div>
        {campaigns.length ? campaigns.map((c: any) => {
          const status = campaignLifecycle(c);
          return (
            <div className="mk-campaign-row" key={c._id}>
              <div className="mk-campaign-name">
                <div className={`mk-campaign-thumb theme-${festivalTheme(c)}`}><Sparkles size={19} /></div>
                <div><strong>{c.name}</strong><small>{c.event || "Festival campaign"}</small></div>
              </div>
              <div className="mk-table-date"><strong>{formatDate(c.start_at)}</strong><small>to {formatDate(c.end_at)}</small></div>
              <span className="mk-category-pill">{c.featured_category || "—"}</span>
              <span className={`mk-status ${status.tone}`}><i />{status.label}</span>
              <div className="mk-row-actions">
                <button onClick={() => onEdit(c)} title="Edit"><Pencil size={15} /></button>
                {c.approval_status !== "approved" && <button onClick={() => onApprove(c._id)} title="Approve"><CheckCircle2 size={15} /></button>}
                <button className="danger" onClick={() => onDelete(c._id)} title="Delete"><Trash2 size={15} /></button>
              </div>
            </div>
          );
        }) : <EmptyState title="No campaigns found" text="Create a campaign or clear your search." />}
      </div>
    </div>
  );
}

function CalendarTab({ campaigns, calendarMonth, setCalendarMonth, monthDays, onEdit }: any) {
  const monthLabel = calendarMonth.toLocaleString("en-IN", { month: "long", year: "numeric" });

  return (
    <div className="mk-page">
      <SectionTitle eyebrow="PLANNING CALENDAR" title="Festival schedule" description="Visualise launch windows and avoid overlapping campaign conflicts." />
      <div className="mk-calendar-panel">
        <div className="mk-calendar-head">
          <div><span>CAMPAIGN CALENDAR</span><h3>{monthLabel}</h3></div>
          <div className="mk-calendar-nav">
            <button onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1))}><ChevronLeft size={17} /></button>
            <button onClick={() => setCalendarMonth(new Date(2026, 8, 1))}>Today</button>
            <button onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1))}><ChevronRight size={17} /></button>
          </div>
        </div>
        <div className="mk-calendar-grid">
          {["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].map((x) => <b key={x}>{x}</b>)}
          {monthDays().map((d: Date | null, i: number) => {
            if (!d) return <div key={`blank-${i}`} className="mk-calendar-empty" />;
            const dayCampaigns = campaigns.filter((c: any) => {
              if (!c.start_at || !c.end_at) return false;
              const s = new Date(c.start_at);
              const e = new Date(c.end_at);
              const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
              return day >= new Date(s.getFullYear(), s.getMonth(), s.getDate()).getTime() &&
                day <= new Date(e.getFullYear(), e.getMonth(), e.getDate()).getTime();
            });
            return (
              <div key={i} className={`mk-calendar-day ${d.toDateString() === new Date().toDateString() ? "today" : ""}`}>
                <strong>{d.getDate()}</strong>
                <div>
                  {dayCampaigns.slice(0, 2).map((c: any) => (
                    <button key={c._id} className={`mk-calendar-chip theme-${festivalTheme(c)}`} onClick={() => onEdit(c)}>
                      <i />{c.event || c.name}
                    </button>
                  ))}
                  {dayCampaigns.length > 2 && <small>+{dayCampaigns.length - 2} more</small>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function AIStudio({ ai, setAi, result, busy, onGenerate, onImage, onUse }: any) {
  return (
    <div className="mk-page">
      <div className="mk-ai-hero">
        <div>
          <span><Sparkles size={13} /> AI CAMPAIGN COPILOT</span>
          <h2>Turn a festival brief into a campaign.</h2>
          <p>Generate structured commercial copy, then review it before it reaches customers.</p>
        </div>
        <div className="mk-ai-orbit"><Wand2 size={31} /></div>
      </div>

      <div className="mk-ai-layout">
        <section className="mk-panel">
          <div className="mk-panel-head"><div><span>CAMPAIGN BRIEF</span><h3>Tell AI what to create</h3></div></div>
          <div className="mk-form-grid">
            {Object.entries(ai).map(([key, value]: any) => (
              <label key={key} className={key === "tone" ? "full" : ""}>
                <span>{key.replaceAll("_", " ")}</span>
                <input value={value} onChange={(e) => setAi({ ...ai, [key]: e.target.value })} />
              </label>
            ))}
          </div>
          <div className="mk-ai-buttons">
            <button className="mk-create-btn" onClick={onGenerate} disabled={busy}><Wand2 size={16} /> {busy ? "Generating..." : "Generate campaign copy"}</button>
            <button className="mk-secondary-btn" onClick={onImage} disabled={busy}><ImageIcon size={16} /> Generate hero image</button>
          </div>
          <div className="mk-ai-note"><CheckCircle2 size={15} /><span>AI output is saved as draft. Publishing still requires admin approval.</span></div>
        </section>

        <section className="mk-panel mk-ai-preview">
          <div className="mk-panel-head"><div><span>LIVE PREVIEW</span><h3>{ai.event || "Festival"} campaign</h3></div><span className="mk-draft-pill">DRAFT</span></div>
          {result ? (
            <div className="mk-ai-result">
              {result.hero_image && <img src={result.hero_image} alt="" />}
              <div className="mk-ai-copy-preview">
                {result.eyebrow && <small>{result.eyebrow}</small>}
                <h2>{result.hero_title || `${ai.event} Specials`}</h2>
                <p>{result.hero_subtitle || "Premium festival campaign copy generated by AI."}</p>
                {result.offer_text && <strong>{result.offer_text}</strong>}
              </div>
              <button className="mk-create-btn" onClick={onUse}><Pencil size={15} /> Open in campaign editor</button>
            </div>
          ) : (
            <EmptyState icon={Sparkles} title="Nothing generated yet" text="Complete the brief and generate copy to preview the campaign here." />
          )}
        </section>
      </div>
    </div>
  );
}

function CampaignEditor({ value, setValue, save, busy, onBack }: any) {
  const [drag, setDrag] = useState<number | null>(null);
  const sections = (value.sections || ["offer", "products", "contact"]).filter((s: string) => ["offer", "products", "contact"].includes(s));

  const move = (from: number, to: number) => {
    const a = [...sections];
    const [x] = a.splice(from, 1);
    a.splice(to, 0, x);
    setValue({ ...value, sections: a });
  };

  const field = (key: string, label: string, type = "text", placeholder = "") => {
    const raw = value[key] ?? "";
    let inputValue = raw;
    if (type === "datetime-local" && raw) {
      const date = new Date(raw);
      if (!Number.isNaN(date.getTime())) inputValue = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    }
    return (
      <label>
        <span>{label}</span>
        <input type={type} value={inputValue} placeholder={placeholder} onChange={(e) => setValue({ ...value, [key]: e.target.value })} />
      </label>
    );
  };

  return (
    <div className="mk-page">
      <div className="mk-editor-top">
        <button className="mk-back-btn" onClick={onBack}><ChevronLeft size={16} /> Campaigns</button>
        <div><span>CAMPAIGN BUILDER</span><h2>{value.name || "New campaign"}</h2></div>
        <button className="mk-create-btn" onClick={save} disabled={busy}><Save size={16} /> {busy ? "Saving..." : "Save campaign"}</button>
      </div>

      <div className="mk-editor-grid">
        <section className="mk-panel">
          <div className="mk-panel-head"><div><span>01 · LIFECYCLE</span><h3>Schedule & approval</h3></div></div>
          <div className="mk-form-grid">
            {field("name", "Campaign name")}
            {field("event", "Festival / event")}
            {field("start_at", "Start", "datetime-local")}
            {field("end_at", "End", "datetime-local")}
            {field("priority", "Priority", "number")}
            <label><span>Featured category</span><select value={value.featured_category || "Pindi Vantalu"} onChange={(e) => setValue({ ...value, featured_category: e.target.value })}><option>Pindi Vantalu</option><option>Pickles</option></select></label>
            <label><span>Approval state</span><select value={value.approval_status || "draft"} onChange={(e) => setValue({ ...value, approval_status: e.target.value })}><option value="draft">Draft</option><option value="pending_approval">Pending approval</option><option value="approved">Approved</option></select></label>
            <label className="mk-toggle-field"><span>Global festive effects</span><span className="mk-toggle-line"><input type="checkbox" checked={value.show_festive_effects !== false} onChange={(e) => setValue({ ...value, show_festive_effects: e.target.checked })} /> Enable across all public pages</span></label>
          </div>
        </section>

        <section className="mk-panel">
          <div className="mk-panel-head"><div><span>02 · CONTENT</span><h3>Customer-facing message</h3></div><span className="mk-draft-pill">EDITABLE</span></div>
          <div className="mk-form-grid">
            {field("eyebrow", "Eyebrow", "text", "SHUBH DEEPAVALI")}
            {field("hero_title", "Hero title", "text", "Celebrate with Amma Home Foods")}
            <label className="full"><span>Hero subtitle</span><textarea rows={3} value={value.hero_subtitle ?? ""} onChange={(e) => setValue({ ...value, hero_subtitle: e.target.value })} /></label>
            {field("offer_text", "Offer / promotion", "text", "Festive favourites for a limited time")}
            <label className="mk-toggle-field"><span>Campaign offer section</span><span className="mk-toggle-line"><input type="checkbox" checked={value.show_offer !== false} onChange={(e) => setValue({ ...value, show_offer: e.target.checked })} /> Show offer ribbon on the campaign page</span></label>
            <div className="mk-campaign-offer-note full">Offer headline is promotional display text only. Set actual discounts in the Offers workspace or product offer pricing; checkout applies server-validated discounts.</div>
            <label className="full"><span>Scrolling announcement</span><input value={value.announcement ?? ""} onChange={(e) => setValue({ ...value, announcement: e.target.value })} /></label>
            {field("hero_image", "Cloudinary campaign artwork URL", "url", "https://res.cloudinary.com/.../image/upload/...")}
            {value.hero_image && <div className="mk-campaign-image-preview full"><img src={value.hero_image} alt="Campaign hero preview" /><small>This artwork fills the campaign hero. Use a high-resolution landscape image (ideally 16:9) with the main subject toward the right and open space on the left for campaign text. Upload in Media, then paste its secure Cloudinary URL here.</small></div>}
            {field("cta_text", "Shop CTA label", "text", "Shop Festival Specials")}
            {field("cta_link", "Shop CTA link", "text", "/pindi-vantalu")}
          </div>
        </section>

        <section className="mk-panel full">
          <div className="mk-panel-head"><div><span>03 · CAMPAIGN PAGE LAYOUT</span><h3>Scroll section sequence</h3></div><small>Reorder the offer, product collection and contact sections customers see below the hero</small></div>
          <div className="mk-section-list">
            {sections.map((s: string, i: number) => (
              <div
                key={`${s}-${i}`}
                draggable
                onDragStart={() => setDrag(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (drag !== null && drag !== i) move(drag, i); setDrag(null); }}
                className="mk-section-row"
              >
                <GripVertical size={16} />
                <b>{String(i + 1).padStart(2, "0")}</b>
                <span>{s.replaceAll("_", " ")}</span>
                <div>
                  <button onClick={() => i > 0 && move(i, i - 1)}><ChevronUp size={15} /></button>
                  <button onClick={() => i < sections.length - 1 && move(i, i + 1)}><ChevronDown size={15} /></button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function MediaManager() {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
            const csrf = sessionStorage.getItem("ahf:csrf");

      const headers: Record<string, string> = {};
      if (csrf) headers["X-CSRF-Token"] = csrf;

      const r = await fetch(`${API}/admin/campaigns/media`, {
        method: "POST",
        headers,
        credentials: "include",
        body: fd,
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || "Upload failed");
      setUrl(d.url);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mk-page">
      <SectionTitle eyebrow="CREATIVE LIBRARY" title="Campaign media" description="Upload premium festival creatives to Cloudinary and use their URLs in campaigns." />
      <div className="mk-media-layout">
        <section className="mk-panel mk-upload-panel">
          <div className="mk-upload-icon"><Upload size={22} /></div>
          <h3>Upload a creative</h3>
          <p>Use high-resolution JPG, PNG or WebP artwork for your campaign hero.</p>
          <label className="mk-file-drop">
            <ImageIcon size={20} />
            <strong>{file ? file.name : "Choose an image"}</strong>
            <small>Click to browse from your computer</small>
            <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </label>
          <button className="mk-create-btn" onClick={upload} disabled={!file || busy}><Upload size={16} /> {busy ? "Uploading..." : "Upload to Cloudinary"}</button>
        </section>

        <section className="mk-panel">
          <div className="mk-panel-head"><div><span>ASSET PREVIEW</span><h3>{url ? "Uploaded creative" : "No asset selected"}</h3></div></div>
          {url ? (
            <div className="mk-media-result"><img src={url} alt="Campaign creative" /><div className="mk-url-row"><code>{url}</code><button onClick={() => navigator.clipboard?.writeText(url)}><Copy size={15} /></button></div></div>
          ) : <EmptyState icon={ImageIcon} title="Your media will appear here" text="Upload an image to preview it and copy the Cloudinary URL." />}
        </section>
      </div>
    </div>
  );
}

function OfferManager() {
  const [code, setCode] = useState("");
  const [percent, setPercent] = useState(10);
  const [min, setMin] = useState(0);
  const [max, setMax] = useState(100);
  const [message, setMessage] = useState("");
  const [coupons, setCoupons] = useState<any[]>([]);
  const [bulkEnabled, setBulkEnabled] = useState(true);
  const [minimumQuantity, setMinimumQuantity] = useState(10);
  const [bulkMessage, setBulkMessage] = useState("");
  const [bulkOrders, setBulkOrders] = useState<any[]>([]);
  const refresh = async () => {
    try { setCoupons(await req("/admin/coupons")); } catch {}
    try { setBulkOrders(await req("/admin/bulk-orders")); } catch {}
    try { const cfg = await req("/bulk-orders/settings"); setBulkEnabled(Boolean(cfg.enabled)); setMinimumQuantity(Number(cfg.minimum_quantity || 10)); } catch {}
  };
  useEffect(() => { refresh(); }, []);
  const toggleCoupon = async (coupon:any) => {
    try { await req(`/admin/coupons/${coupon._id}`, { method: "PATCH", body: JSON.stringify({ active: !coupon.active }) }); await refresh(); } catch (e:any) { setMessage(e.message); }
  };
  const saveBulkSettings = async () => {
    try { await req("/admin/bulk-orders/settings", { method: "PUT", body: JSON.stringify({ enabled: bulkEnabled, minimum_quantity: minimumQuantity }) }); setBulkMessage("Bulk-order settings saved."); } catch (e:any) { setBulkMessage(e.message); }
  };

  const create = async () => {
    try {
      await req("/admin/coupons", {
        method: "POST",
        body: JSON.stringify({
          code,
          discount_type: "percent",
          discount_value: Number(percent),
          min_subtotal: Number(min),
          max_uses: Number(max),
          active: true,
        }),
      });
      setMessage("Coupon created successfully.");
      setCode("");
      await refresh();
    } catch (e: any) {
      setMessage(e.message);
    }
  };

  return (
    <div className="mk-page">
      <SectionTitle eyebrow="COMMERCIAL ENGINE" title="Offers & coupons" description="Discounts are calculated server-side at checkout. Campaign copy cannot change an order total." />
      <div className="mk-offer-layout">
        <section className="mk-panel">
          <div className="mk-panel-head"><div><span>CREATE OFFER</span><h3>New coupon</h3></div></div>
          <div className="mk-form-grid">
            <label><span>Coupon code</span><input placeholder="DIWALI10" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></label>
            <label><span>Discount %</span><input type="number" min="1" max="100" value={percent} onChange={(e) => setPercent(Number(e.target.value))} /></label>
            <label><span>Minimum subtotal</span><input type="number" min="0" value={min} onChange={(e) => setMin(Number(e.target.value))} /></label>
            <label><span>Maximum uses</span><input type="number" min="1" value={max} onChange={(e) => setMax(Number(e.target.value))} /></label>
          </div>
          <button className="mk-create-btn" onClick={create}><Tag size={16} /> Create coupon</button>
          {message && <div className="mk-inline-message"><CheckCircle2 size={15} /> {message}</div>}
        </section>
        <section className="mk-panel mk-offer-example">
          <span>OFFER PREVIEW</span>
          <div className="mk-coupon-card"><small>AMMA HOME FOODS</small><strong>{code || "FESTIVE10"}</strong><b>{percent}% OFF</b><p>Use at checkout on eligible festival orders.</p></div>
        </section>
      </div>
      <section className="mk-panel" style={{marginTop:18}}>
        <div className="mk-panel-head"><div><span>COUPON CONTROL</span><h3>Existing coupons</h3></div><button className="mk-create-btn" onClick={refresh}><RefreshCw size={15}/> Refresh</button></div>
        {coupons.length ? coupons.map((c:any) => <div key={c._id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"12px 0",borderBottom:"1px solid #e8eee9"}}><div><strong>{c.code}</strong><div style={{fontSize:12,color:"#647268"}}>{c.discount_type === "percent" ? `${c.discount_value}% off` : `₹${c.discount_value} off`} · Minimum ₹{c.min_subtotal || 0} · Used {c.used_count || 0}/{c.max_uses || "—"}</div></div><button className="mk-create-btn" onClick={() => toggleCoupon(c)}>{c.active ? "Disable" : "Enable"}</button></div>) : <p>No coupons found yet.</p>}
      </section>
      <section className="mk-panel" style={{marginTop:18}}>
        <div className="mk-panel-head"><div><span>BULK ORDER COLLECTION</span><h3>Enquiry controls</h3></div></div>
        <div className="mk-form-grid"><label><span>Collection status</span><select value={bulkEnabled ? "on" : "off"} onChange={e=>setBulkEnabled(e.target.value === "on")}><option value="on">Enabled</option><option value="off">Disabled</option></select></label><label><span>Minimum total packs</span><input type="number" min="1" value={minimumQuantity} onChange={e=>setMinimumQuantity(Math.max(1,Number(e.target.value)||1))}/></label></div>
        <button className="mk-create-btn" onClick={saveBulkSettings}><Save size={15}/> Save bulk settings</button>{bulkMessage && <p>{bulkMessage}</p>}
      </section>
      <section className="mk-panel" style={{marginTop:18}}>
        <div className="mk-panel-head"><div><span>WHOLESALE PIPELINE</span><h3>Bulk enquiries</h3></div><button className="mk-create-btn" onClick={refresh}><RefreshCw size={15}/> Refresh</button></div>
        {bulkOrders.length ? bulkOrders.map((o:any)=><div key={o._id} style={{padding:"14px 0",borderBottom:"1px solid #e8eee9",display:"grid",gap:8}}><div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><strong>{o.name} · {o.phone}</strong><span>{o.total_quantity} packs · {o.city}</span></div><div style={{fontSize:12,color:"#657268"}}>{(o.products||[]).map((p:any)=>`${p.name} (${p.weight}) × ${p.quantity}`).join(" · ")}</div><div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><span style={{fontSize:12}}>Status: {o.status}</span><select aria-label={`Status for ${o.name}`} value={o.status} onChange={async e=>{try{await req(`/admin/bulk-orders/${o._id}`,{method:"PATCH",body:JSON.stringify({status:e.target.value})});await refresh();}catch(err:any){setBulkMessage(err.message);}}}><option value="new">New</option><option value="contacted">Contacted</option><option value="quoted">Quoted</option><option value="confirmed">Confirmed</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></div></div>) : <p>No bulk enquiries received yet.</p>}
      </section>
    </div>
  );
}

function Analytics({ campaigns }: { campaigns: any[] }) {
  const [stats, setStats] = useState<any[]>([]);

  useEffect(() => {
    req("/admin/campaign-analytics").then((d) => setStats(Array.isArray(d) ? d : [])).catch(() => {});
  }, []);

  const totalViews = stats.reduce((n, s) => n + Number(s.views || 0), 0);
  const totalCta = stats.reduce((n, s) => n + Number(s.cta_clicks || 0), 0);
  const totalProducts = stats.reduce((n, s) => n + Number(s.product_clicks || 0), 0);

  return (
    <div className="mk-page">
      <SectionTitle eyebrow="PERFORMANCE" title="Campaign analytics" description="Engagement captured from the campaign experience and customer CTAs." />
      <div className="mk-stat-grid">
        <StatCard icon={Eye} label="Campaign views" value={totalViews.toLocaleString("en-IN")} helper="Recorded impressions" />
        <StatCard icon={Send} label="CTA clicks" value={totalCta.toLocaleString("en-IN")} helper="Shop and contact actions" tone="gold" />
        <StatCard icon={Tag} label="Product clicks" value={totalProducts.toLocaleString("en-IN")} helper="Product detail interactions" tone="purple" />
        <StatCard icon={BarChart3} label="Campaigns tracked" value={campaigns.length} helper="Active workspace campaigns" tone="slate" />
      </div>
      <section className="mk-panel">
        <div className="mk-panel-head"><div><span>CAMPAIGN BREAKDOWN</span><h3>Performance by campaign</h3></div></div>
        {campaigns.length ? (
          <div className="mk-performance-list">
            {campaigns.map((c: any) => {
              const s = stats.find((x) => x._id === c._id) || {};
              const views = Number(s.views || 0);
              const clicks = Number(s.cta_clicks || 0);
              const rate = views ? ((clicks / views) * 100).toFixed(1) : "0.0";
              return (
                <div className="mk-performance-row" key={c._id}>
                  <div className={`mk-performance-icon theme-${festivalTheme(c)}`}><Sparkles size={17} /></div>
                  <div className="mk-performance-name"><strong>{c.name}</strong><small>{c.event}</small></div>
                  <div><span>Views</span><b>{views.toLocaleString("en-IN")}</b></div>
                  <div><span>CTA</span><b>{clicks.toLocaleString("en-IN")}</b></div>
                  <div><span>CTR</span><b>{rate}%</b></div>
                </div>
              );
            })}
          </div>
        ) : <EmptyState icon={BarChart3} title="No campaign data yet" text="Once customers interact with campaigns, performance will appear here." />}
      </section>
    </div>
  );
}

function CustomMessaging({ campaigns }: { campaigns: any[] }) {
  const [customers, setCustomers] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState<"whatsapp" | "email" | "both" | "android_push">("both");
  const [mode, setMode] = useState<"custom" | "campaign">("custom");
  const [campaignId, setCampaignId] = useState("");
  const [subject, setSubject] = useState("Amma Home Foods – A special update");
  const [message, setMessage] = useState("Hello {{customer_name}}, discover traditional homemade favourites from Amma Home Foods. Shop: {{website_url}}");
  const [imageUrl, setImageUrl] = useState("");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [ctaText, setCtaText] = useState("Shop Amma Home Foods");
  const [ctaLink, setCtaLink] = useState("https://www.ammahomepickles.in");
  const [previewTab, setPreviewTab] = useState<"email" | "whatsapp">("email");
  useEffect(() => { setPreviewTab(channel === "whatsapp" ? "whatsapp" : "email"); }, [channel]);
  const [messageOverrides, setMessageOverrides] = useState<Record<string, string>>({});
  const [editingCustomerId, setEditingCustomerId] = useState("");
  const [overrideDraft, setOverrideDraft] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [jobs, setJobs] = useState<any[]>([]);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [activeJob, setActiveJob] = useState("");
  const [rescheduleJob, setRescheduleJob] = useState("");
  const [rescheduleAt, setRescheduleAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [pushDiagnostics, setPushDiagnostics] = useState<any>(null);
  const [pushDiagnosticsBusy, setPushDiagnosticsBusy] = useState(false);

  const loadCustomers = async (term = search) => {
    const query = term.trim() ? `?q=${encodeURIComponent(term.trim())}&limit=2000` : "?limit=2000";
    const rows = await req(`/admin/marketing/customers${query}`);
    setCustomers(Array.isArray(rows) ? rows : []);
  };
  const loadJobs = async () => setJobs((await req("/admin/marketing/messages")) || []);
  useEffect(() => {
    loadCustomers("").catch((e: any) => setNotice(e.message));
    loadJobs().catch((e: any) => setNotice(e.message));
  }, []);

  const eligible = customers.filter((c) => c.marketing_opt_in);
  const selectedEligible = eligible.filter((c) => selectedIds.includes(c.id));
  const allEligibleSelected = eligible.length > 0 && eligible.every((c) => selectedIds.includes(c.id));
  useEffect(() => {
    if (!editingCustomerId) { setOverrideDraft(""); return; }
    setOverrideDraft(messageOverrides[editingCustomerId] || message);
  }, [editingCustomerId]);
  useEffect(() => {
    if (editingCustomerId && !selectedEligible.some((customer) => customer.id === editingCustomerId)) setEditingCustomerId("");
  }, [selectedIds, editingCustomerId]);
  const toggleCustomer = (id: string) => setSelectedIds((old) => old.includes(id) ? old.filter((x) => x !== id) : [...old, id]);
  const toggleAll = () => setSelectedIds((old) => allEligibleSelected ? old.filter((id) => !eligible.some((c) => c.id === id)) : [...new Set([...old, ...eligible.map((c) => c.id)])]);
  const chosenCampaign = campaigns.find((c) => c._id === campaignId);
  const activeCampaigns = campaigns.filter((c) => {
    if (c.approval_status !== "approved") return false;
    const now = Date.now();
    const end = c.end_at ? new Date(c.end_at).getTime() : Number.POSITIVE_INFINITY;
    return end >= now;
  });
  useEffect(() => {
    if (mode !== "campaign" || !chosenCampaign) return;
    const rawCampaignLink = String(chosenCampaign.cta_link || "/pickles").trim();
    const normalizedPath = rawCampaignLink
      .replace(/^https?:\/\/(?:www\.)?ammahomepickles\.in/i, "")
      .replace(/^\/?(?:www\.)?ammahomepickles\.in\/?/i, "/");
    const normalizedCampaignLink = /^https?:\/\//i.test(rawCampaignLink)
      ? rawCampaignLink
      : `https://www.ammahomepickles.in${normalizedPath.startsWith("/") ? normalizedPath : `/${normalizedPath}`}`;
    const parts = [chosenCampaign.announcement, chosenCampaign.offer_text]
      .map((part: any) => String(part || "").trim()).filter(Boolean);
    if (parts.length) setMessage(parts.join("\n\n"));
    setSubject(`${chosenCampaign.event || chosenCampaign.name} — Amma Home Foods`);
    setImageUrl(chosenCampaign.hero_image || "");
    setCtaText(chosenCampaign.cta_text || "Shop Festival Specials");
    setCtaLink(normalizedCampaignLink);
  }, [campaignId, mode]);
  const renderPreview = (value: string) => value.replaceAll("{{customer_name}}", selectedEligible[0]?.name || "Customer Name").replaceAll("{{campaign_name}}", chosenCampaign?.name || "Amma Home Foods").replaceAll("{{website_url}}", "https://www.ammahomepickles.in").replaceAll("{{order_count}}", "2");

  const uploadMessageImage = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setNotice("Choose an image file."); return; }
    if (file.size > 8 * 1024 * 1024) { setNotice("Image must be 8 MB or smaller."); return; }
    setUploadBusy(true); setNotice("Uploading message image...");
    try {
      const form = new FormData();
      form.append("file", file);
      const token = localStorage.getItem("token");
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const csrf = sessionStorage.getItem("ahf:csrf");
      if (csrf) headers["X-CSRF-Token"] = csrf;
      const response = await fetch(`${API}/admin/campaigns/media`, { method: "POST", body: form, headers, credentials: "include" });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.detail || "Image upload failed.");
      if (!data?.url) throw new Error("Upload completed but no image URL was returned.");
      setImageUrl(data.url);
      setNotice("Message image uploaded and added to the preview.");
    } catch (e: any) { setNotice(e.message || "Could not upload image."); }
    finally { setUploadBusy(false); }
  };

  const submit = async () => {
    if (!selectedIds.length) { setNotice("Select at least one customer."); return; }
    if (!message.trim()) { setNotice("Enter your message."); return; }
    if (mode === "campaign" && (!chosenCampaign || chosenCampaign.approval_status !== "approved")) { setNotice("Choose an approved campaign, or switch to an independent message."); return; }
    const scheduleIso = scheduledAt ? new Date(scheduledAt).toISOString() : null;
    const action = scheduleIso ? `Schedule this ${channel} message for ${new Date(scheduleIso).toLocaleString()}?` : `Queue this ${channel} message for ${selectedIds.length} selected customers? Only customers with current marketing consent will receive it.`;
    if (!window.confirm(action)) return;
    setBusy(true); setNotice(scheduleIso ? "Scheduling message..." : "Queueing message...");
    try {
      const result = await req("/admin/marketing/messages", {
        method: "POST",
        body: JSON.stringify({
          customer_ids: selectedIds,
          channel,
          subject,
          message,
          image_url: imageUrl,
          cta_text: ctaText,
          cta_link: ctaLink,
          message_overrides: Object.fromEntries(Object.entries(messageOverrides).filter(([id]) => selectedIds.includes(id))),
          campaign_id: mode === "campaign" ? campaignId : null,
          scheduled_at: scheduleIso,
        }),
      });
      if (!result?.ok || !result?.job?._id) {
        throw new Error("The server did not confirm that the message job was created. Refresh Execution History before trying again.");
      }
      const successNotice = `${result.message || "Message job created."} Eligible recipients: ${result.eligible_recipients ?? selectedIds.length}. Job: ${result.job.status || "queued"} · ID: ${result.job._id}.`;
      setScheduledAt("");
      setNotice(successNotice);
      try {
        await loadJobs();
      } catch (refreshError: any) {
        setNotice(`${successNotice} Execution History could not refresh: ${refreshError.message || "Please use Refresh jobs."}`);
      }
    } catch (e: any) { setNotice(e.message || "Could not create message job."); }
    finally { setBusy(false); }
  };

  const runPushDiagnostics = async () => {
    setPushDiagnosticsBusy(true);
    setPushDiagnostics(null);
    try {
      const result = await req("/admin/marketing/push-diagnostics");
      setPushDiagnostics(result);
    } catch (e: any) {
      setPushDiagnostics({ ok: false, error: e?.message || "Could not load Firebase diagnostics." });
    } finally {
      setPushDiagnosticsBusy(false);
    }
  };

  const inspectDeliveries = async (jobId: string) => {
    setActiveJob((current) => current === jobId ? "" : jobId);
    setDeliveries([]);
    try {
      const rows = await req(`/admin/marketing/messages/${jobId}/deliveries`);
      setDeliveries(Array.isArray(rows) ? rows : []);
      if (!Array.isArray(rows) || rows.length === 0) {
        setNotice("No recipient delivery records were saved for this job. Refresh after the backend diagnostic update is deployed.");
      }
    } catch (e: any) {
      setDeliveries([{
        _id: `request-error-${jobId}`,
        status: "error",
        error: e?.message || "Could not load recipient details.",
        channel: "diagnostics",
      }]);
      setNotice(e?.message || "Could not load recipient details.");
    }
  };

  const cancelJob = async (jobId: string) => {
    if (!window.confirm("Cancel this queued marketing message?")) return;
    try { await req(`/admin/marketing/messages/${jobId}`, { method: "DELETE" }); setNotice("Scheduled message cancelled."); await loadJobs(); }
    catch (e: any) { setNotice(e.message); }
  };
  const saveReschedule = async () => {
    if (!rescheduleJob || !rescheduleAt) return;
    try {
      await req(`/admin/marketing/messages/${rescheduleJob}/schedule`, { method: "PUT", body: JSON.stringify({ scheduled_at: new Date(rescheduleAt).toISOString() }) });
      setNotice("Scheduled message time updated."); setRescheduleJob(""); setRescheduleAt(""); await loadJobs();
    } catch (e: any) { setNotice(e.message); }
  };

  return (
    <div className="mk-page mk-custom-messaging">
      <SectionTitle eyebrow="DIRECT CUSTOMER COMMUNICATION" title="Custom messaging" description="Send an independent personalised message or use an approved website campaign as a starting point. Website publishing remains separate." />
      <div className="mk-custom-summary">
        <div><span>Customers loaded</span><strong>{customers.length}</strong></div>
        <div><span>Marketing opted-in</span><strong>{eligible.length}</strong></div>
        <div><span>Selected</span><strong>{selectedIds.length}</strong></div>
      </div>
      <section className="mk-panel">
        <div className="mk-panel-head">
          <div><span>ANDROID PUSH HEALTH</span><h3>Firebase delivery diagnostics</h3></div>
          <button type="button" disabled={pushDiagnosticsBusy} onClick={() => void runPushDiagnostics()}>{pushDiagnosticsBusy ? "Checking..." : "Run diagnostics"}</button>
        </div>
        <p className="mk-channel-notice">Read-only check of Firebase configuration and registered device-consent counts. It does not send a test notification or expose device tokens.</p>
        {pushDiagnostics && (
          <div className="mk-channel-notice" role="status">
            <strong>{pushDiagnostics.ok ? "Firebase configuration checks passed" : "Firebase configuration needs attention"}</strong>
            {pushDiagnostics.firebase && <>
              <div>Android project expected: {pushDiagnostics.firebase.expected_project_id || "not set"}</div>
              <div>Service-account project: {pushDiagnostics.firebase.service_account_project_id || "not available"}</div>
              <div>Project match: {pushDiagnostics.firebase.project_id_matches ? "Yes" : "No"}</div>
              <div>Service account JSON: {pushDiagnostics.firebase.service_account_json_valid ? "Valid" : "Missing or invalid"}</div>
              <div>Firebase Admin SDK: {pushDiagnostics.firebase.firebase_admin_available ? "Available" : "Unavailable"}</div>
              {pushDiagnostics.firebase.error && <div>{pushDiagnostics.firebase.error}</div>}
            </>}
            {pushDiagnostics.devices && <div>Registered devices: {pushDiagnostics.devices.registered} · Promotional consent: {pushDiagnostics.devices.promotional_consent} · Order updates consent: {pushDiagnostics.devices.order_updates_consent}</div>}
            {pushDiagnostics.error && <div>{pushDiagnostics.error}</div>}
          </div>
        )}
      </section>
      <section className="mk-panel">
        <div className="mk-panel-head"><div><span>STEP 01 · AUDIENCE</span><h3>Select customers</h3></div><button type="button" onClick={() => loadCustomers().catch((e: any) => setNotice(e.message))}>Refresh audience</button></div>
        <div className="mk-audience-toolbar">
          <label className="mk-audience-search"><Search size={16}/><input value={search} placeholder="Search name, email or phone" onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") loadCustomers(search).catch((x: any) => setNotice(x.message)); }}/></label>
          <button type="button" className="mk-secondary-btn" onClick={() => loadCustomers(search).catch((e: any) => setNotice(e.message))}>Search</button>
          <button type="button" className="mk-secondary-btn" onClick={toggleAll}>{allEligibleSelected ? "Deselect eligible shown" : "Select all eligible shown"}</button>
        </div>
        <div className="mk-audience-table-wrap">
          <table className="mk-audience-table"><thead><tr><th><input type="checkbox" aria-label="Select all eligible customers" checked={allEligibleSelected} onChange={toggleAll}/></th><th>Customer</th><th>Email</th><th>WhatsApp</th><th>Marketing consent</th></tr></thead>
            <tbody>{customers.map((c) => <tr key={c.id} className={!c.marketing_opt_in ? "is-ineligible" : ""}>
              <td><input type="checkbox" checked={selectedIds.includes(c.id)} disabled={!c.marketing_opt_in} onChange={() => toggleCustomer(c.id)} aria-label={`Select ${c.name}`}/></td>
              <td><strong>{c.name}</strong></td><td>{c.email || "—"}</td><td>{c.phone || "—"}</td>
              <td><span className={`mk-consent-pill ${c.marketing_opt_in ? "allowed" : "blocked"}`}>{c.marketing_opt_in ? "Opted in" : "Not opted in"}</span></td>
            </tr>)}</tbody>
          </table>
          {!customers.length && <EmptyState icon={Users} title="No customers found" text="Try another search or refresh the customer audience."/>}
        </div>
        <p className="mk-channel-notice">Only customers with current marketing consent can be selected. The backend rechecks consent before delivery. Android Push additionally requires a registered Android device and promotional push consent on that device.</p>
      </section>

      <section className="mk-panel">
        <div className="mk-panel-head"><div><span>STEP 02 · COMPOSE</span><h3>Build your message</h3></div></div>
        <div className="mk-form-grid">
          <label><span>Delivery channel</span><select value={channel} onChange={(e) => setChannel(e.target.value as any)}><option value="both">WhatsApp + Email</option><option value="whatsapp">WhatsApp only</option><option value="email">Email only</option><option value="android_push">Android App Push Notification</option></select></label>
          <label><span>Message source</span><select value={mode} onChange={(e) => setMode(e.target.value as any)}><option value="custom">Independent custom message</option><option value="campaign">Use approved campaign details</option></select></label>
          {mode === "campaign" && <label className="full"><span>Approved campaign</span><select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}><option value="">Select approved campaign</option>{activeCampaigns.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</select></label>}
          {channel !== "whatsapp" && <label className="full"><span>{channel === "android_push" ? "Notification title" : "Email subject"}</span><input value={subject} maxLength={180} onChange={(e) => setSubject(e.target.value)}/></label>}
          <label className="full"><span>Message content</span><textarea rows={6} maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Write your personalised message..."/></label>
        </div>
        <div className="mk-token-help"><strong>Personalisation fields</strong><code>{"{{customer_name}}"}</code><code>{"{{campaign_name}}"}</code><code>{"{{order_count}}"}</code><code>{"{{website_url}}"}</code></div>

        <div className="mk-message-media-editor">
          <div className="mk-message-media-heading">
            <div><span>CAMPAIGN CREATIVE</span><strong>Hero image & call to action</strong><small>Campaign image loads automatically. Upload a custom image to override it for this message.</small></div>
            <label className="mk-secondary-btn mk-upload-message-image">
              <Upload size={15}/>{uploadBusy ? "Uploading..." : imageUrl ? "Replace image" : "Upload image"}
              <input type="file" accept="image/*" disabled={uploadBusy} onChange={(e) => { void uploadMessageImage(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }}/>
            </label>
          </div>
          {imageUrl ? <div className="mk-message-image-current"><img src={imageUrl} alt="Selected campaign message image"/><div><strong>Image attached</strong><small>Cloud-hosted image · shared with selected channels</small><button type="button" className="mk-text-button" onClick={() => setImageUrl("")}>Remove image</button></div></div> : <div className="mk-message-image-empty"><ImageIcon size={22}/><span>No image selected</span><small>Upload an image or choose a campaign to use its hero creative.</small></div>}
          <div className="mk-form-grid mk-cta-fields">
            <label><span>CTA button label</span><input value={ctaText} maxLength={80} onChange={(e) => setCtaText(e.target.value)} placeholder="Shop Festival Specials"/></label>
            <label><span>CTA destination URL</span><input value={ctaLink} maxLength={2048} onChange={(e) => setCtaLink(e.target.value)} placeholder="https://www.ammahomepickles.in"/></label>
          </div>
        </div>

        <div className="mk-individual-editor">
          <div><strong>Individual customer message</strong><small>Optionally replace the shared message for a particular selected customer.</small></div>
          <select value={editingCustomerId} onChange={(e) => setEditingCustomerId(e.target.value)}>
            <option value="">Choose a selected customer</option>
            {selectedEligible.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.email || c.phone}</option>)}
          </select>
          {editingCustomerId && <>
            <textarea rows={4} value={overrideDraft} onChange={(e) => setOverrideDraft(e.target.value)} maxLength={5000}/>
            <div className="mk-custom-actions"><button className="mk-secondary-btn" type="button" onClick={() => setMessageOverrides((old) => ({ ...old, [editingCustomerId]: overrideDraft }))}>Save this customer's version</button><button className="mk-secondary-btn" type="button" onClick={() => setMessageOverrides((old) => { const next = { ...old }; delete next[editingCustomerId]; return next; })}>Use shared message</button><span>{messageOverrides[editingCustomerId] ? "Individual version saved" : "Using shared message"}</span></div>
          </>}
          <small>{Object.keys(messageOverrides).filter((id) => selectedIds.includes(id)).length} individual message overrides saved for this selection.</small>
        </div>

        <div className="mk-message-preview mk-premium-message-preview">
          <div className="mk-preview-head"><div><span>LIVE CREATIVE PREVIEW</span><strong>Review how your message appears</strong></div><div className="mk-preview-tabs"><button type="button" className={previewTab === "email" ? "active" : ""} onClick={() => setPreviewTab("email")}><Mail size={14}/> Email</button><button type="button" className={previewTab === "whatsapp" ? "active" : ""} onClick={() => setPreviewTab("whatsapp")}><MessageCircle size={14}/> WhatsApp</button></div></div>
          {previewTab === "email" ? (
            <div className="mk-email-preview-frame">
              <div className="mk-email-preview-toolbar"><span/><span/><span/><small>EMAIL PREVIEW · DESKTOP</small></div>
              <div className="mk-email-preview-subjectbar"><small>SUBJECT</small><strong>{subject || "A special update from Amma Home Foods"}</strong><span>From: Amma Home Foods Offers</span></div>
              <div className="mk-email-preview-paper">
                <header><strong>Amma Home Foods</strong><small>AUTHENTIC TASTE · PURE LOVE</small></header>
                {imageUrl && <img className="mk-email-preview-hero" src={imageUrl} alt="Email campaign hero"/>}
                <div className="mk-email-preview-content">
                  {chosenCampaign && <small>DEAR {(selectedEligible[0]?.name || "CUSTOMER").toUpperCase()},</small>}
                  {chosenCampaign?.hero_subtitle && <p className="mk-email-preview-subtitle">{chosenCampaign.hero_subtitle}</p>}
                  <h3>{chosenCampaign?.hero_title || subject || "A special update from Amma Home Foods"}</h3>
                  <p>{renderPreview(message)}</p>
                  {ctaText && ctaLink && <a className="mk-email-preview-cta" href={ctaLink} target="_blank" rel="noreferrer">{ctaText} <span>→</span></a>}
                  <p className="mk-email-preview-signoff">Thank you for being part of the Amma Home Foods family.<br/><strong>With love, Team Amma Home Foods</strong></p>
                </div>
                <footer>You are receiving this message because you opted in to marketing updates from Amma Home Foods.<br/>Unsubscribe and preference links are included in the delivered email.</footer>
              </div>
            </div>
          ) : (
            <div className="mk-whatsapp-preview-stage">
              <div className="mk-whatsapp-preview-top"><div className="mk-whatsapp-avatar">A</div><div><strong>Amma Home Foods</strong><small>Business account</small></div></div>
              <div className="mk-whatsapp-bubble">
                {imageUrl && <img src={imageUrl} alt="WhatsApp campaign image"/>}
                {mode === "campaign" && <strong className="mk-whatsapp-campaign-title">{chosenCampaign?.hero_title || subject}</strong>}
                <p>{renderPreview(message)}</p>
                {ctaLink && <a href={ctaLink} target="_blank" rel="noreferrer">{ctaText || "Shop Amma Home Foods"}<span>↗</span></a>}
                <small>12:30 <span>✓✓</span></small>
              </div>
              <div className="mk-whatsapp-preview-note">Actual delivery uses your connected WhatsApp provider’s supported media format.</div>
            </div>
          )}
        </div>

      </section>

      <section className="mk-panel">
        <div className="mk-panel-head"><div><span>STEP 03 · DELIVERY</span><h3>Send now or schedule separately</h3></div></div>
        <div className="mk-form-grid">
          <label className="full"><span>Schedule date and time (leave empty to queue now)</span><input type="datetime-local" min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0,16)} value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)}/></label>
        </div>
        <div className="mk-custom-actions"><button className="mk-create-btn" type="button" disabled={busy || !selectedIds.length} onClick={submit}>{busy ? "Processing..." : scheduledAt ? "Schedule custom message" : "Queue message now"}</button><span>{selectedIds.length} selected · {selectedEligible.length} currently opted in</span></div>
        {notice && <div className="mk-inline-message" role="status">{notice}</div>}
      </section>

      <section className="mk-panel">
        <div className="mk-panel-head"><div><span>EXECUTION HISTORY</span><h3>Custom messages & schedules</h3></div><button type="button" onClick={() => loadJobs().catch((e: any) => setNotice(e.message))}>Refresh jobs</button></div>
        <div className="mk-message-jobs">
          {jobs.map((job) => (
            <React.Fragment key={job._id}>
              <div className="mk-message-job">
                <div>
                  <strong>{String(job.channel || "").toUpperCase()} · {job.recipient_count} selected</strong>
                  <small>{job.subject} · {formatDateTime(job.scheduled_at)}</small>
                  <small>Sent {job.sent || 0} · Failed {job.failed || 0} · Skipped {job.skipped || 0}</small>
                </div>
                <div>
                  <span className={`mk-status ${["completed"].includes(job.status) ? "success" : ["failed", "blocked", "needs_review"].includes(job.status) ? "danger" : "warning"}`}><i />{job.status}</span>
                  <button className="mk-secondary-btn" type="button" aria-expanded={activeJob === job._id} aria-label={activeJob === job._id ? "Hide recipient details" : "View recipient details"} onClick={() => void inspectDeliveries(job._id)}>{activeJob === job._id ? "Hide recipients" : "View recipients"}</button>
                  {job.status === "queued" && <>
                    <button className="mk-secondary-btn" type="button" onClick={() => { setRescheduleJob(job._id); setRescheduleAt(""); }}>Change time</button>
                    <button className="mk-secondary-btn" type="button" onClick={() => cancelJob(job._id)}>Cancel</button>
                  </>}
                </div>
              </div>
              {rescheduleJob === job._id && <div className="mk-reschedule-inline">
                <input type="datetime-local" value={rescheduleAt} min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)} onChange={(e) => setRescheduleAt(e.target.value)} />
                <button className="mk-secondary-btn" type="button" disabled={!rescheduleAt} onClick={saveReschedule}>Save time</button>
                <button className="mk-secondary-btn" type="button" onClick={() => setRescheduleJob("")}>Close</button>
              </div>}
            </React.Fragment>
          ))}
          {!jobs.length && <p className="mk-channel-notice">No custom messages have been created yet.</p>}
        </div>
        {activeJob && <div className="mk-delivery-details">
          <strong>Recipient delivery details</strong>
          {deliveries.map((d) => (
            <div key={d._id}>
              <span>{d.customer?.name || "Customer"} · {d.channel}</span>
              <span className={`mk-status ${d.status === "sent" ? "success" : ["failed", "error"].includes(d.status) ? "danger" : "warning"}`}><i/>{d.status}</span>
              {d.error && <small className="mk-delivery-reason">{d.error}</small>}
              {Array.isArray(d.error_codes) && d.error_codes.length > 0 && <small className="mk-delivery-reason">FCM error codes: {d.error_codes.join(", ")}</small>}
              {Array.isArray(d.error_details) && d.error_details.map((detail: any, index: number) => <small className="mk-delivery-reason" key={index}>{detail.code}: {detail.message}</small>)}
              {d.eligible_device_count !== undefined && <small className="mk-delivery-reason">Eligible devices: {d.eligible_device_count} · Delivered: {d.delivered_device_count || 0} · Failed: {d.failed_device_count || 0}</small>}
            </div>
          ))}
          {!deliveries.length && <p className="mk-channel-notice">No recipient details returned. Check that the live API has deployed the matching backend version, then refresh this job.</p>}
        </div>}
      </section>
      <p className="mk-channel-notice">Delivery is processed by the backend worker. On a sleeping/free host, scheduled delivery can be delayed until the service wakes. A worker interruption during sending is marked for manual review to avoid accidental duplicate messages.</p>
    </div>
  );
}

function ChannelManager({ campaigns }: { campaigns: any[] }) {
  const [campaign, setCampaign] = useState("");
  const [message, setMessage] = useState("");
  const [busyChannel, setBusyChannel] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [scheduledJobs, setScheduledJobs] = useState<any[]>([]);
  const selectedCampaign = campaigns.find((c) => c._id === campaign);
  const loadSchedules = async () => {
    try { setScheduledJobs((await req("/admin/campaigns/broadcast/schedules")) || []); } catch { /* keep the channel screen usable if schedule history is unavailable */ }
  };
  useEffect(() => { loadSchedules(); }, []);

  const send = async (channel: string) => {
    if (!campaign) {
      setMessage("Select a campaign first.");
      return;
    }
    if (!selectedCampaign) {
      setMessage("Campaign details could not be loaded. Refresh and try again.");
      return;
    }
    if (selectedCampaign.approval_status !== "approved") {
      setMessage("Approve this campaign before sending.");
      return;
    }
    const channelName = channel === "whatsapp" ? "WhatsApp" : channel === "email" ? "email" : channel;
    const confirmed = window.confirm(
      `Send campaign "${selectedCampaign.name}" through ${channelName}? This may contact every eligible opted-in recipient. This action cannot be undone. Send a test first if you are unsure.`
    );
    if (!confirmed) return;
    setBusyChannel(channel);
    setMessage(`Sending ${channelName} campaign...`);
    try {
      const d = await req("/admin/campaigns/broadcast", {
        method: "POST",
        body: JSON.stringify({ campaign_id: campaign, channel }),
      });
      setMessage(d.message || `${channelName} broadcast finished. Check campaign logs for results.`);
    } catch (e: any) {
      setMessage(e.message || `Could not send ${channelName} campaign.`);
    } finally {
      setBusyChannel("");
    }
  };

  const schedule = async (channel: string) => {
    if (!campaign) { setMessage("Select a campaign first."); return; }
    if (!selectedCampaign || selectedCampaign.approval_status !== "approved") { setMessage("Approve the campaign before scheduling."); return; }
    if (!scheduledAt) { setMessage("Choose the date and time to send."); return; }
    if (!window.confirm(`Schedule campaign "${selectedCampaign.name}" for ${channel} at ${new Date(scheduledAt).toLocaleString()}?`)) return;
    setBusyChannel(`schedule-${channel}`); setMessage(`Scheduling ${channel}...`);
    try {
      const d = await req("/admin/campaigns/broadcast/schedule", { method: "POST", body: JSON.stringify({ campaign_id: campaign, channel, scheduled_at: new Date(scheduledAt).toISOString() }) });
      setMessage(d.message || `${channel} campaign scheduled.`);
      setScheduledAt("");
      await loadSchedules();
    } catch (e: any) { setMessage(e.message || `Could not schedule ${channel}.`); }
    finally { setBusyChannel(""); }
  };

  return (
    <div className="mk-page">
      <SectionTitle eyebrow="OMNICHANNEL" title="Campaign distribution" description="Manually send an approved festival campaign. Email and WhatsApp broadcasts are limited to customers who opted in; confirm carefully before sending." />
      <section className="mk-panel">
        <div className="mk-channel-select">
          <label><span>CAMPAIGN</span><select value={campaign} onChange={(e) => { setCampaign(e.target.value); setMessage(""); }}><option value="">Select campaign</option>{campaigns.map((c) => <option key={c._id} value={c._id}>{c.name}{c.approval_status === "approved" ? " · Approved" : " · Needs approval"}</option>)}</select></label>
        </div>
        {selectedCampaign && <p className="mk-channel-notice">Selected: <strong>{selectedCampaign.name}</strong> · Status: <strong>{selectedCampaign.approval_status || "unknown"}</strong>. Sending is immediate, not scheduled.</p>}
        <div className="mk-channel-schedule" style={{display:"flex",gap:12,alignItems:"end",flexWrap:"wrap",padding:"16px",margin:"16px 0",border:"1px solid var(--mk-line, #e5e7eb)",borderRadius:14,background:"var(--mk-soft, #faf9f5)"}}>
          <label style={{display:"grid",gap:7,flex:"1 1 240px"}}><span>Schedule send time (India local time)</span><input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0,16)} /></label>
          <span style={{fontSize:12,color:"#657166",flex:"2 1 260px"}}>Use the cards below to send immediately, or schedule WhatsApp, email, and browser push for a future time. Approved campaigns only.</span>
        </div>
        <div className="mk-channel-grid">
          {[
            ["whatsapp", Send, "WhatsApp", "Marketing opt-ins · configured WhatsApp provider"],
            ["email", FileText, "Email", "Marketing opt-ins · configured email provider"],
            ["instagram", ImageIcon, "Instagram", "Professional account integration"],
            ["push", Zap, "Web Push", "Browser notification subscribers"],
          ].map(([channel, Icon, name, text]: any) => (
            <div key={channel} className="mk-channel-card-wrap" style={{display:"grid",gap:8}}>
              <button className="mk-channel-card" disabled={!!busyChannel || !campaign} onClick={() => send(channel)}>
                <div className={`mk-channel-icon ${channel}`}><Icon size={19} /></div>
                <div><strong>{busyChannel === channel ? `Sending ${name}...` : name}</strong><small>{text}</small></div>
                <ChevronRight size={16} />
              </button>
              {(["whatsapp","email","push"].includes(channel)) && <button type="button" className="mk-secondary-btn" style={{justifySelf:"stretch",justifyContent:"center"}} disabled={!!busyChannel || !campaign || !scheduledAt} onClick={() => schedule(channel)}>{busyChannel === `schedule-${channel}` ? "Scheduling..." : `Schedule ${name}`}</button>}
            </div>
          ))}
        </div>
        {message && <div className="mk-inline-message" role="status"><CheckCircle2 size={15} /> {message}</div>}
        {scheduledJobs.length > 0 && <section className="mk-scheduled-jobs"><div className="mk-panel-head"><div><span>UPCOMING & RECENT</span><h3>Scheduled broadcasts</h3></div></div>{scheduledJobs.slice(0,6).map((job:any) => <div className="mk-scheduled-job" key={job._id}><div><strong>{job.channel?.toUpperCase()} · {campaigns.find((c:any) => c._id === job.campaign_id)?.name || "Campaign"}</strong><small>{formatDateTime(job.scheduled_at)}</small></div><span className={`mk-status ${job.status === "completed" ? "success" : job.status === "failed" ? "danger" : "warning"}`}><i />{job.status}</span></div>)}</section>}
        <p className="mk-channel-notice">Email and WhatsApp send only to customers who opted in. WhatsApp sends the campaign's Cloudinary hero image with the campaign copy as its caption when an image is configured; failed media sends are reported rather than retried automatically, to avoid duplicate messages. Scheduled broadcasts are processed by the backend scheduler; free hosting may delay them while the service is asleep.</p>
      </section>
    </div>
  );
}

/* Optional account component retained for the existing route. */
export function PushOptIn() {
  const [state, setState] = useState("");
  const [dismissed, setDismissed] = useState(() => localStorage.getItem("ahf-push-prompt-dismissed") === "1");
  const [enabled, setEnabled] = useState(() => typeof Notification !== "undefined" && Notification.permission === "granted");

  const subscribe = async () => {
    try {
      if (!("Notification" in window) || !("serviceWorker" in navigator)) {
        throw new Error("Browser notifications are not supported in this browser.");
      }
      const key = import.meta.env.VITE_VAPID_PUBLIC_KEY;
      if (!key) throw new Error("Notifications are not configured yet. Add VAPID keys to the deployment settings.");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Notification permission was not granted.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const padding = "=".repeat((4 - (key.length % 4)) % 4);
      const base64 = key.replace(/-/g, "+").replace(/_/g, "/") + padding;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
      });
      await req("/push/subscribe", { method: "POST", body: JSON.stringify(sub.toJSON()) });
      setEnabled(true);
      setState("Notifications enabled. You can change this in browser settings.");
      localStorage.setItem("ahf-push-prompt-dismissed", "1");
      setDismissed(true);
    } catch (e: any) {
      setState(e.message || "Could not enable notifications.");
    }
  };

  const publicKeyConfigured = Boolean(import.meta.env.VITE_VAPID_PUBLIC_KEY);
  if (enabled || dismissed || !publicKeyConfigured || (typeof Notification !== "undefined" && Notification.permission === "denied")) return null;
  return (
    <aside className="mk-push-prompt" role="region" aria-label="Festival offers and order updates">
      <button type="button" className="mk-push-dismiss" aria-label="Dismiss notifications prompt" onClick={() => { localStorage.setItem("ahf-push-prompt-dismissed", "1"); setDismissed(true); }}>×</button>
      <span className="mk-push-prompt-icon"><Send size={17} /></span>
      <div className="mk-push-prompt-copy"><strong>Get festival offers & order updates</strong><small>Enable browser notifications. You can turn them off anytime in browser settings.</small>{state && <small role="status">{state}</small>}</div>
      <button className="mk-create-btn" onClick={subscribe}><Send size={14} /> Enable notifications</button>
    </aside>
  );
}

