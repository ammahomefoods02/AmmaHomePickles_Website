
import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  LockKeyhole,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import "./AuthFlow.css";

const API = (
  import.meta.env.VITE_API_URL || "http://localhost:8000/api"
).replace(/\/$/, "");

export default function ResetPassword() {
  const nav = useNavigate();

  const email = sessionStorage.getItem("reset_email") || "";
  const resetToken = sessionStorage.getItem("reset_token") || "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const strength =
    password.length >= 12
      ? "strong"
      : password.length >= 8
        ? "medium"
        : "weak";

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!email) {
      setError("Reset email is missing. Please start again.");
      return;
    }

    if (!resetToken) {
      setError("OTP is missing or expired. Please verify OTP again.");
      return;
    }

    if (password.length < 8 || password.length > 72) {
      setError("Password must be between 8 and 72 characters.");
      return;
    }

    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch(`${API}/auth/reset-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email,
          otp: resetToken,
          password,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(
          data?.detail ||
          data?.message ||
          "Unable to reset password."
        );
      }

      sessionStorage.removeItem("reset_email");
      sessionStorage.removeItem("reset_token");

      nav("/password-success");
    } catch (err: any) {
      setError(
        err?.message ||
        "Unable to reset password."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-flow-page">
      <motion.div
        className="auth-flow-card reset-card"
        initial={{ opacity: 0, y: 28 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <Link to="/verify-otp" className="auth-back">
          <ArrowLeft size={18} />
        </Link>

        <div className="auth-brand">
          <img src="/logo.jpg" alt="Amma Home Foods" />
          <div>
            <strong>AMMA HOME FOODS</strong>
            <small>AUTHENTIC TASTE · PURE LOVE</small>
          </div>
        </div>

        <div className="auth-icon">
          <LockKeyhole size={32} />
        </div>

        <span className="auth-eyebrow">SECURE YOUR ACCOUNT</span>

        <h1>
          Reset <em>Password</em>
        </h1>

        <p className="auth-description">
          Create a new secure password for your account.
        </p>

        <form onSubmit={save} className="auth-flow-form">
          <label>New password</label>

          <div className="auth-input">
            <LockKeyhole size={18} />
            <input
              type={showPassword ? "text" : "password"}
              placeholder="Enter new password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              maxLength={72}
            />

            <button
              type="button"
              className="password-eye"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          <div className={`password-strength ${strength}`}>
            <span />
            <span />
            <span />
            <b>
              {password
                ? strength === "strong"
                  ? "Strong"
                  : strength === "medium"
                    ? "Good"
                    : "Weak"
                : ""}
            </b>
          </div>

          <label>Confirm password</label>

          <div className="auth-input">
            <Check size={18} />

            <input
              type={showConfirm ? "text" : "password"}
              placeholder="Confirm new password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              maxLength={72}
            />

            <button
              type="button"
              className="password-eye"
              onClick={() => setShowConfirm(!showConfirm)}
            >
              {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          {error && (
            <motion.div
              className="auth-error"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              {error}
            </motion.div>
          )}

          <button
            type="submit"
            className="auth-primary"
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 className="spin" size={19} />
                Saving Password...
              </>
            ) : (
              "Save Password"
            )}
          </button>
        </form>

        <div className="auth-secure">
          <ShieldCheck size={16} />
          Use a password you don't use elsewhere.
        </div>
      </motion.div>
    </main>
  );
}
