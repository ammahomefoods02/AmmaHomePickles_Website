import React from "react";
import { motion } from "framer-motion";
import { Check, ArrowRight, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import "./AuthFlow.css";

export default function PasswordSuccess() {
  const nav = useNavigate();

  return (
    <main className="auth-flow-page">
      <motion.div
        className="auth-flow-card success-card"
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
      >
        <div className="success-particles">
          <span>✦</span>
          <span>✧</span>
          <span>✦</span>
          <span>✧</span>
        </div>

        <div className="auth-brand">
          <img src="/logo.jpg" alt="Amma Home Foods" />
          <div>
            <strong>AMMA HOME FOODS</strong>
            <small>AUTHENTIC TASTE · PURE LOVE</small>
          </div>
        </div>

        <motion.div
          className="big-success-icon"
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 180 }}
        >
          <Check size={52} />
        </motion.div>

        <span className="auth-eyebrow">ALL DONE</span>

        <h1>
          Password <em>Changed!</em>
        </h1>

        <p className="auth-description">
          Your password has been reset successfully.
          <br />
          You can now sign in with your new password.
        </p>

        <button
          className="auth-primary"
          onClick={() => nav("/login")}
        >
          Back to Login
          <ArrowRight size={18} />
        </button>

        <div className="auth-secure">
          <ShieldCheck size={16} />
          Your account is protected with your new password.
        </div>
      </motion.div>
    </main>
  );
}
