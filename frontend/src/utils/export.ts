/**
 * Client-side export helpers (CSV, JSON, download).
 * Path: frontend/src/components/utils/export.ts
 */
import { formatDateTime } from "./dates";

function assertBrowser(): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("export helpers require a browser environment");
  }
}

export function downloadBlob(
  data: Blob | string,
  filename: string,
  mime = "application/octet-stream"
): void {
  assertBrowser();
  const blob =
    typeof data === "string" ? new Blob([data], { type: mime }) : data;
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}

export function downloadJson(
  value: unknown,
  filename = `export-${Date.now()}.json`,
  pretty = true
): void {
  const text = pretty
    ? JSON.stringify(value, null, 2)
    : JSON.stringify(value);
  downloadBlob(text, filename, "application/json;charset=utf-8");
}

function escapeCsvCell(value: unknown): string {
  if (value == null) return "";
  const s = String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function toCsv(
  rows: Array<Record<string, unknown>>,
  columns?: string[]
): string {
  if (!rows.length) {
    return columns?.length ? columns.join(",") + "\n" : "";
  }
  const cols =
    columns ??
    Array.from(
      rows.reduce((set, row) => {
        Object.keys(row).forEach((k) => set.add(k));
        return set;
      }, new Set<string>())
    );
  const lines = [cols.join(",")];
  for (const row of rows) {
    lines.push(cols.map((c) => escapeCsvCell(row[c])).join(","));
  }
  return lines.join("\n") + "\n";
}

export function downloadCsv(
  rows: Array<Record<string, unknown>>,
  filename = `export-${Date.now()}.csv`,
  columns?: string[]
): void {
  const csv = toCsv(rows, columns);
  downloadBlob("\uFEFF" + csv, filename, "text/csv;charset=utf-8");
}

export function downloadText(
  text: string,
  filename = `export-${Date.now()}.txt`
): void {
  downloadBlob(text, filename, "text/plain;charset=utf-8");
}

export function citationsToRows(
  citations: Array<{
    n?: number;
    documentId?: string;
    document_id?: string;
    filename?: string;
    page?: number;
    score?: number;
    excerpt?: string;
  }>
): Array<Record<string, unknown>> {
  return citations.map((c, i) => ({
    n: c.n ?? i + 1,
    document_id: c.documentId ?? c.document_id ?? "",
    filename: c.filename ?? "",
    page: c.page ?? "",
    score: c.score ?? "",
    excerpt: c.excerpt ?? "",
  }));
}

export function securityEventsToRows(
  events: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  return events.map((e) => ({
    id: e.id ?? "",
    timestamp: e.timestamp
      ? formatDateTime(e.timestamp as string | number)
      : "",
    threat_type: e.threat_type ?? "",
    severity: e.severity ?? "",
    document_id: e.document_id ?? "",
    filename: e.filename ?? "",
    detail: e.detail ?? e.message ?? "",
    detector: e.detector ?? "",
  }));
}

export function defaultExportName(prefix: string, ext: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `${prefix}-${stamp}.${ext.replace(/^\./, "")}`;
}