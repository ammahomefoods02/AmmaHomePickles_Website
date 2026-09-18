import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Check, ShieldCheck, X, Loader2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import "./AuthFlow.css";

const API = (
  import.meta.env.VITE_API_URL || "http://localhost:8000/api"
).replace(/\/$/, "");

export default function VerifyOTP() {
  const nav = useNavigate();
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  const email = sessionStorage.getItem("reset_email") || "";

  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const [state, setState] = useState<"idle" | "success" | "error">("idle");
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(30);

  useEffect(() => {
    if (!email) nav("/forgot-password");
  }, [email, nav]);

  useEffect(() => {
    if (seconds <= 0) return;

    const timer = window.setInterval(() => {
      setSeconds((s) => s - 1);
    }, 1000);

    return () => window.clearInterval(timer);
  }, [seconds]);

  const updateOtp = (index: number, value: string) => {
    const digit = value.replace(/\D/g, "").slice(-1);

    const next = [...otp];
    next[index] = digit;
    setOtp(next);
    setState("idle");
    setError("");

    if (digit && index < 5) {
      inputs.current[index + 1]?.focus();
    }
  };

  const keyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === "Backspace" && !otp[index] && index > 0) {
      inputs.current[index - 1]?.focus();
    }
  };

  const pasteOtp = (
    e: React.ClipboardEvent<HTMLInputElement>,
  ) => {
    e.preventDefault();

    const value = e.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, 6);

    if (!value) return;

    const next = value.split("").concat(["", "", "", "", "", ""]).slice(0, 6);

    setOtp(next);

    inputs.current[Math.min(value.length, 6) - 1]?.focus();
  };

const verify = async () => {
  const code = otp.join("");

  if (code.length !== 6) {
    setError("Enter all 6 digits.");
    setState("error");
    return;
  }

  setLoading(true);
  setState("idle");
  setError("");

  try {
    const res = await fetch(`${API}/auth/verify-otp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        otp: code,
      }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const detail =
        typeof data?.detail === "string"
          ? data.detail
          : Array.isArray(data?.detail)
            ? data.detail
                .map((item: any) => item?.msg || JSON.stringify(item))
                .join(", ")
            : data?.message || "Invalid OTP.";

      throw new Error(detail);
    }

    // Keep the email for the reset-password page.
    sessionStorage.setItem("reset_email", email);

    // Your backend reset-password endpoint expects the OTP.
    // Store the verified OTP for the next page.
    sessionStorage.setItem("reset_token", code);

    setState("success");

    window.setTimeout(() => {
      nav("/reset-password");
    }, 1200);
  } catch (err: any) {
    setError(err?.message || "Invalid OTP.");
    setState("error");
  } finally {
    setLoading(false);
  }
};
  const resend = async () => {
    if (seconds > 0 || loading) return;

    try {
      setError("");

      const res = await fetch(`${API}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.detail || "Unable to resend OTP.");
      }

      setSeconds(30);
      setOtp(["", "", "", "", "", ""]);
      setState("idle");
      inputs.current[0]?.focus();
    } catch (err: any) {
      setError(err.message || "Unable to resend OTP.");
      setState("error");
    }
  };

  return (
    <main className="auth-flow-page">
      <motion.div
        className="auth-flow-card otp-card"
        initial={{ opacity: 0, y: 28 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <Link to="/forgot-password" className="auth-back">
          <ArrowLeft size={18} />
        </Link>

        <div className="auth-brand">
          <img src="/logo.jpg" alt="Amma Home Foods" />
          <div>
            <strong>AMMA HOME FOODS</strong>
            <small>AUTHENTIC TASTE · PURE LOVE</small>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {state === "success" ? (
            <motion.div
              className="otp-state success"
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
            >
              <motion.div
                className="state-icon"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
              >
                <Check size={42} />
              </motion.div>

              <h2>
                OTP <em>Verified!</em>
              </h2>

              <p>Your identity has been verified successfully.</p>

              <div className="success-loader">
                Redirecting to reset password...
              </div>
            </motion.div>
          ) : state === "error" ? (
            <motion.div
              className="otp-error-state"
              initial={{ x: -10 }}
              animate={{ x: [0, -7, 7, -4, 4, 0] }}
            >
              <div className="state-icon error-icon">
                <X size={36} />
              </div>

              <h2>
                Invalid <em>OTP</em>
              </h2>

              <p>{error || "The verification code is incorrect."}</p>
            </motion.div>
          ) : (
            <>
              <div className="auth-icon">
                <ShieldCheck size={32} />
              </div>

              <span className="auth-eyebrow">VERIFY YOUR IDENTITY</span>

              <h1>
                Enter <em>OTP</em>
              </h1>

              <p className="auth-description">
                Enter the 6-digit code sent to
                <br />
                <b>{email}</b>
              </p>

              <div className="otp-boxes">
                {otp.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      inputs.current[index] = el;
                    }}
                    value={digit}
                    inputMode="numeric"
                    maxLength={1}
                    onChange={(e) => updateOtp(index, e.target.value)}
                    onKeyDown={(e) => keyDown(index, e)}
                    onPaste={pasteOtp}
                    aria-label={`OTP digit ${index + 1}`}
                  />
                ))}
              </div>

              {error && <div className="auth-error">{error}</div>}

              <button
                className="auth-primary"
                onClick={verify}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <Loader2 className="spin" size={19} />
                    Verifying...
                  </>
                ) : (
                  "Verify OTP"
                )}
              </button>

              <div className="resend-row">
                {seconds > 0 ? (
                  <>Resend OTP in 00:{String(seconds).padStart(2, "0")}</>
                ) : (
                  <button onClick={resend}>Resend OTP</button>
                )}
              </div>
            </>
          )}
        </AnimatePresence>
      </motion.div>
    </main>
  );
}
