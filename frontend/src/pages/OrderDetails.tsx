import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock3,
  Download,
  FileText,
  MapPin,
  Package,
  Phone,
  ShieldCheck,
  Truck,
  CreditCard,
} from "lucide-react";
import { motion } from "framer-motion";

const API = (
  import.meta.env.VITE_API_URL || "http://localhost:8000/api"
).replace(/\/$/, "");

const money = (value: any) =>
  `₹${Number(value || 0).toLocaleString("en-IN")}`;

async function api(path: string, options: RequestInit = {}) {
  const token = localStorage.getItem("token");

  const res = await fetch(`${API}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.headers || {}),
      ...(token
        ? {
            Authorization: `Bearer ${token}`,
          }
        : {}),
    },
  });

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    throw new Error(data?.detail || data?.message || "Request failed");
  }

  return data;
}

function statusLabel(status: string) {
  return String(status || "pending")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (x) => x.toUpperCase());
}

function statusIndex(status: string) {
  const statuses = [
    "pending",
    "confirmed",
    "processing",
    "packed",
    "ready_to_ship",
    "shipped",
    "out_for_delivery",
    "delivered",
  ];

  return Math.max(statuses.indexOf(status), 0);
}

export default function OrderDetails() {
  const { id } = useParams();

  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;

    setLoading(true);

    api(`/orders/${id}`)
      .then(setOrder)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  const downloadInvoice = async () => {
    if (!order) return;

    setBusy(true);

    try {
      const token = localStorage.getItem("token");

      const res = await fetch(
        `${API}/orders/${order._id}/invoice`,
        {
          credentials: "include",
          headers: token
            ? {
                Authorization: `Bearer ${token}`,
              }
            : {},
        }
      );

      if (!res.ok) {
        throw new Error("Unable to download invoice");
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = `${order.order_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();

      URL.revokeObjectURL(url);
    } catch (e: any) {
      alert(e.message || "Invoice download failed");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <main className="premium-order-page">
        <div className="order-loading">
          <motion.div
            className="order-loader"
            animate={{ rotate: 360 }}
            transition={{
              duration: 1,
              repeat: Infinity,
              ease: "linear",
            }}
          />
          <span>Loading your order...</span>
        </div>
      </main>
    );
  }

  if (error || !order) {
    return (
      <main className="premium-order-page">
        <div className="order-error">
          <Package size={32} />
          <h1>Order not found</h1>
          <p>{error || "This order could not be loaded."}</p>

          <Link className="order-green-btn" to="/">
            Continue Shopping
            <ArrowRight size={17} />
          </Link>
        </div>
      </main>
    );
  }

  const currentStep = statusIndex(order.status);

  const steps = [
    {
      key: "pending",
      title: "Order Placed",
      icon: Check,
    },
    {
      key: "confirmed",
      title: "Confirmed",
      icon: CheckCircle2,
    },
    {
      key: "processing",
      title: "Processing",
      icon: Package,
    },
    {
      key: "shipped",
      title: "Shipped",
      icon: Truck,
    },
    {
      key: "delivered",
      title: "Delivered",
      icon: CheckCircle2,
    },
  ];

  return (
    <main className="premium-order-page">
      <div className="order-page-glow order-glow-a" />
      <div className="order-page-glow order-glow-b" />

      <div className="order-shell">
        <motion.div
          className="order-breadcrumb"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <Link to="/account">
            <ArrowLeft size={16} />
            My Orders
          </Link>

          <span>/</span>

          <span>Order Details</span>
        </motion.div>

        <motion.header
          className="order-hero"
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div>
            <span className="order-eyebrow">AMMA HOME FOODS</span>

            <h1>Order Details</h1>

            <p>
              Everything about your order, all in one place.
            </p>
          </div>

          <button
            className="invoice-top-btn"
            onClick={downloadInvoice}
            disabled={busy}
          >
            <Download size={17} />
            {busy ? "Preparing..." : "Download Invoice"}
          </button>
        </motion.header>

        <motion.section
          className="order-number-card"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
        >
          <div>
            <span>ORDER NUMBER</span>
            <strong>{order.order_number}</strong>
          </div>

          <div className="order-number-status">
            <span className={`premium-status ${order.status}`}>
              <i />
              {statusLabel(order.status)}
            </span>

            <small>
              {order.created_at
                ? new Date(order.created_at).toLocaleString("en-IN")
                : ""}
            </small>
          </div>
        </motion.section>

        <section className="order-progress-card">
          <div className="order-section-heading">
            <div className="heading-icon">
              <Truck size={19} />
            </div>

            <div>
              <h2>Delivery progress</h2>
              <p>We'll keep you updated as your order moves.</p>
            </div>
          </div>

          <div className="premium-progress">
            {steps.map((step, index) => {
              const Icon = step.icon;
              const active = index <= currentStep;

              return (
                <React.Fragment key={step.key}>
                  <div
                    className={`progress-step ${
                      active ? "active" : ""
                    }`}
                  >
                    <div className="progress-icon">
                      <Icon size={17} />
                    </div>

                    <span>{step.title}</span>
                  </div>

                  {index < steps.length - 1 && (
                    <div
                      className={`progress-line ${
                        index < currentStep ? "active" : ""
                      }`}
                    />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </section>

        <div className="order-main-grid">
          <motion.section
            className="premium-order-card"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
          >
            <div className="order-section-heading">
              <div className="heading-icon">
                <Package size={19} />
              </div>

              <div>
                <h2>Items ordered</h2>
                <p>
                  {order.items?.length || 0} item
                  {(order.items?.length || 0) === 1 ? "" : "s"} in this
                  order
                </p>
              </div>
            </div>

            <div className="premium-items">
              {(order.items || []).map(
                (item: any, index: number) => (
                  <motion.div
                    className="premium-order-item"
                    key={index}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{
                      delay: 0.2 + index * 0.05,
                    }}
                  >
                    <div className="item-product-icon">
                      <Package size={21} />
                    </div>

                    <div className="premium-item-details">
                      <strong>{item.name}</strong>

                      <span>
                        {item.weight} × {item.quantity}
                      </span>
                    </div>

                    <strong className="item-price">
                      {money(
                        Number(item.price || 0) *
                          Number(item.quantity || 0)
                      )}
                    </strong>
                  </motion.div>
                )
              )}
            </div>

            <div className="premium-totals">
              <div>
                <span>Subtotal</span>
                <strong>{money(order.subtotal)}</strong>
              </div>

              <div>
                <span>Delivery</span>
                <strong>
                  {Number(order.delivery_charge || 0) === 0
                    ? "FREE"
                    : money(order.delivery_charge)}
                </strong>
              </div>

              <div className="grand-total">
                <span>Total paid / payable</span>
                <strong>{money(order.total)}</strong>
              </div>
            </div>
          </motion.section>

          <aside className="order-side-column">
            <motion.section
              className="premium-order-card compact"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
            >
              <div className="order-section-heading">
                <div className="heading-icon">
                  <CreditCard size={18} />
                </div>

                <div>
                  <h2>Payment</h2>
                  <p>Payment information</p>
                </div>
              </div>

              <div className="detail-list">
                <div>
                  <span>Method</span>
                  <strong>
                    {statusLabel(order.payment_method || "online")}
                  </strong>
                </div>

                <div>
                  <span>Status</span>
                  <strong className="payment-ok">
                    {statusLabel(order.payment_status || "pending")}
                  </strong>
                </div>

                {order.razorpay_order_id && (
                  <div>
                    <span>Payment order</span>
                    <strong className="small-value">
                      {order.razorpay_order_id}
                    </strong>
                  </div>
                )}
              </div>
            </motion.section>

            <motion.section
              className="premium-order-card compact"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25 }}
            >
              <div className="order-section-heading">
                <div className="heading-icon">
                  <MapPin size={18} />
                </div>

                <div>
                  <h2>Delivery address</h2>
                  <p>Shipping information</p>
                </div>
              </div>

              <div className="address-box">
                <strong>
                  {order.shipping?.name || "Customer"}
                </strong>

                {order.shipping?.phone && (
                  <span>
                    <Phone size={14} />
                    {order.shipping.phone}
                  </span>
                )}

                <p>
                  {order.shipping?.address}
                  <br />
                  {order.shipping?.city},{" "}
                  {order.shipping?.state}
                  {" - "}
                  {order.shipping?.pincode}
                </p>
              </div>

              {order.awb && (
                <div className="shipping-meta">
                  <Truck size={15} />

                  <span>
                    AWB <strong>{order.awb}</strong>
                    {order.courier && (
                      <>
                        {" · "}
                        {order.courier}
                      </>
                    )}
                  </span>
                </div>
              )}
            </motion.section>
          </aside>
        </div>

        <motion.section
          className="order-protection"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.35 }}
        >
          <ShieldCheck size={19} />

          <div>
            <strong>Your order is securely protected</strong>
            <span>
              Your delivery and payment information is handled
              securely.
            </span>
          </div>
        </motion.section>

        <div className="order-bottom-actions">
          <Link
            className="order-green-btn"
            to={`/track?order=${encodeURIComponent(
              order.order_number
            )}`}
          >
            <Truck size={17} />
            Track Order
            <ArrowRight size={16} />
          </Link>

          <Link className="order-light-btn" to="/pickles">
            Continue Shopping
          </Link>

          <button
            className="order-light-btn"
            onClick={downloadInvoice}
            disabled={busy}
          >
            <FileText size={17} />
            {busy ? "Preparing..." : "Invoice PDF"}
          </button>
        </div>
      </div>
    </main>
  );
}