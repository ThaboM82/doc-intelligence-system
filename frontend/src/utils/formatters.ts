/**
 * Display formatters (bytes, numbers, percent, labels).
 * Path: frontend/src/components/utils/formatters.ts
 */

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;

export function formatBytes(
  bytes: number | null | undefined,
  options?: { decimals?: number; fallback?: string }
): string {
  if (bytes == null || Number.isNaN(bytes)) {
    return options?.fallback ?? "—";
  }
  const n = Math.max(0, bytes);
  if (n === 0) return "0 B";
  const decimals = options?.decimals ?? 1;
  const i = Math.min(
    Math.floor(Math.log(n) / Math.log(1024)),
    BYTE_UNITS.length - 1
  );
  const value = n / 1024 ** i;
  return `${value.toFixed(value >= 100 || i === 0 ? 0 : decimals)} ${BYTE_UNITS[i]}`;
}

export function formatNumber(
  value: number | null | undefined,
  options?: Intl.NumberFormatOptions & { locale?: string; fallback?: string }
): string {
  if (value == null || Number.isNaN(value)) {
    return options?.fallback ?? "—";
  }
  const { locale, fallback: _fb, ...fmt } = options ?? {};
  try {
    return new Intl.NumberFormat(locale, fmt).format(value);
  } catch {
    return String(value);
  }
}

export function formatInteger(
  value: number | null | undefined,
  fallback = "—"
): string {
  if (value == null || Number.isNaN(value)) return fallback;
  return formatNumber(Math.round(value), { maximumFractionDigits: 0 });
}

export function formatPercent(
  value: number | null | undefined,
  options?: {
    decimals?: number;
    inputIsPercent?: boolean;
    fallback?: string;
    locale?: string;
  }
): string {
  if (value == null || Number.isNaN(value)) {
    return options?.fallback ?? "—";
  }
  const ratio = options?.inputIsPercent ? value / 100 : value;
  const decimals = options?.decimals ?? 0;
  try {
    return new Intl.NumberFormat(options?.locale, {
      style: "percent",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(ratio);
  } catch {
    return `${(ratio * 100).toFixed(decimals)}%`;
  }
}

export function formatScore(
  score: number | null | undefined,
  options?: { decimals?: number; fallback?: string }
): string {
  if (score == null || Number.isNaN(score)) {
    return options?.fallback ?? "—";
  }
  const decimals = options?.decimals ?? 3;
  if (score >= 0 && score <= 1) {
    return score.toFixed(decimals);
  }
  return score.toFixed(Math.min(decimals, 2));
}

export function truncate(
  text: string | null | undefined,
  max = 120,
  ellipsis = "…"
): string {
  const s = String(text ?? "");
  if (s.length <= max) return s;
  if (max <= ellipsis.length) return ellipsis.slice(0, max);
  return s.slice(0, max - ellipsis.length).trimEnd() + ellipsis;
}

export function titleCase(text: string | null | undefined): string {
  return String(text ?? "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function humanizeStatus(status: string | null | undefined): string {
  return titleCase(String(status ?? "unknown"));
}

export function pluralize(
  count: number,
  singular: string,
  plural = `${singular}s`
): string {
  return count === 1 ? singular : plural;
}

export function formatCountLabel(
  count: number,
  singular: string,
  plural?: string
): string {
  return `${formatInteger(count)} ${pluralize(count, singular, plural)}`;
}

export function maskSecret(
  value: string | null | undefined,
  visible = 4
): string {
  const s = String(value ?? "");
  if (!s) return "";
  if (s.length <= visible * 2) return "•".repeat(Math.min(8, s.length));
  return `${s.slice(0, visible)}…${s.slice(-visible)}`;
}

export function filenameFromPath(path: string | null | undefined): string {
  const s = String(path ?? "").replace(/\\/g, "/");
  const parts = s.split("/");
  return parts[parts.length - 1] || s;
}

export function extensionOf(filename: string | null | undefined): string {
  const name = filenameFromPath(filename);
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}