import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  MapPin,
  Package,
  ShieldCheck,
  ShoppingBag,
  Truck,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";

const API = (
  import.meta.env.VITE_API_URL || "http://localhost:8000/api"
).replace(/\/$/, "");

const money = (value: any) =>
  `₹${Number(value || 0).toLocaleString("en-IN")}`;

async function getOrder(id: string) {
  const token = localStorage.getItem("token");

  const res = await fetch(`${API}/orders/${id}`, { credentials: "include",
    headers: token
      ? {
          Authorization: `Bearer ${token}`,
        }
      : {},
  });

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    throw new Error(data?.detail || data?.message || "Unable to load order");
  }

  return data;
}

function Confetti() {
  const pieces = Array.from({ length: 22 });

  return (
    <div className="success-confetti" aria-hidden="true">
      {pieces.map((_, i) => (
        <motion.i
          key={i}
          initial={{
            opacity: 0,
            y: 0,
            x: 0,
            scale: 0,
            rotate: 0,
          }}
          animate={{
            opacity: [0, 1, 1, 0],
            y: [0, -80 - (i % 5) * 18],
            x: (i % 2 ? 1 : -1) * (30 + (i % 7) * 14),
            scale: [0, 1, 1, 0.7],
            rotate: 180 + i * 30,
          }}
          transition={{
            duration: 2.2,
            delay: i * 0.035,
            ease: "easeOut",
          }}
          style={{
            left: `${8 + ((i * 37) % 84)}%`,
            top: `${40 + ((i * 19) % 30)}%`,
          }}
        />
      ))}
    </div>
  );
}

function SuccessIcon() {
  return (
    <motion.div
      className="success-icon-wrap"
      initial={{ scale: 0.4, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{
        type: "spring",
        stiffness: 220,
        damping: 16,
        delay: 0.15,
      }}
    >
      <motion.div
        className="success-icon-ring"
        animate={{
          scale: [1, 1.08, 1],
        }}
        transition={{
          duration: 1.8,
          repeat: Infinity,
          ease: "easeInOut",
        }}
      />

      <motion.div
        className="success-icon"
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{
          delay: 0.35,
          type: "spring",
          stiffness: 260,
          damping: 14,
        }}
      >
        <Check size={42} strokeWidth={2.8} />
      </motion.div>
    </motion.div>
  );
}

export default function OrderSuccess() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showPopup, setShowPopup] = useState(true);
  const [closing, setClosing] = useState(false);
  const [orderSavings, setOrderSavings] = useState(0);

  useEffect(() => {
    if (!id) return;
    const saved = Number(sessionStorage.getItem(`order_savings:${id}`) || 0);
    if (Number.isFinite(saved) && saved > 0) setOrderSavings(saved);

    getOrder(id)
      .then((data) => {
        setOrder(data);
        const serverSavings = Number(data.product_discount || 0) + Number(data.discount || 0);
        const sessionSavings = Number(sessionStorage.getItem(`order_savings:${id}`) || 0);
        setOrderSavings(serverSavings > 0 ? serverSavings : sessionSavings);
        sessionStorage.removeItem(`order_savings:${id}`);
        localStorage.setItem("lastOrder", data.order_number || "");
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);
  useEffect(() => {
  if (!id) return;

  const soundKey = `order_success_sound:${id}`;

  // Only play when checkout confirmed this order successfully
  if (sessionStorage.getItem(soundKey) !== "1") return;

  // Prevent the sound from playing again on refresh
  sessionStorage.removeItem(soundKey);

  const audio = new Audio("/sounds/order-success.mp3");

  audio.preload = "auto";
  audio.volume = 0.75;

  audio.play().catch(() => {
    // Browser autoplay restrictions should not break the page
  });
}, [id]);

  const closePopup = () => {
    setClosing(true);

    setTimeout(() => {
      setShowPopup(false);
    }, 220);
  };

  if (loading) {
    return (
      <main className="premium-success-page">
        <div className="success-loading">
          <motion.div
            className="loading-orbit"
            animate={{ rotate: 360 }}
            transition={{
              duration: 1.1,
              repeat: Infinity,
              ease: "linear",
            }}
          />
          <p>Preparing your order confirmation...</p>
        </div>
      </main>
    );
  }

  if (!order) {
    return (
      <main className="premium-success-page">
        <div className="success-error-card">
          <Package size={30} />
          <h1>Order confirmation unavailable</h1>
          <p>We couldn't load this order right now.</p>

          <Link className="success-primary-btn" to="/">
            Continue Shopping
            <ArrowRight size={17} />
          </Link>
        </div>
      </main>
    );
  }

  const itemCount = (order.items || []).reduce(
    (sum: number, item: any) => sum + Number(item.quantity || 0),
    0
  );

  return (
    <main className="premium-success-page">
      <div className="success-background-glow success-glow-one" />
      <div className="success-background-glow success-glow-two" />

      <div className="success-top-brand">
        <div className="success-brand-mark">A</div>

        <div>
          <strong>AMMA HOME FOODS</strong>
          <span>AUTHENTIC TASTE · PURE LOVE</span>
        </div>
      </div>

      <AnimatePresence>
        {showPopup && (
          <motion.div
            className="success-modal-layer"
            initial={{ opacity: 0 }}
            animate={{ opacity: closing ? 0 : 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="success-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: closing ? 0 : 1 }}
              onClick={closePopup}
            />

            <motion.section
              className="success-modal"
              initial={{
                opacity: 0,
                y: 35,
                scale: 0.92,
              }}
              animate={{
                opacity: closing ? 0 : 1,
                y: closing ? 20 : 0,
                scale: closing ? 0.95 : 1,
              }}
              transition={{
                type: "spring",
                stiffness: 180,
                damping: 20,
              }}
            >
              <button
                className="success-close"
                onClick={closePopup}
                aria-label="Close"
              >
                <X size={18} />
              </button>

              <Confetti />

              <div className="success-modal-content">
                <div className="success-live-pill">
                  <span />
                  ORDER CONFIRMED
                </div>

                <SuccessIcon />

                <motion.h1
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.45 }}
                >
                  Your order is confirmed!
                </motion.h1>

                <motion.p
                  className="success-message"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.55 }}
                >
                  Thank you for choosing Amma Home Foods.
                  <br />
                  Your homemade goodness is being prepared with care.
                </motion.p>
                {orderSavings > 0 && <motion.div className="success-savings-banner" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }}><span>✓</span><div><strong>You saved ₹{orderSavings.toLocaleString("en-IN", { maximumFractionDigits: 2 })}!</strong><small>Includes product offers and any applied coupon.</small></div></motion.div>}

                <motion.div
                  className="success-order-number"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.65 }}
                >
                  <span>ORDER NUMBER</span>
                  <strong>{order.order_number}</strong>
                  <small>
                    <ShieldCheck size={13} />
                    Your order is safely confirmed
                  </small>
                </motion.div>

                <motion.div
                  className="success-mini-summary"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.75 }}
                >
                  <div className="success-summary-head">
                    <div className="success-summary-icon">
                      <ShoppingBag size={18} />
                    </div>

                    <div>
                      <strong>Your order</strong>
                      <span>
                        {itemCount} item{itemCount === 1 ? "" : "s"}
                      </span>
                    </div>

                    <b>{money(order.total)}</b>
                  </div>

                  <div className="success-items">
                    {(order.items || []).slice(0, 3).map(
                      (item: any, index: number) => (
                        <div className="success-item" key={index}>
                          <div className="success-item-image">
                            <Package size={20} />
                          </div>

                          <div className="success-item-info">
                            <strong>{item.name}</strong>
                            <span>
                              {item.weight} × {item.quantity}
                            </span>
                          </div>

                          <b>
                            {money(
                              Number(item.price || 0) *
                                Number(item.quantity || 0)
                            )}
                          </b>
                        </div>
                      )
                    )}
                  </div>

                  {(order.items || []).length > 3 && (
                    <small className="more-items">
                      + {(order.items || []).length - 3} more items
                    </small>
                  )}
                </motion.div>

                <motion.div
                  className="success-info-row"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.85 }}
                >
                  <div>
                    <MapPin size={16} />
                    <span>
                      Delivering to{" "}
                      <b>{order.shipping?.name || "your address"}</b>
                    </span>
                  </div>

                  <div>
                    <Clock3 size={16} />
                    <span>
                      Status <b>Order Placed</b>
                    </span>
                  </div>
                </motion.div>

                <motion.div
                  className="success-actions"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.95 }}
                >
                  <button
                    className="success-primary-btn"
                    onClick={() => navigate(`/orders/${id}`)}
                  >
                    View Order
                    <ArrowRight size={17} />
                  </button>

                  <Link
                    className="success-secondary-btn"
                    to={`/track?order=${encodeURIComponent(
                      order.order_number
                    )}`}
                  >
                    <Truck size={17} />
                    Track Order
                  </Link>
                </motion.div>

                <motion.button
                  className="success-shopping-btn"
                  onClick={() => navigate("/pickles")}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 1.05 }}
                >
                  Continue Shopping
                  <ChevronRight size={16} />
                </motion.button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      {!showPopup && (
        <motion.div
          className="success-after-close"
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <CheckCircle2 size={24} />
          <span>
            Order <strong>{order.order_number}</strong> confirmed
          </span>

          <button onClick={() => setShowPopup(true)}>
            View Confirmation
          </button>
        </motion.div>
      )}
    </main>
  );
}
