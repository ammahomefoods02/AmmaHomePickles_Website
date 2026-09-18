import { FormEvent, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  Clock,
  Package,
  Search,
  ShieldCheck,
  Truck,
  MapPin,
  Phone,
  RefreshCw,
  ArrowRight,
  ExternalLink,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import "./TrackOrder.css";
import { api } from "../lib/api";
import { getLastOrder } from "../lib/storage";
import { formatStatus, statusLabels } from "../lib/order";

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
];

const icons: Record<string, any> = {
  pending: Clock,
  confirmed: Check,
  processing: Package,
  packed: Package,
  ready_to_ship: Package,
  shipped: Truck,
  in_transit: Truck,
  out_for_delivery: Truck,
  delivered: Check,
};

export default function TrackOrder() {
  const nav = useNavigate();

  const [number, setNumber] = useState(getLastOrder() || "");
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const search = async (e?: FormEvent) => {
    e?.preventDefault();

    const value = number.trim();

    if (!value) {
      setError("Enter your Order ID or AWB number.");
      return;
    }

    try {
      setLoading(true);
      setError("");

      const data = await api(
        `/orders/track/${encodeURIComponent(value)}`
      );

      setOrder(data);

      try {
        localStorage.setItem("lastOrder", value);
      } catch {}
    } catch (e: any) {
      setOrder(null);
      setError(
        e?.message ||
          "Order or AWB number was not found."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(
      window.location.search
    );

    const queryOrder =
      params.get("order") ||
      params.get("order_id");

    const queryAwb =
      params.get("awb") ||
      params.get("awb_code");

    const query = queryOrder || queryAwb;

    if (query) {
      setNumber(query);

      api(
        `/orders/track/${encodeURIComponent(query)}`
      )
        .then((data) => {
          setOrder(data);
        })
        .catch(() => {});
      return;
    }

    if (number) {
      search();
    }
  }, []);

  const refresh = () => {
    if (!number.trim()) return;
    search();
  };

  /*
   * IMPORTANT:
   * The customer-facing timeline always follows the real
   * Amma Home Foods order status.
   *
   * Shiprocket status is separate shipment information.
   *
   * Example:
   *   order.status = "packed"
   *   shiprocket_status = "failed"
   *
   * Customer must still see "Packed".
   * A Shiprocket API failure must never replace the
   * customer's actual order status.
   */
  const effectiveStatus =
    order?.status ||
    "pending";

  const currentIndex = Math.max(
    statuses.indexOf(effectiveStatus),
    statuses.indexOf(order?.status || "")
  );

  const shipping = order?.shipping || {};

  const trackingUrl =
    order?.tracking_url ||
    order?.shiprocket_tracking_url ||
    (order?.awb
      ? `https://shiprocket.co/tracking/${encodeURIComponent(
          order.awb
        )}`
      : order?.awb_code
        ? `https://shiprocket.co/tracking/${encodeURIComponent(
            order.awb_code
          )}`
        : "");

  const awb =
    order?.awb ||
    order?.awb_code ||
    "";

  const courier =
    order?.courier ||
    order?.courier_name ||
    "";

  const displayStatus =
    statusLabels[effectiveStatus] ||
    formatStatus(effectiveStatus);

  return (
    <main className="premium-track-page">

      <div className="track-orb track-orb-one" />
      <div className="track-orb track-orb-two" />

      {/* HEADER */}

      <motion.header
        className="track-header"
        initial={{
          opacity: 0,
          y: -15,
        }}
        animate={{
          opacity: 1,
          y: 0,
        }}
        transition={{
          duration: 0.45,
        }}
      >

        <div className="track-brand">

          <img
            src="/logo.jpg"
            alt="Amma Home Foods"
          />

          <div className="track-brand-text">
            <strong>
              AMMA HOME FOODS
            </strong>

            <span>
              AUTHENTIC TASTE · PURE LOVE
            </span>
          </div>

        </div>

        <nav className="track-nav">
          <a href="/">Home</a>
          <a href="/pickles">Pickles</a>
          <a href="/pindi-vantalu">
            Pindi Vantalu
          </a>
          <a href="/track">
            Track Order
          </a>
          <a href="/account">
            Account
          </a>
        </nav>

        <button
          className="track-nav-button"
          onClick={() => nav("/cart")}
          aria-label="Shopping cart"
        >
          🛒
        </button>

      </motion.header>

      <motion.div
        className="track-shell"
        initial={{
          opacity: 0,
          y: 25,
        }}
        animate={{
          opacity: 1,
          y: 0,
        }}
      >

        {/* HERO */}

        <header className="track-hero">

          <motion.div
            className="track-hero-icon"
            animate={{
              y: [0, -8, 0],
              rotate: [0, 2, -2, 0],
            }}
            transition={{
              duration: 4,
              repeat: Infinity,
              ease: "easeInOut",
            }}
          >
            <Truck size={32} />
          </motion.div>

          <span className="eyebrow">
            AMMA HOME FOODS
          </span>

          <h1>
            Track your order
          </h1>

          <p>
            Follow your homemade favourites
            from our kitchen to your doorstep.
          </p>

        </header>

        {/* SEARCH */}

        <motion.form
          className="track-search-card"
          onSubmit={search}
          initial={{
            opacity: 0,
            scale: 0.98,
          }}
          animate={{
            opacity: 1,
            scale: 1,
          }}
          transition={{
            delay: 0.15,
          }}
        >

          <div className="track-search-icon">
            <Search size={21} />
          </div>

          <div className="track-search-input">

            <label>
              Order ID or AWB number
            </label>

            <input
              value={number}
              onChange={(e) =>
                setNumber(e.target.value)
              }
              placeholder="Order ID or Shiprocket AWB"
              autoComplete="off"
            />

          </div>

          <button
            type="submit"
            disabled={loading}
          >
            {loading
              ? "Checking..."
              : "Track Order"}

            {!loading && (
              <ArrowRight size={18} />
            )}
          </button>

        </motion.form>

        {/* ERROR */}

        {error && (
          <motion.div
            className="premium-error track-error"
            initial={{
              opacity: 0,
              y: -8,
            }}
            animate={{
              opacity: 1,
              y: 0,
            }}
          >
            {error}
          </motion.div>
        )}

        {/* ORDER */}

        {order && (
          <motion.div
            className="track-content"
            initial={{
              opacity: 0,
            }}
            animate={{
              opacity: 1,
            }}
          >

            {/* ORDER HEADER */}

            <section className="track-order-card">

              <div className="track-order-top">

                <div>
                  <span>
                    ORDER ID
                  </span>

                  <h2>
                    {order.order_number}
                  </h2>
                </div>

                <button
                  className="track-refresh"
                  onClick={refresh}
                  disabled={loading}
                  title="Refresh status"
                >
                  <RefreshCw
                    size={18}
                    className={
                      loading
                        ? "spin"
                        : ""
                    }
                  />
                </button>

              </div>

              {/* CURRENT STATUS */}

              <div className="track-current-status">

                <motion.div
                  className="track-status-icon"
                  animate={{
                    scale: [1, 1.06, 1],
                  }}
                  transition={{
                    duration: 2,
                    repeat: Infinity,
                  }}
                >

                  {(() => {
                    const Icon =
                      icons[
                        effectiveStatus
                      ] || Truck;

                    return (
                      <Icon size={26} />
                    );
                  })()}

                </motion.div>

                <div>

                  <span>
                    Current status
                  </span>

                  <strong>
                    {displayStatus}
                  </strong>

                </div>

                <ShieldCheck
                  size={21}
                />

              </div>

              {/* SHIPROCKET INFO */}

              {(awb ||
                courier ||
                trackingUrl) && (
                <div
                  className="track-shipment-meta"
                >

                  {courier && (
                    <div>
                      <span>
                        COURIER
                      </span>

                      <strong>
                        {courier}
                      </strong>
                    </div>
                  )}

                  {awb && (
                    <div>
                      <span>
                        AWB
                      </span>

                      <strong>
                        {awb}
                      </strong>
                    </div>
                  )}

                  {trackingUrl && (
                    <a
                      href={trackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="track-shipment-button"
                    >
                      Track Shipment
                      <ExternalLink
                        size={16}
                      />
                    </a>
                  )}

                </div>
              )}

            </section>

            {/* TIMELINE */}

            <section className="track-timeline-card">

              <div className="track-section-heading">

                <div>

                  <span className="eyebrow">
                    LIVE PROGRESS
                  </span>

                  <h2>
                    Order journey
                  </h2>

                </div>

                <span className="track-live">
                  <i />
                  LIVE
                </span>

              </div>

              <div className="premium-timeline">

                {statuses.map(
                  (status, index) => {

                    const complete =
                      index <= currentIndex;

                    const active =
                      index ===
                      currentIndex;

                    const Icon =
                      icons[status] ||
                      Package;

                    return (
                      <motion.div
                        className={`timeline-item ${
                          complete
                            ? "complete"
                            : ""
                        } ${
                          active
                            ? "active"
                            : ""
                        }`}
                        key={status}
                        initial={{
                          opacity: 0,
                          x: -15,
                        }}
                        animate={{
                          opacity: 1,
                          x: 0,
                        }}
                        transition={{
                          delay:
                            index * 0.06,
                        }}
                      >

                        <div className="timeline-marker">

                          {complete ? (
                            <Icon size={17} />
                          ) : (
                            <span>
                              {index + 1}
                            </span>
                          )}

                          {index <
                            statuses.length -
                              1 && (
                            <div className="timeline-line">

                              <motion.div
                                initial={{
                                  height: 0,
                                }}
                                animate={{
                                  height:
                                    index <
                                    currentIndex
                                      ? "100%"
                                      : "0%",
                                }}
                                transition={{
                                  duration: 0.6,
                                  delay:
                                    index *
                                    0.08,
                                }}
                              />

                            </div>
                          )}

                        </div>

                        <div className="timeline-content">

                          <strong>
                            {statusLabels[
                              status
                            ] ||
                              formatStatus(
                                status
                              )}
                          </strong>

                          <span>
                            {active
                              ? "Your order is currently here."
                              : complete
                                ? "Completed"
                                : "Waiting for this step"}
                          </span>

                        </div>

                        {active && (
                          <motion.div
                            className="timeline-active-pill"
                            initial={{
                              opacity: 0,
                              scale: 0.8,
                            }}
                            animate={{
                              opacity: 1,
                              scale: 1,
                            }}
                          >
                            Now
                          </motion.div>
                        )}

                      </motion.div>
                    );
                  }
                )}

              </div>

            </section>

            {/* INFORMATION */}

            <div className="track-info-grid">

              {/* ADDRESS */}

              <section className="premium-card">

                <div className="card-heading">

                  <div className="heading-icon">
                    <MapPin size={20} />
                  </div>

                  <div>
                    <h2>
                      Delivery details
                    </h2>

                    <p>
                      Shipping destination
                    </p>
                  </div>

                </div>

                <div className="track-address">

                  <strong>
                    {shipping.name ||
                      order.customer_name ||
                      ""}
                  </strong>

                  {shipping.phone && (
                    <span>
                      <Phone size={15} />
                      {shipping.phone}
                    </span>
                  )}

                  <p>
                    {shipping.address ||
                      ""}
                    <br />

                    {shipping.city ||
                      ""}

                    {shipping.state
                      ? `, ${shipping.state}`
                      : ""}

                    {shipping.pincode
                      ? ` - ${shipping.pincode}`
                      : ""}
                  </p>

                </div>

              </section>

              {/* ORDER INFORMATION */}

              <section className="premium-card">

                <div className="card-heading">

                  <div className="heading-icon">
                    <Package size={20} />
                  </div>

                  <div>
                    <h2>
                      Order information
                    </h2>

                    <p>
                      Payment & delivery
                    </p>
                  </div>

                </div>

                <div className="track-details">

                  <div>
                    <span>
                      Payment
                    </span>

                    <strong>
                      {order.payment_method ===
                      "cod"
                        ? "Cash on Delivery"
                        : "Online Payment"}
                    </strong>
                  </div>

                  <div>
                    <span>
                      Total
                    </span>

                    <strong>
                      ₹{order.total}
                    </strong>
                  </div>

                  {courier && (
                    <div>
                      <span>
                        Courier
                      </span>

                      <strong>
                        {courier}
                      </strong>
                    </div>
                  )}

                  {awb && (
                    <div>
                      <span>
                        AWB
                      </span>

                      <strong>
                        {awb}
                      </strong>
                    </div>
                  )}

                  {order.shipment_id && (
                    <div>
                      <span>
                        Shipment
                      </span>

                      <strong>
                        {order.shiprocket_status
                          ? formatStatus(
                              order.shiprocket_status
                            )
                          : "Created"}
                      </strong>
                    </div>
                  )}

                </div>

              </section>

            </div>

            {/* BUTTONS */}

            <div className="track-actions">

              <button
                className="premium-place-order"
                onClick={() =>
                  nav(
                    `/orders/${order._id}`
                  )
                }
              >
                View Full Order
                <ArrowRight size={18} />
              </button>

              <button
                className="success-home-button"
                onClick={() =>
                  nav("/")
                }
              >
                Continue Shopping
              </button>

            </div>

          </motion.div>
        )}

      </motion.div>

    </main>
  );
}