const configuredApi = String(import.meta.env.VITE_API_URL || "").trim();
const unsafeProductionApi = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(configuredApi) || /\.onrender\.com(?:\/|$)/i.test(configuredApi);
const API = (import.meta.env.PROD && unsafeProductionApi ? "https://api.ammahomepickles.in/api" : configuredApi || (import.meta.env.DEV ? "http://localhost:8000/api" : "https://api.ammahomepickles.in/api")).replace(/\/$/, "");
let csrfToken: string | null = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("ahf:csrf") : null;
export function setCsrfToken(value: string | null) { csrfToken = value; if (typeof sessionStorage !== "undefined") { if (value) sessionStorage.setItem("ahf:csrf", value); else sessionStorage.removeItem("ahf:csrf"); } }
export function clearCsrfToken() { setCsrfToken(null); }

export async function api(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && options.body !== undefined) headers.set("Content-Type", "application/json");
  const method = (options.method || "GET").toUpperCase();
  if (typeof sessionStorage !== "undefined") {
    csrfToken = sessionStorage.getItem("ahf:csrf");
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) headers.set("X-CSRF-Token", csrfToken);
  const response = await fetch(`${API}${path}`, { ...options, headers, credentials: "include" });
  let data: any = null;
  try { data = await response.json(); } catch { data = null; }
  if (typeof data?.csrf_token === "string") setCsrfToken(data.csrf_token);
  if (!response.ok) throw new Error(data?.detail || data?.message || "Something went wrong. Please try again.");
  return data;
}

export async function apiBlob(path: string) {
  const response = await fetch(`${API}${path}`, { credentials: "include" });
  if (!response.ok) throw new Error("Unable to download file.");
  return response.blob();
}
export { API };

