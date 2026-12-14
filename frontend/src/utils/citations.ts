/**
 * RAG citation helpers — enterprise production-ready.
 * Path: frontend/src/components/utils/citations.ts
 */

import { formatScore, truncate, filenameFromPath } from "./formatters";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CitationLike {
  n?: number;
  document_id?: string;
  doc_id?: string;
  id?: string;
  chunk_id?: string;
  chunkId?: string;
  title?: string;
  filename?: string;
  file_name?: string;
  source_file?: string;
  source?: string;
  path?: string;
  page?: number;
  page_number?: number;
  score?: number;
  similarity?: number;
  relevance?: number;
  excerpt?: string;
  text?: string;
  content?: string;
  snippet?: string;
  start_offset?: number;
  end_offset?: number;
  metadata?: Record<string, unknown>;
}

export interface NormalizedCitation {
  n: number;
  documentId: string;
  chunkId?: string;
  title?: string;
  filename: string;
  page?: number;
  score?: number;
  excerpt: string;
  label: string;
  startOffset?: number;
  endOffset?: number;
  metadata?: Record<string, unknown>;
}

export interface CitationRenderOptions {
  excerptMax?: number;
  showScore?: boolean;
  showPage?: boolean;
  scoreDecimals?: number;
  markerStyle?: "bracket" | "paren" | "sup";
}

export interface CitationLink {
  n: number;
  documentId: string;
  chunkId?: string;
  page?: number;
  href?: string;
}

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

function firstString(...values: Array<unknown>): string | undefined {
  for (const v of values) {
    if (v == null) continue;
    const s = String(v).trim();
    if (s) return s;
  }
  return undefined;
}

function firstNumber(...values: Array<unknown>): number | undefined {
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return undefined;
}

export function formatRetrievalScore(
  score: number | null | undefined,
  decimals = 2
): string {
  return formatScore(score, { decimals });
}

export function normalizeCitation(
  raw: CitationLike,
  index = 0
): NormalizedCitation {
  const documentId =
    firstString(raw.document_id, raw.doc_id, raw.id) ?? "";

  const filenameRaw =
    firstString(
      raw.filename,
      raw.file_name,
      raw.source_file,
      raw.source,
      raw.path
    ) ?? (documentId ? documentId.slice(0, 8) : "source");

  const score = firstNumber(raw.score, raw.similarity, raw.relevance);
  const excerpt = firstString(raw.excerpt, raw.text, raw.content, raw.snippet) ?? "";
  const n = typeof raw.n === "number" && Number.isFinite(raw.n) ? raw.n : index + 1;
  const page = firstNumber(raw.page, raw.page_number);
  const chunkId = firstString(raw.chunk_id, raw.chunkId);
  const title = firstString(raw.title);
  const filename = filenameFromPath(filenameRaw);

  const labelParts = [filename];
  if (page != null) labelParts.push(`p.${page}`);
  if (score != null) labelParts.push(formatRetrievalScore(score));

  return {
    n,
    documentId,
    chunkId,
    title,
    filename,
    page,
    score,
    excerpt: excerpt.trim(),
    label: labelParts.filter(Boolean).join(" · "),
    startOffset:
      typeof raw.start_offset === "number" ? raw.start_offset : undefined,
    endOffset: typeof raw.end_offset === "number" ? raw.end_offset : undefined,
    metadata: raw.metadata,
  };
}

export function normalizeCitations(
  raw: CitationLike[] | null | undefined
): NormalizedCitation[] {
  if (!Array.isArray(raw) || !raw.length) return [];
  return raw.map((c, i) => normalizeCitation(c, i));
}
// ---------------------------------------------------------------------------
// Dedup / sort / filter
// ---------------------------------------------------------------------------

export function citationKey(c: NormalizedCitation): string {
  if (c.chunkId) return `${c.documentId}::${c.chunkId}`;
  return `${c.documentId}::${c.page ?? ""}::${c.excerpt.slice(0, 48)}`;
}

export function dedupeCitations(
  citations: NormalizedCitation[]
): NormalizedCitation[] {
  const seen = new Set<string>();
  const out: NormalizedCitation[] = [];
  for (const c of citations) {
    const key = citationKey(c);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out.map((c, i) => ({ ...c, n: i + 1 }));
}

export function sortCitationsByScore(
  citations: NormalizedCitation[],
  direction: "desc" | "asc" = "desc"
): NormalizedCitation[] {
  const mul = direction === "desc" ? -1 : 1;
  return [...citations]
    .sort((a, b) => {
      const sa = a.score ?? -Infinity;
      const sb = b.score ?? -Infinity;
      if (sa === sb) return a.n - b.n;
      return (sa - sb) * mul;
    })
    .map((c, i) => ({ ...c, n: i + 1 }));
}

export function sortCitationsByDocument(
  citations: NormalizedCitation[]
): NormalizedCitation[] {
  return [...citations]
    .sort((a, b) => {
      const fa = a.filename.localeCompare(b.filename);
      if (fa !== 0) return fa;
      const pa = a.page ?? 0;
      const pb = b.page ?? 0;
      if (pa !== pb) return pa - pb;
      return a.n - b.n;
    })
    .map((c, i) => ({ ...c, n: i + 1 }));
}

export function filterCitationsByMinScore(
  citations: NormalizedCitation[],
  minScore: number
): NormalizedCitation[] {
  return citations
    .filter((c) => (c.score ?? 0) >= minScore)
    .map((c, i) => ({ ...c, n: i + 1 }));
}

export function topCitations(
  citations: NormalizedCitation[],
  limit: number
): NormalizedCitation[] {
  if (limit <= 0) return [];
  return sortCitationsByScore(citations, "desc")
    .slice(0, limit)
    .map((c, i) => ({ ...c, n: i + 1 }));
}

// ---------------------------------------------------------------------------
// Markers & answer injection
// ---------------------------------------------------------------------------

export function citationMarker(
  n: number,
  style: CitationRenderOptions["markerStyle"] = "bracket"
): string {
  switch (style) {
    case "paren":
      return `(${n})`;
    case "sup":
      return `⁽${n}⁾`;
    case "bracket":
    default:
      return `[${n}]`;
  }
}

export function hasCitationMarkers(answer: string): boolean {
  return /\[\d+\]|\(\d+\)/.test(answer);
}

export function injectCitationMarkers(
  answer: string,
  citations: NormalizedCitation[],
  options?: { style?: CitationRenderOptions["markerStyle"]; force?: boolean }
): string {
  if (!citations.length) return answer;
  if (!options?.force && hasCitationMarkers(answer)) return answer;
  const style = options?.style ?? "bracket";
  const markers = citations.map((c) => citationMarker(c.n, style)).join("");
  return `${answer.trim()} ${markers}`.trim();
}

/**
 * Replace loose trailing markers or append a compact marker list.
 */
export function appendCitationMarkers(
  answer: string,
  citations: NormalizedCitation[],
  style: CitationRenderOptions["markerStyle"] = "bracket"
): string {
  if (!citations.length) return answer;
  const markers = citations.map((c) => citationMarker(c.n, style)).join(" ");
  return `${answer.trim()} ${markers}`.trim();
}
// ---------------------------------------------------------------------------
// Footnotes / display strings
// ---------------------------------------------------------------------------

export function formatCitationLine(
  c: NormalizedCitation,
  options?: CitationRenderOptions
): string {
  const max = options?.excerptMax ?? 160;
  const showScore = options?.showScore ?? true;
  const showPage = options?.showPage ?? true;

  const parts: string[] = [filenameFromPath(c.filename)];
  if (showPage && c.page != null) parts.push(`p.${c.page}`);
  if (showScore && c.score != null) {
    parts.push(formatRetrievalScore(c.score, options?.scoreDecimals ?? 2));
  }
  if (c.title) parts.unshift(c.title);

  const head = `${citationMarker(c.n, options?.markerStyle)} ${parts.join(" · ")}`;
  const body = c.excerpt ? ` — ${truncate(c.excerpt, max)}` : "";
  return `${head}${body}`;
}

export function formatCitationFootnotes(
  citations: NormalizedCitation[],
  options?: CitationRenderOptions
): string {
  return citations.map((c) => formatCitationLine(c, options)).join("\n");
}

export function formatCitationFootnotesHtml(
  citations: NormalizedCitation[],
  options?: CitationRenderOptions
): string {
  const max = options?.excerptMax ?? 160;
  return citations
    .map((c) => {
      const label = escapeHtml(c.label);
      const excerpt = c.excerpt
        ? ` <span class="citation-excerpt">${escapeHtml(
            truncate(c.excerpt, max)
          )}</span>`
        : "";
      return `<li id="cite-${c.n}" class="citation-item"><sup>${c.n}</sup> ${label}${excerpt}</li>`;
    })
    .join("");
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------------------
// Grouping / linking
// ---------------------------------------------------------------------------

export function groupCitationsByDocument(
  citations: NormalizedCitation[]
): Map<string, NormalizedCitation[]> {
  const map = new Map<string, NormalizedCitation[]>();
  for (const c of citations) {
    const key = c.documentId || c.filename;
    const list = map.get(key) ?? [];
    list.push(c);
    map.set(key, list);
  }
  return map;
}

export function groupCitationsByFilename(
  citations: NormalizedCitation[]
): Map<string, NormalizedCitation[]> {
  const map = new Map<string, NormalizedCitation[]>();
  for (const c of citations) {
    const key = c.filename || c.documentId || "unknown";
    const list = map.get(key) ?? [];
    list.push(c);
    map.set(key, list);
  }
  return map;
}

export function citationsToLinks(
  citations: NormalizedCitation[],
  buildHref?: (c: NormalizedCitation) => string | undefined
): CitationLink[] {
  return citations.map((c) => ({
    n: c.n,
    documentId: c.documentId,
    chunkId: c.chunkId,
    page: c.page,
    href: buildHref?.(c),
  }));
}
// ---------------------------------------------------------------------------
// Pipeline helper
// ---------------------------------------------------------------------------

export interface ProcessCitationsOptions extends CitationRenderOptions {
  dedupe?: boolean;
  minScore?: number;
  limit?: number;
  sortBy?: "score" | "document" | "input";
}

/**
 * Normalize → filter → sort → dedupe → renumber in one pass.
 */
export function processCitations(
  raw: CitationLike[] | null | undefined,
  options: ProcessCitationsOptions = {}
): NormalizedCitation[] {
  let list = normalizeCitations(raw);

  if (options.minScore != null) {
    list = filterCitationsByMinScore(list, options.minScore);
  }

  if (options.sortBy === "score") {
    list = sortCitationsByScore(list, "desc");
  } else if (options.sortBy === "document") {
    list = sortCitationsByDocument(list);
  }

  if (options.dedupe !== false) {
    list = dedupeCitations(list);
  }

  if (options.limit != null && options.limit > 0) {
    list = list.slice(0, options.limit).map((c, i) => ({ ...c, n: i + 1 }));
  }

  return list;
}

export default {
  normalizeCitation,
  normalizeCitations,
  dedupeCitations,
  sortCitationsByScore,
  sortCitationsByDocument,
  filterCitationsByMinScore,
  topCitations,
  citationMarker,
  injectCitationMarkers,
  formatCitationFootnotes,
  groupCitationsByDocument,
  processCitations,
};