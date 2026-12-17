const IST_TIME_ZONE = "Asia/Kolkata";

function parseApiDate(value?: string | null): Date | null {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  // Legacy API timestamps without an offset are Mongo UTC values.
  const hasExplicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const normalized = /^\d{4}-\d{2}-\d{2}T/.test(raw) && !hasExplicitZone ? raw + "Z" : raw;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatISTDateTime(value?: string | null, fallback = ""): string {
  const date = parseApiDate(value);
  if (!date) return fallback;
  const formatted = new Intl.DateTimeFormat("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: true,
    timeZone: IST_TIME_ZONE,
  }).format(date);
  return formatted + " IST";
}
