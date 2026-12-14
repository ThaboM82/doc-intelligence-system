/**
 * Confidence / score helpers for RAG and security UIs.
 * Path: frontend/src/components/utils/confidence.ts
 */
import { CONFIDENCE } from "./constants";
import { formatPercent, formatScore } from "./formatters";

export type ConfidenceLevel = "high" | "medium" | "low" | "unknown";

export interface ConfidenceInfo {
  level: ConfidenceLevel;
  ratio: number | null;
  label: string;
  tone: "success" | "warning" | "danger" | "muted";
  className: string;
}

export function normalizeConfidence(
  value: number | null | undefined
): number | null {
  if (value == null || Number.isNaN(value)) return null;
  if (value < 0) return 0;
  if (value > 1 && value <= 100) return value / 100;
  if (value > 100) return 1;
  return value;
}

export function confidenceLevel(
  value: number | null | undefined
): ConfidenceLevel {
  const r = normalizeConfidence(value);
  if (r == null) return "unknown";
  if (r >= CONFIDENCE.HIGH) return "high";
  if (r >= CONFIDENCE.MEDIUM) return "medium";
  if (r >= CONFIDENCE.LOW) return "low";
  return "low";
}

export function describeConfidence(
  value: number | null | undefined
): ConfidenceInfo {
  const ratio = normalizeConfidence(value);
  const level = confidenceLevel(ratio);

  switch (level) {
    case "high":
      return {
        level,
        ratio,
        label: "High confidence",
        tone: "success",
        className:
          "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
      };
    case "medium":
      return {
        level,
        ratio,
        label: "Medium confidence",
        tone: "warning",
        className: "bg-amber-500/15 text-amber-300 border-amber-500/30",
      };
    case "low":
      return {
        level,
        ratio,
        label: "Low confidence",
        tone: "danger",
        className: "bg-rose-500/15 text-rose-300 border-rose-500/30",
      };
    default:
      return {
        level: "unknown",
        ratio: null,
        label: "Unknown",
        tone: "muted",
        className: "bg-slate-500/15 text-slate-300 border-slate-500/30",
      };
  }
}

export function formatConfidence(
  value: number | null | undefined,
  options?: { decimals?: number; fallback?: string }
): string {
  const r = normalizeConfidence(value);
  if (r == null) return options?.fallback ?? "—";
  return formatPercent(r, { decimals: options?.decimals ?? 0 });
}

export function formatRetrievalScore(
  score: number | null | undefined,
  options?: { decimals?: number; asPercent?: boolean }
): string {
  if (score == null || Number.isNaN(score)) return "—";
  if (options?.asPercent) {
    const r = normalizeConfidence(score);
    return formatPercent(r, { decimals: options.decimals ?? 0 });
  }
  return formatScore(score, { decimals: options?.decimals ?? 3 });
}

export function severityRank(severity: string | null | undefined): number {
  switch (String(severity ?? "").toLowerCase()) {
    case "critical":
      return 5;
    case "high":
      return 4;
    case "medium":
      return 3;
    case "low":
      return 2;
    case "info":
      return 1;
    default:
      return 0;
  }
}

export function severityTone(
  severity: string | null | undefined
): ConfidenceInfo["tone"] {
  switch (String(severity ?? "").toLowerCase()) {
    case "critical":
    case "high":
      return "danger";
    case "medium":
      return "warning";
    case "low":
    case "info":
      return "muted";
    default:
      return "muted";
  }
}