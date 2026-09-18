import { FormEvent, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Home,
  MapPin,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  User,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import "./DeliveryDetails.css";
import type { Address } from "../lib/order";

const emptyForm = {
  label: "Home",
  name: "",
  phone: "",
  address: "",
  city: "",
  state: "Telangana",
  pincode: "",
};

export default function DeliveryDetails() {
  const nav = useNavigate();

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selected, setSelected] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Address | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function loadAddresses() {
    try {
      setLoading(true);
      setError("");

      const data = await api("/addresses");
      const list: Address[] = Array.isArray(data) ? data : [];

      const uniqueAddresses = list.filter(
        (address, index, array) =>
          index ===
          array.findIndex(
            (item) =>
              item.name?.trim().toLowerCase() === address.name?.trim().toLowerCase() &&
              item.phone?.trim() === address.phone?.trim() &&
              item.address?.trim().toLowerCase() === address.address?.trim().toLowerCase() &&
              item.city?.trim().toLowerCase() === address.city?.trim().toLowerCase() &&
              item.state?.trim().toLowerCase() === address.state?.trim().toLowerCase() &&
              item.pincode?.trim() === address.pincode?.trim()
          )
      );

      setAddresses(uniqueAddresses);

      const saved = localStorage.getItem("checkoutAddressId");

      if (saved && list.some((a) => a._id === saved)) {
        setSelected(saved);
      } else if (list.length) {
        setSelected(list[0]._id);
      }
    } catch (e: any) {
      setError(e?.message || "Unable to load delivery addresses.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      nav("/login?redirect=/delivery");
      return;
    }

    loadAddresses();
  }, []);

  function openAdd() {
    setEditing(null);
    setForm({ ...emptyForm });
    setError("");
    setShowForm(true);
  }

  function openEdit(address: Address) {
    setEditing(address);

    setForm({
      label: address.label || "Home",
      name: address.name || "",
      phone: address.phone || "",
      address: address.address || "",
      city: address.city || "",
      state: address.state || "Telangana",
      pincode: address.pincode || "",
    });

    setError("");
    setShowForm(true);
  }

  function closeForm() {
    if (saving) return;

    setShowForm(false);
    setEditing(null);
    setForm({ ...emptyForm });
    setError("");
  }

  async function saveAddress(e: FormEvent) {
    e.preventDefault();
    setError("");

    const clean = {
      label: form.label.trim() || "Home",
      name: form.name.trim(),
      phone: form.phone.trim(),
      address: form.address.trim(),
      city: form.city.trim(),
      state: form.state.trim() || "Telangana",
      pincode: form.pincode.trim(),
    };

    if (
      !clean.name ||
      !clean.phone ||
      !clean.address ||
      !clean.city ||
      !clean.pincode
    ) {
      setError("Please complete all required delivery details.");
      return;
    }

    if (!/^\d{10}$/.test(clean.phone)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    if (!/^\d{6}$/.test(clean.pincode)) {
      setError("Please enter a valid 6-digit pincode.");
      return;
    }

    try {
      setSaving(true);

      if (editing) {
        await api(`/addresses/${editing._id}`, {
          method: "PUT",
          body: JSON.stringify(clean),
        });

        setSelected(editing._id);
        localStorage.setItem("checkoutAddressId", editing._id);
      } else {
        const created = await api("/addresses", {
          method: "POST",
          body: JSON.stringify(clean),
        });

        if (created?._id) {
          setSelected(created._id);
          localStorage.setItem("checkoutAddressId", created._id);
        }
      }

      closeForm();
      await loadAddresses();
    } catch (e: any) {
      setError(e?.message || "Unable to save address.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteAddress(address: Address) {
    const ok = window.confirm(
      `Delete ${address.label || "this address"}?`
    );

    if (!ok) return;

    try {
      await api(`/addresses/${address._id}`, {
        method: "DELETE",
      });

      if (selected === address._id) {
        localStorage.removeItem("checkoutAddressId");
        setSelected("");
      }

      await loadAddresses();
    } catch (e: any) {
      setError(e?.message || "Unable to delete address.");
    }
  }

  function selectAddress(id: string) {
    setSelected(id);
    localStorage.setItem("checkoutAddressId", id);
    setError("");
  }

  function continueToCheckout() {
    if (!selected) {
      setError("Please select a delivery address first.");
      return;
    }

    localStorage.setItem("checkoutAddressId", selected);
    nav("/checkout");
  }

  const selectedAddress = addresses.find((a) => a._id === selected);

  return (
    <div className="dh-page">
      <div className="dh-orb dh-orb-one" />
      <div className="dh-orb dh-orb-two" />
      <div className="dh-grid" />

      <main className="dh-container">

        {/* TOP BAR */}
        <motion.header
          className="dh-topbar"
          initial={{ opacity: 0, y: -15 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <button
            className="dh-back"
            onClick={() => nav("/cart")}
          >
            <ArrowLeft size={17} />
            <span>Back to cart</span>
          </button>

          <div className="dh-brand">
            <div className="dh-brand-mark">
              <Home size={18} />
            </div>

            <div>
              <strong>AMMA HOME FOODS</strong>
              <span>Freshness delivered home</span>
            </div>
          </div>

          <div className="dh-secure">
            <ShieldCheck size={16} />
            Secure checkout
          </div>
        </motion.header>

        {/* STEPS */}
        <motion.div
          className="dh-steps"
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.08 }}
        >
          <div className="dh-step dh-step-active">
            <span>1</span>
            <div>
              <b>Delivery</b>
              <small>Address</small>
            </div>
          </div>

          <div className="dh-step-line" />

          <div className="dh-step">
            <span>2</span>
            <div>
              <b>Review</b>
              <small>Order</small>
            </div>
          </div>

          <div className="dh-step-line" />

          <div className="dh-step">
            <span>3</span>
            <div>
              <b>Payment</b>
              <small>Secure</small>
            </div>
          </div>

          <div className="dh-step-line" />

          <div className="dh-step">
            <span>4</span>
            <div>
              <b>Complete</b>
              <small>Confirmation</small>
            </div>
          </div>
        </motion.div>

        {/* HERO */}
        <motion.section
          className="dh-hero"
          initial={{ opacity: 0, y: 25 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12 }}
        >
          <div>
            <div className="dh-eyebrow">
              <MapPin size={13} />
              DELIVERY DETAILS
            </div>

            <h1>
              Where should we
              <em> deliver?</em>
            </h1>

            <p>
              Choose where you'd like your homemade favourites
              delivered. Your selected address will be securely
              carried into checkout.
            </p>
          </div>

          <motion.div
            className="dh-hero-badge"
            animate={{ y: [0, -5, 0] }}
            transition={{
              duration: 3,
              repeat: Infinity,
              ease: "easeInOut",
            }}
          >
            <ShieldCheck size={22} />
            <div>
              <strong>Safe & secure</strong>
              <span>Your details stay protected</span>
            </div>
          </motion.div>
        </motion.section>

        {/* MAIN GRID */}
        <section className="dh-layout">

          {/* LEFT */}
          <div className="dh-main">

            <div className="dh-section-title">
              <div>
                <span>01</span>
                <h2>Delivery address</h2>
                <p>Select a saved address or add a new one.</p>
              </div>

              <button
                className="dh-add-button"
                onClick={openAdd}
              >
                <Plus size={18} />
                Add new
              </button>
            </div>

            {error && (
              <motion.div
                className="dh-error"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
              >
                {error}
              </motion.div>
            )}

            {loading ? (
              <div className="dh-loading">
                <div className="dh-spinner" />
                <span>Loading your addresses...</span>
              </div>
            ) : addresses.length === 0 ? (
              <motion.div
                className="dh-empty"
                initial={{ opacity: 0, scale: .98 }}
                animate={{ opacity: 1, scale: 1 }}
              >
                <div className="dh-empty-icon">
                  <MapPin size={28} />
                </div>

                <h3>No delivery address yet</h3>

                <p>
                  Add your first delivery address to continue
                  with your order.
                </p>

                <button
                  className="dh-primary"
                  onClick={openAdd}
                >
                  <Plus size={18} />
                  Add delivery address
                </button>
              </motion.div>
            ) : (
              <div className="dh-address-grid">
                {addresses.map((address, index) => {
                  const active = selected === address._id;

                  return (
                    <motion.article
                      key={address._id}
                      className={`dh-address ${
                        active ? "dh-address-active" : ""
                      }`}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        delay: 0.08 + index * 0.06,
                      }}
                      whileHover={{
                        y: -5,
                      }}
                      onClick={() => selectAddress(address._id)}
                    >
                      <div className="dh-address-glow" />

                      <div className="dh-address-top">
                        <div className="dh-home-icon">
                          <Home size={20} />
                        </div>

                        <div className="dh-address-heading">
                          <span className="dh-label">
                            {address.label || "Home"}
                          </span>

                          {active && (
                            <span className="dh-selected">
                              <Check size={11} />
                              Selected
                            </span>
                          )}
                        </div>

                        <div
                          className={`dh-radio ${
                            active ? "checked" : ""
                          }`}
                        >
                          {active && <Check size={13} />}
                        </div>
                      </div>

                      <div className="dh-address-content">
                        <h3>{address.name}</h3>

                        <div className="dh-phone">
                          <Phone size={13} />
                          {address.phone}
                        </div>

                        <p>
                          {address.address}
                          <br />
                          {address.city}, {address.state}
                          {" - "}
                          {address.pincode}
                        </p>
                      </div>

                      <div className="dh-address-footer">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(address);
                          }}
                        >
                          <Pencil size={14} />
                          Edit
                        </button>

                        <button
                          className="danger"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteAddress(address);
                          }}
                        >
                          <Trash2 size={14} />
                          Delete
                        </button>
                      </div>
                    </motion.article>
                  );
                })}

                <motion.button
                  className="dh-add-card"
                  onClick={openAdd}
                  whileHover={{ y: -5 }}
                  whileTap={{ scale: .98 }}
                >
                  <div className="dh-add-circle">
                    <Plus size={25} />
                  </div>

                  <strong>Add another address</strong>
                  <span>Home, work or another location</span>
                </motion.button>
              </div>
            )}
          </div>

          {/* RIGHT SUMMARY */}
          <aside className="dh-side">

            <div className="dh-summary">
              <div className="dh-summary-top">
                <div>
                  <span>YOUR SELECTION</span>
                  <h3>Delivery address</h3>
                </div>

                <div className="dh-summary-icon">
                  <MapPin size={19} />
                </div>
              </div>

              {selectedAddress ? (
                <motion.div
                  className="dh-selected-preview"
                  key={selectedAddress._id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  <div className="dh-preview-check">
                    <Check size={17} />
                  </div>

                  <span className="dh-preview-label">
                    {selectedAddress.label || "Home"}
                  </span>

                  <h4>{selectedAddress.name}</h4>

                  <p>
                    {selectedAddress.address}
                    <br />
                    {selectedAddress.city},{" "}
                    {selectedAddress.state}
                    <br />
                    {selectedAddress.pincode}
                  </p>

                  <div className="dh-preview-phone">
                    <Phone size={13} />
                    {selectedAddress.phone}
                  </div>
                </motion.div>
              ) : (
                <div className="dh-no-selection">
                  <MapPin size={25} />
                  <span>Select an address</span>
                </div>
              )}

              <div className="dh-summary-divider" />

              <div className="dh-delivery-note">
                <div>
                  <ShieldCheck size={17} />
                </div>

                <p>
                  Your delivery information is securely stored
                  with your account.
                </p>
              </div>

              <button
                className="dh-continue"
                disabled={!selected || loading}
                onClick={continueToCheckout}
              >
                <span>
                  Use this address
                  <small>Continue to checkout</small>
                </span>

                <span className="dh-arrow">
                  <ArrowRight size={19} />
                </span>
              </button>
            </div>

            <div className="dh-trust">
              <div>
                <ShieldCheck size={18} />
              </div>

              <span>
                Secure customer information
              </span>
            </div>

          </aside>
        </section>
      </main>

      {/* ADD / EDIT MODAL */}
      <AnimatePresence>
        {showForm && (
          <motion.div
            className="dh-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeForm();
            }}
          >
            <motion.div
              className="dh-modal"
              initial={{
                opacity: 0,
                scale: .94,
                y: 25,
              }}
              animate={{
                opacity: 1,
                scale: 1,
                y: 0,
              }}
              exit={{
                opacity: 0,
                scale: .96,
                y: 15,
              }}
              transition={{
                type: "spring",
                stiffness: 300,
                damping: 28,
              }}
            >
              <div className="dh-modal-header">
                <div>
                  <div className="dh-modal-icon">
                    {editing ? (
                      <Pencil size={18} />
                    ) : (
                      <Plus size={19} />
                    )}
                  </div>

                  <div>
                    <span>DELIVERY DETAILS</span>
                    <h2>
                      {editing
                        ? "Edit address"
                        : "Add delivery address"}
                    </h2>
                  </div>
                </div>

                <button
                  className="dh-modal-close"
                  onClick={closeForm}
                >
                  <X size={19} />
                </button>
              </div>

              <form
                className="dh-form"
                onSubmit={saveAddress}
              >
                <div className="dh-form-label">
                  Save this address as
                </div>

                <div className="dh-label-options">
                  {["Home", "Work", "Other"].map((label) => (
                    <button
                      type="button"
                      key={label}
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
                      {label === "Home" && (
                        <Home size={14} />
                      )}
                      {label}
                    </button>
                  ))}
                </div>

                <div className="dh-form-grid">

                  <label>
                    <span>
                      <User size={13} />
                      Full name
                    </span>

                    <input
                      value={form.name}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          name: e.target.value,
                        })
                      }
                      placeholder="Enter recipient name"
                    />
                  </label>

                  <label>
                    <span>
                      <Phone size={13} />
                      Mobile number
                    </span>

                    <input
                      value={form.phone}
                      maxLength={10}
                      inputMode="numeric"
                      onChange={(e) =>
                        setForm({
                          ...form,
                          phone: e.target.value.replace(
                            /\D/g,
                            ""
                          ),
                        })
                      }
                      placeholder="10-digit mobile number"
                    />
                  </label>

                  <label className="full">
                    <span>
                      <MapPin size={13} />
                      House / Door / Street address
                    </span>

                    <textarea
                      value={form.address}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          address: e.target.value,
                        })
                      }
                      placeholder="House number, street, area or locality"
                      rows={3}
                    />
                  </label>

                  <label>
                    <span>City</span>

                    <input
                      value={form.city}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          city: e.target.value,
                        })
                      }
                      placeholder="City"
                    />
                  </label>

                  <label>
                    <span>State</span>

                    <input
                      value={form.state}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          state: e.target.value,
                        })
                      }
                      placeholder="State"
                    />
                  </label>

                  <label className="full">
                    <span>Pincode</span>

                    <input
                      value={form.pincode}
                      maxLength={6}
                      inputMode="numeric"
                      onChange={(e) =>
                        setForm({
                          ...form,
                          pincode: e.target.value.replace(
                            /\D/g,
                            ""
                          ),
                        })
                      }
                      placeholder="6-digit pincode"
                    />
                  </label>

                </div>

                {error && (
                  <div className="dh-form-error">
                    {error}
                  </div>
                )}

                <div className="dh-modal-footer">
                  <button
                    type="button"
                    className="dh-cancel"
                    onClick={closeForm}
                    disabled={saving}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="dh-save"
                    disabled={saving}
                  >
                    {saving ? (
                      <>
                        <span className="dh-button-spinner" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Check size={17} />
                        {editing
                          ? "Save changes"
                          : "Save address"}
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}


