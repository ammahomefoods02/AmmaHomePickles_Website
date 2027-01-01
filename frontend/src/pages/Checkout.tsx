import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Check,
  CreditCard,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Truck,
  TicketPercent,
  Tag,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { formatINR } from "../lib/currency";
import { api } from "../lib/api";
import { getLastOrder, setLastOrder } from "../lib/storage";
import type { Address } from "../lib/order";

type CartItem = {
  product: {
    _id: string;
    name: string;
    images?: string[];
    variants?: { weight: string; price: number; regular_price?: number }[];
    offer_active?: boolean;
    offer_start_at?: string;
    offer_end_at?: string;
    offer_label?: string;
  };
  weight: string;
  price: number;
  quantity: number;
};

export default function Checkout() {
  const nav = useNavigate();

  const [user, setUser] = useState<any>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selected, setSelected] = useState("");
  const [method, setMethod] = useState<"cod" | "razorpay">("razorpay");
  const [loading, setLoading] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{code:string; discount:number} | null>(null);
  const [couponMessage, setCouponMessage] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);

  const isBulkOrder = typeof sessionStorage !== "undefined" && sessionStorage.getItem("ahf:bulk-checkout") === "1";
  const cart: CartItem[] = JSON.parse(
    localStorage.getItem(isBulkOrder ? "ahf:bulk-cart" : "cart") || "[]",
  );

  const pricingFor = (item: CartItem) => {
    const variant = item.product.variants?.find((v) => String(v.weight) === String(item.weight));
    const sale = Math.max(0, Number(variant?.price ?? item.price ?? 0));
    const regular = Math.max(0, Number(variant?.regular_price || 0));
    const now = Date.now();
    const start = item.product.offer_start_at ? new Date(item.product.offer_start_at).getTime() : 0;
    const end = item.product.offer_end_at ? new Date(item.product.offer_end_at).getTime() : Number.POSITIVE_INFINITY;
    const live = Boolean(item.product.offer_active) && now >= start && now <= end && regular > sale;
    const beforeStart = Boolean(item.product.offer_active) && regular > sale && now < start;
    const price = beforeStart ? regular : sale;
    return { price, regularPrice: live ? regular : price, saved: live ? regular - sale : 0, live, label: item.product.offer_label || "Offer applied" };
  };
  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + pricingFor(item).price * item.quantity, 0),
    [cart],
  );
  const productSavings = useMemo(() => cart.reduce((sum, item) => sum + pricingFor(item).saved * item.quantity, 0), [cart]);
  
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
    .catch(() => {
      setDeliverySettings({
        enabled: false,
        charge: 0,
      });
    });
}, []);

const delivery = deliverySettings.enabled
  ? deliverySettings.charge
  : 0;

const couponDiscount = Math.min(subtotal, Number(appliedCoupon?.discount || 0));
const total = Math.max(0, subtotal - couponDiscount + delivery);

const applyCoupon = async () => {
  const code = couponCode.trim().toUpperCase();
  if (!code) { setCouponMessage("Enter a coupon code."); return; }
  setCouponBusy(true); setCouponMessage("");
  try {
    const result = await api(`/coupons/validate?code=${encodeURIComponent(code)}&subtotal=${encodeURIComponent(String(subtotal))}`);
    if (!result?.valid) throw new Error("This coupon is not valid for your order.");
    setAppliedCoupon({ code: String(result.code || code), discount: Number(result.discount || 0) });
    setCouponCode(String(result.code || code));
    setCouponMessage(`Coupon ${String(result.code || code)} applied successfully.`);
  } catch (e:any) { setAppliedCoupon(null); setCouponMessage(e.message || "Unable to apply coupon."); }
  finally { setCouponBusy(false); }
};

  useEffect(() => {

    Promise.all([api("/auth/me"), api("/addresses")])
      .then(([u, a]) => {
        setUser(u);
        setAddresses(a || []);

        const saved = localStorage.getItem("checkoutAddressId");

        if (saved && (a || []).some((x: Address) => x._id === saved)) {
          setSelected(saved);
        } else if (a?.[0]) {
          setSelected(a[0]._id);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [nav]);

  const placeOrder = async () => {
    setError("");

    if (!cart.length) {
      setError("Your cart is empty.");
      nav("/cart");
      return;
    }

    if (isBulkOrder && method !== "razorpay") { setError("Bulk orders require full online payment before production."); return; }

    if (!selected) {
      setError("Please select a delivery address.");
      nav("/delivery");
      return;
    }

    try {
      setPlacing(true);

      const order = await api("/orders", {
        method: "POST",
        body: JSON.stringify({
          items: cart.map((item) => ({
            product_id: item.product._id,
            weight: item.weight,
            quantity: item.quantity,
            price: pricingFor(item).price,
          })),
          address_id: selected,
          payment_method: method,
          coupon_code: appliedCoupon?.code || null,
          is_bulk_order: isBulkOrder,
          bulk_campaign_id: isBulkOrder ? sessionStorage.getItem("ahf:bulk-campaign-id") : null,
        }),
      });

     if (method === "cod") {
  sessionStorage.setItem(`order_savings:${order.id}`, String(productSavings + couponDiscount));
  localStorage.setItem("lastOrder", order.order_number);

  // Play success sound only for a successfully created COD order
  sessionStorage.setItem(`order_success_sound:${order.id}`, "1");

  if (isBulkOrder) localStorage.removeItem("ahf:bulk-cart");
  else localStorage.removeItem("cart");
  localStorage.removeItem("checkoutAddressId");

  nav(`/success/${order.id}`);
  return;
} 

      const Razorpay = (window as any).Razorpay;

      if (!Razorpay) {
        setError("Online payment is unavailable. Please try again.");
        return;
      }

      const options = {
        key: order.key_id,
        amount: order.amount,
        currency: order.currency || "INR",
        name: "Amma Home Foods",
        description: "Fresh homemade foods",
        order_id: order.razorpay_order_id,
        prefill: {
          name: user?.name || "",
          email: user?.email || "",
          contact: user?.phone || "",
        },
        theme: {
          color: "#315b3f",
        },
        handler: async (response: any) => {
  try {
    await api(`/orders/${order.id}/verify-payment`, {
      method: "POST",
      body: JSON.stringify(response),
    });

    // Only set these AFTER backend payment verification succeeds
    sessionStorage.setItem(`order_success_sound:${order.id}`, "1");
    sessionStorage.setItem(`order_savings:${order.id}`, String(productSavings + couponDiscount));

    setLastOrder(order.order_number);
    if (isBulkOrder) localStorage.removeItem("ahf:bulk-cart");
    else localStorage.removeItem("cart");
    localStorage.removeItem("checkoutAddressId");
    sessionStorage.removeItem("ahf:bulk-checkout");
    sessionStorage.removeItem("ahf:bulk-campaign-id");
    sessionStorage.removeItem("ahf:bulk-campaign");

    nav(`/success/${order.id}`);
  } catch (e: any) {
    setError(e.message || "Payment verification failed.");
  } finally {
    setPlacing(false);
  }
},
        modal: {
          ondismiss: () => setPlacing(false),
        },
      };

      new Razorpay(options).open();
    } catch (e: any) {
      setError(e.message || "Unable to place order.");
      setPlacing(false);
    }
  };

  if (loading) {
    return (
      <main className="premium-page-center">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1 }}
          className="checkout-loader"
        >
          <ShoppingBag size={28} />
        </motion.div>
        <p>Preparing your checkout...</p>
      </main>
    );
  }

  const address = addresses.find((a) => a._id === selected);

  return (
    <main className="premium-checkout-page">
      <motion.div
        className="premium-checkout-shell"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <button className="premium-back" onClick={() => nav("/delivery")}>
          <ArrowLeft size={18} />
          Delivery details
        </button>

        <header className="premium-checkout-header">
          <div>
            <span className="eyebrow">AMMA HOME FOODS</span>
            <h1>Secure Checkout</h1>
            <p>{isBulkOrder ? "Festival bulk order · 100% payment required before production." : "Fresh homemade goodness, delivered to your door."}</p>
          </div>

          <div className="secure-badge">
            <ShieldCheck size={19} />
            Secure payment
          </div>
        </header>

        <div className="checkout-progress">
          {["Delivery", "Order", "Payment", "Confirm"].map((step, i) => (
            <div className="checkout-progress-step" key={step}>
              <span className={i <= 1 ? "done" : ""}>
                {i === 0 ? <Check size={15} /> : i + 1}
              </span>
              <small>{step}</small>
            </div>
          ))}
        </div>

        {error && <div className="premium-error">{error}</div>}

        <div className="premium-checkout-grid">
          <section className="premium-checkout-main">
            <motion.div
              className="premium-card"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
            >
              <div className="card-heading">
                <div className="heading-icon">
                  <MapPin size={21} />
                </div>
                <div>
                  <h2>Delivery address</h2>
                  <p>We'll deliver your order here.</p>
                </div>
              </div>

              {address ? (
                <div className="selected-address-premium">
                  <div className="selected-address-top">
                    <strong>{address.label || "Address"}</strong>
                    <span>
                      <Check size={14} /> Selected
                    </span>
                  </div>

                  <h3>{address.name}</h3>
                  <p>{address.phone}</p>
                  <p>
                    {address.address}, {address.city},{" "}
                    {address.state || "Telangana"} - {address.pincode}
                  </p>

                  <button
                    className="change-address"
                    onClick={() => nav("/delivery")}
                  >
                    Change / Manage address
                  </button>
                </div>
              ) : (
                <button
                  className="add-delivery-button"
                  onClick={() => nav("/delivery")}
                >
                  <MapPin size={19} />
                  Add delivery address
                </button>
              )}
            </motion.div>

            <motion.div
              className="premium-card"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.08 }}
            >
              <div className="card-heading">
                <div className="heading-icon">
                  <CreditCard size={21} />
                </div>
                <div>
                  <h2>Payment method</h2>
                  <p>Choose how you'd like to pay.</p>
                </div>
              </div>

              <div className="payment-options">
                <button
                  className={`payment-option ${
                    method === "razorpay" ? "selected" : ""
                  }`}
                  onClick={() => setMethod("razorpay")}
                >
                  <div className="payment-option-icon">
                    <CreditCard size={21} />
                  </div>
                  <div>
                    <strong>Online Payment</strong>
                    <span>UPI, cards & net banking</span>
                  </div>
                  <span className="radio-dot" />
                </button>

                {!isBulkOrder && <button
                  className={`payment-option ${
                    method === "cod" ? "selected" : ""
                  }`}
                  onClick={() => setMethod("cod")}
                >
                  <div className="payment-option-icon">
                    <Truck size={21} />
                  </div>
                  <div>
                    <strong>Cash on Delivery</strong>
                    <span>Pay when your order arrives</span>
                  </div>
                  <span className="radio-dot" />
                </button>}
              </div>
            </motion.div>
          </section>

          <aside className="premium-order-summary">
            <div className="premium-card summary-card">
              <div className="card-heading">
                <div className="heading-icon">
                  <ShoppingBag size={21} />
                </div>
                <div>
                  <h2>Order summary</h2>
                  <p>{cart.length} item(s)</p>
                </div>
              </div>

              <div className="checkout-items">
                {cart.map((item, index) => (
                  <motion.div
                    className="checkout-item"
                    key={`${item.product._id}-${item.weight}-${index}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: index * 0.04 }}
                  >
                    <img
                      src={item.product.images?.[0] || "/placeholder.jpg"}
                      alt={item.product.name}
                    />
                    <div>
                      <strong>{item.product.name}</strong>
                      <span>
                        {item.weight} × {item.quantity}
                      </span>
                    </div>
                    <div className="checkout-item-price">{pricingFor(item).live && <del>{formatINR(pricingFor(item).regularPrice * item.quantity)}</del>}<b>{formatINR(pricingFor(item).price * item.quantity)}</b>{pricingFor(item).live && <small>{pricingFor(item).label} · Save {formatINR(pricingFor(item).saved * item.quantity)}</small>}</div>
                  </motion.div>
                ))}
              </div>

              <div className="checkout-coupon-panel">
                <div className="checkout-coupon-title"><TicketPercent size={20} /><div><strong>Have a coupon?</strong><small>Apply a valid code for extra savings.</small></div></div>
                <div className="checkout-coupon-row"><input aria-label="Coupon code" value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} placeholder="Enter coupon code" disabled={couponBusy || Boolean(appliedCoupon)} /><button type="button" onClick={appliedCoupon ? () => { setAppliedCoupon(null); setCouponMessage("Coupon removed."); } : applyCoupon} disabled={couponBusy}>{couponBusy ? "Checking…" : appliedCoupon ? "Remove" : "Apply"}</button></div>
                {couponMessage && <p className={appliedCoupon ? "checkout-coupon-message success" : "checkout-coupon-message"}>{couponMessage}</p>}
              </div>

              <div className="summary-lines">
                <div>
                  <span>Subtotal</span>
                  <b>{formatINR(subtotal)}</b>
                </div>
                {productSavings > 0 && <div className="checkout-discount-line"><span><Tag size={15} /> Product offers applied</span><b>−{formatINR(productSavings)}</b></div>}
                {appliedCoupon && <div className="checkout-discount-line"><span><Tag size={15} /> Coupon ({appliedCoupon.code})</span><b>−{formatINR(couponDiscount)}</b></div>}
                <div>
                  <span>Delivery</span>
                  <b>{delivery ? formatINR(delivery) : "FREE"}</b>
                </div>
                {(appliedCoupon || productSavings > 0) && <div className="checkout-saved-banner"><TicketPercent size={17} /> You save {formatINR(productSavings + couponDiscount)} in total{appliedCoupon ? ` with ${appliedCoupon.code}` : " with product offers"}.</div>}
                <div className="summary-total">
                  <span>Total</span>
                  <strong>{formatINR(total)}</strong>
                </div>
              </div>

              <button
                className="premium-place-order"
                onClick={placeOrder}
                disabled={placing || !selected}
              >
                {placing ? (
                  "Processing..."
                ) : (
                  <>
                    Place Order
                    <ArrowLeft className="rotate-arrow" size={19} />
                  </>
                )}
              </button>

              <div className="checkout-trust">
                <ShieldCheck size={17} />
                Your information is securely protected.
              </div>
            </div>
          </aside>
        </div>
      </motion.div>
    </main>
  );
}

