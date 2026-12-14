/**
 * Citation click-through preview — document meta + excerpt + actions.
 * Path: frontend/src/components/Chat/CitationPreview.tsx
 */
import React, { useEffect, useId, useState } from "react";
import { ExternalLink, FileText, Loader2, X } from "lucide-react";
import DocumentsService, { getApiErrorMessage } from "../services/documents";
import type { NormalizedCitation } from "../utils/citations";
import { formatRetrievalScore } from "../utils/citations";
import { truncate } from "../utils/formatters";

export interface CitationPreviewProps {
  citation: NormalizedCitation | null;
  open: boolean;
  onClose: () => void;
  /** Navigate to full document UI (parent route). */
  onOpenDocument?: (documentId: string) => void;
}

export function CitationPreview({
  citation,
  open,
  onClose,
  onOpenDocument,
}: CitationPreviewProps) {
  const titleId = useId();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<{
    filename?: string;
    status?: string;
    mime_type?: string;
    size_bytes?: number;
  } | null>(null);

  useEffect(() => {
    if (!open || !citation?.documentId) {
      setMeta(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const doc = await DocumentsService.getById(citation.documentId);
        if (cancelled) return;
        setMeta({
          filename: doc.filename ?? doc.title,
          status: doc.status,
          mime_type: doc.mime_type,
          size_bytes: doc.size_bytes,
        });
      } catch (err) {
        if (!cancelled) {
          setError(getApiErrorMessage(err));
          setMeta(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, citation?.documentId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !citation) return null;

  const title =
    meta?.filename || citation.title || citation.filename || "Source document";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center p-0 sm:p-4">
      <div
        className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="citation-preview"
        className="relative z-10 flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-2xl border border-slate-700 bg-slate-900 shadow-xl sm:rounded-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sky-400">
              <FileText className="h-4 w-4 shrink-0" />
              <span className="text-[11px] font-semibold uppercase tracking-wide">
                Citation [{citation.n}]
              </span>
            </div>
            <h2
              id={titleId}
              className="mt-1 truncate text-base font-semibold text-slate-100"
            >
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {citation.page != null ? `Page ${citation.page}` : "Page —"}
              {citation.score != null
                ? ` · Score ${formatRetrievalScore(citation.score)}`
                : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading document…
            </div>
          ) : null}
          {error ? (
            <p className="text-sm text-amber-200/90">
              Could not load document metadata: {error}
            </p>
          ) : null}
          {meta?.status ? (
            <p className="text-xs text-slate-500">
              Status: {meta.status}
              {meta.mime_type ? ` · ${meta.mime_type}` : ""}
            </p>
          ) : null}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Excerpt
            </div>
            <p className="mt-1 whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-sm text-slate-200">
              {citation.excerpt
                ? truncate(citation.excerpt, 1200)
                : "No excerpt available for this citation."}
            </p>
          </div>
        </div>

        <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-800 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
          >
            Close
          </button>
          {citation.documentId && onOpenDocument ? (
            <button
              type="button"
              data-testid="citation-open-document"
              onClick={() => {
                onOpenDocument(citation.documentId);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open document
            </button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}

export default CitationPreview;