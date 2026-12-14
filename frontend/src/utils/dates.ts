/**
 * Date / time helpers (locale-aware, SSR-safe).
 * Path: frontend/src/components/utils/dates.ts
 */

export type DateInput = string | number | Date | null | undefined;

function toDate(value: DateInput): Date | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    const ms = value > 0 && value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseDate(value: DateInput): Date | null {
  return toDate(value);
}

export function isValidDate(value: DateInput): boolean {
  return toDate(value) != null;
}

export function toIso(value: DateInput): string {
  const d = toDate(value);
  return d ? d.toISOString() : "";
}

export function formatDate(
  value: DateInput,
  options?: Intl.DateTimeFormatOptions & { locale?: string; fallback?: string }
): string {
  const d = toDate(value);
  if (!d) return options?.fallback ?? "—";
  const { locale, fallback: _fb, ...fmt } = options ?? {};
  try {
    return new Intl.DateTimeFormat(
      locale,
      fmt.dateStyle || fmt.timeStyle || Object.keys(fmt).length
        ? fmt
        : { dateStyle: "medium" }
    ).format(d);
  } catch {
    return d.toLocaleDateString();
  }
}

export function formatDateTime(
  value: DateInput,
  options?: Intl.DateTimeFormatOptions & { locale?: string; fallback?: string }
): string {
  const d = toDate(value);
  if (!d) return options?.fallback ?? "—";
  const { locale, fallback: _fb, ...fmt } = options ?? {};
  try {
    return new Intl.DateTimeFormat(
      locale,
      fmt.dateStyle || fmt.timeStyle || Object.keys(fmt).length
        ? fmt
        : { dateStyle: "medium", timeStyle: "short" }
    ).format(d);
  } catch {
    return d.toLocaleString();
  }
}

export function formatTime(
  value: DateInput,
  options?: { locale?: string; fallback?: string; hour12?: boolean }
): string {
  const d = toDate(value);
  if (!d) return options?.fallback ?? "—";
  try {
    return new Intl.DateTimeFormat(options?.locale, {
      timeStyle: "short",
      hour12: options?.hour12,
    }).format(d);
  } catch {
    return d.toLocaleTimeString();
  }
}

export function formatRelative(
  value: DateInput,
  options?: { locale?: string; now?: Date; fallback?: string }
): string {
  const d = toDate(value);
  if (!d) return options?.fallback ?? "—";
  const now = options?.now ?? new Date();
  const diffMs = now.getTime() - d.getTime();
  const abs = Math.abs(diffMs);
  const sec = Math.round(abs / 1000);
  const min = Math.round(sec / 60);
  const hr = Math.round(min / 60);
  const day = Math.round(hr / 24);

  if (sec < 45) return diffMs >= 0 ? "just now" : "in a moment";
  if (min < 60) return diffMs >= 0 ? `${min}m ago` : `in ${min}m`;
  if (hr < 24) return diffMs >= 0 ? `${hr}h ago` : `in ${hr}h`;
  if (day === 1) return diffMs >= 0 ? "yesterday" : "tomorrow";
  if (day < 7) return diffMs >= 0 ? `${day}d ago` : `in ${day}d`;

  return formatDate(d, { locale: options?.locale, dateStyle: "medium" });
}

export function startOfDay(value: DateInput = new Date()): Date | null {
  const d = toDate(value);
  if (!d) return null;
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

export function endOfDay(value: DateInput = new Date()): Date | null {
  const d = toDate(value);
  if (!d) return null;
  const out = new Date(d);
  out.setHours(23, 59, 59, 999);
  return out;
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return "—";
  const n = Math.max(0, ms);
  if (n < 1000) return `${Math.round(n)}ms`;
  if (n < 60_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}s`;
  const mins = Math.floor(n / 60_000);
  const secs = Math.round((n % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}