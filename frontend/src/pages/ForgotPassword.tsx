import React, { useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, Mail, ShieldCheck, Loader2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import "./AuthFlow.css";

const configuredApi = String(import.meta.env.VITE_API_URL || "").trim();
const unsafeProductionApi = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(configuredApi) || /\.onrender\.com(?:\/|$)/i.test(configuredApi);
const API = (import.meta.env.PROD && unsafeProductionApi ? "https://api.ammahomepickles.in/api" : configuredApi || (import.meta.env.DEV ? "http://localhost:8000/api" : "https://api.ammahomepickles.in/api")).replace(/\/$/, "");

export default function ForgotPassword() {
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!email.trim()) {
      setError("Please enter your registered email address.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch(`${API}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data?.detail || data?.message || "Unable to send OTP.");
      }

      sessionStorage.setItem("reset_email", email.trim().toLowerCase());

      nav("/verify-otp");
    } catch (err: any) {
      setError(err.message || "Unable to send OTP.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-flow-page">
      <motion.div
        className="auth-flow-card"
        initial={{ opacity: 0, y: 28 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55 }}
      >
        <Link to="/login" className="auth-back">
          <ArrowLeft size={18} />
        </Link>

        <div className="auth-brand">
          <img src="/logo.jpg" alt="Amma Home Foods" />
          <div>
            <strong>AMMA HOME FOODS</strong>
            <small>AUTHENTIC TASTE · PURE LOVE</small>
          </div>
        </div>

        <motion.div
          className="auth-icon"
          initial={{ scale: 0.7 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 180 }}
        >
          <ShieldCheck size={32} />
        </motion.div>

        <span className="auth-eyebrow">ACCOUNT RECOVERY</span>

        <h1>
          Forgot <em>Password?</em>
        </h1>

        <p className="auth-description">
          Don't worry. Enter your registered email address and we'll send you
          a secure 6-digit verification code.
        </p>

        <form onSubmit={submit} className="auth-flow-form">
          <label>Email address</label>

          <div className="auth-input">
            <Mail size={19} />
            <input
              type="email"
              placeholder="Enter your registered email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </div>

          {error && <motion.div className="auth-error">{error}</motion.div>}

          <button
            type="submit"
            className="auth-primary"
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 className="spin" size={19} />
                Sending OTP...
              </>
            ) : (
              "Send OTP"
            )}
          </button>
        </form>

        <div className="auth-secure">
          <ShieldCheck size={16} />
          Your account information stays secure.
        </div>

        <Link to="/login" className="auth-login-link">
          Remembered your password? <b>Back to Login</b>
        </Link>
      </motion.div>
    </main>
  );
}
