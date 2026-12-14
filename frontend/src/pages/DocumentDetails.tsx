/**
 * Document details page — metadata, chunks, security, confirmable actions.
 * Path: frontend/src/components/pages/DocumentsDetails.tsx
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FileText,
  ArrowLeft,
  RefreshCw,
  Trash2,
  Download,
  FileDown,
  RotateCcw,
  Shield,
  Loader2,
  Copy,
  Check,
  AlertTriangle,
  Layers,
  Clock,
  Hash,
  Tag,
  Database,
  ChevronDown,
  ChevronUp,
  X,
} from "lucide-react";
import DocumentsService, {
  type DocumentRecord,
  type DocumentChunk,
  getApiErrorMessage,
} from "../services/documents";
import SecurityService from "../services/security";
import { StatusBadge } from "../Common/StatusBadge";
import { ErrorBanner } from "../Common/ErrorBanner";
import { LoadingBlock } from "../Common/LoadingBlock";
import { EmptyState } from "../Common/EmptyState";
import { PageTransition } from "../Common/PageTransition";
import {
  formatBytes,
  formatDateTime,
  formatRelative,
  formatInteger,
  truncate,
} from "../utils";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DocumentsDetailsPageProps {
  documentId: string;
  onBack?: () => void;
  onDeleted?: (id: string) => void;
}

type ConfirmKind = "delete" | "reindex" | null;

const BTN_BLUE =
  "inline-flex items-center gap-2 rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-sky-500 disabled:opacity-50";
const BTN_GHOST =
  "inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-200 hover:bg-slate-700 disabled:opacity-50";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function DocumentsDetailsPage({
  documentId,
  onBack,
  onDeleted,
}: DocumentsDetailsPageProps) {
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [chunksTotal, setChunksTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [chunksLoading, setChunksLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmKind>(null);
  const [showMeta, setShowMeta] = useState(true);
  const [showChunks, setShowChunks] = useState(true);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const record = await DocumentsService.get(documentId);
      setDoc(record);
    } catch (err) {
      setError(getApiErrorMessage(err));
      setDoc(null);
    } finally {
      setLoading(false);
    }
  }, [documentId]);

  const loadChunks = useCallback(async () => {
    setChunksLoading(true);
    try {
      const res = await DocumentsService.getChunks(documentId, {
        limit: 100,
        offset: 0,
      });
      setChunks(Array.isArray(res.chunks) ? res.chunks : []);
      setChunksTotal(
        typeof res.total === "number" ? res.total : res.chunks?.length ?? 0
      );
    } catch {
      setChunks([]);
      setChunksTotal(0);
    } finally {
      setChunksLoading(false);
    }
  }, [documentId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadChunks();
  }, [loadChunks]);

  const chunkCountDisplay = useMemo(() => {
    if (!doc) return "—";
    const n =
      doc.chunk_count ?? doc.chunks ?? doc.chunks_upserted ?? chunksTotal;
    return typeof n === "number" ? formatInteger(n) : "—";
  }, [doc, chunksTotal]);

  const copyId = async () => {
    if (!doc) return;
    try {
      await navigator.clipboard.writeText(doc.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  const runDelete = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    setConfirm(null);
    try {
      await DocumentsService.remove(documentId);
      setSuccess("Document deleted.");
      onDeleted?.(documentId);
      onBack?.();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const runReindex = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    setConfirm(null);
    try {
      await DocumentsService.reindex(documentId);
      setSuccess("Reindex requested.");
      await load();
      await loadChunks();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      await DocumentsService.download(documentId, {
        filename: doc?.filename,
      });
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadText = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const base =
        (doc?.filename || doc?.title || documentId).replace(/\.[^.]+$/, "") ||
        documentId;
      await DocumentsService.downloadRawText(documentId, {
        filename: `${base}.txt`,
      });
      setSuccess("Raw text download started.");
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const rescan = async () => {
    setBusy(true);
    setError(null);
    setScanNote(null);
    try {
      const res = await SecurityService.scanDocument(documentId);
      const flagged = res.flagged ?? res.is_flagged ?? false;
      setScanNote(
        `Scan complete · flagged=${String(flagged)} · severity=${res.severity} · risk=${res.risk_score}`
      );
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <LoadingBlock label="Loading document…" />
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-12">
        {error ? <ErrorBanner message={error} /> : null}
        <EmptyState
          title="Document not found"
          description="It may have been deleted or the id is invalid."
          action={
            onBack ? (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 text-sm text-sky-400 hover:text-sky-300"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to library
              </button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const contentType =
    doc.content_type ||
    (typeof doc.mime_type === "string" ? doc.mime_type : undefined) ||
    "—";

  const metaRows: Array<[string, React.ReactNode]> = [
    [
      "ID",
      <span className="inline-flex items-center gap-2" key="id">
        <code className="text-xs text-slate-300">{doc.id}</code>
        <button
          type="button"
          onClick={() => void copyId()}
          className="text-slate-500 hover:text-slate-300"
          title="Copy id"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      </span>,
    ],
    ["Status", <StatusBadge key="status" status={String(doc.status)} />],
    ["Size", formatBytes(doc.size_bytes)],
    ["Chunks", chunkCountDisplay],
    [
      "Security scan",
      doc.security_scan_passed == null ? (
        "—"
      ) : doc.security_scan_passed ? (
        <span className="text-emerald-300">Passed</span>
      ) : (
        <span className="inline-flex items-center gap-1 text-rose-300">
          <AlertTriangle className="h-3.5 w-3.5" />
          Failed / flagged
        </span>
      ),
    ],
    ["Content type", contentType],
    [
      "Created",
      formatDateTime(doc.created_at) ||
        formatRelative(
          doc.uploaded_at != null ? String(doc.uploaded_at) : undefined
        ),
    ],
    [
      "Updated",
      formatRelative(doc.updated_at ?? doc.created_at ?? doc.uploaded_at),
    ],
    ["Uploaded by", doc.uploaded_by || "—"],
    ["Checksum", doc.checksum ? truncate(doc.checksum, 24) : "—"],
    ["Pages", doc.page_count != null ? formatInteger(doc.page_count) : "—"],
    ["Collection", doc.collection != null ? String(doc.collection) : "—"],
  ];

  return (
    <PageTransition transitionKey={`doc-details-${documentId}`}>
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 transition-theme sm:px-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                className="mb-3 inline-flex items-center gap-1 text-sm text-slate-400 hover:text-slate-200"
              >
                <ArrowLeft className="h-4 w-4" />
                Library
              </button>
            ) : null}
            <h1 className="flex items-start gap-2 text-xl font-bold text-slate-100">
              <FileText className="mt-0.5 h-6 w-6 shrink-0 text-sky-400" />
              <span className="break-all">
                {doc.title || doc.filename || doc.id}
              </span>
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <Hash className="h-3.5 w-3.5" />
              {truncate(doc.document_id || doc.id, 64)}
              {doc.filename && doc.title ? (
                <span className="text-slate-600">· {doc.filename}</span>
              ) : null}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void download()}
              className={BTN_BLUE}
              title="Download original file"
            >
              <Download className="h-4 w-4" />
              Download file
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void downloadText()}
              className={BTN_BLUE}
              title="Download assembled plain text from indexed chunks"
            >
              <FileDown className="h-4 w-4" />
              Download text
            </button>
            <button
              type="button"
              onClick={() => {
                void load();
                void loadChunks();
              }}
              disabled={busy}
              className={BTN_GHOST}
            >
              <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {error ? (
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        ) : null}
        {success ? (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
            {success}
          </div>
        ) : null}
        {scanNote ? (
          <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-100">
            {scanNote}
          </div>
        ) : null}
        {doc.error_message ? (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{doc.error_message}</span>
          </div>
        ) : null}

        {/* Confirm dialogs */}
        {confirm ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-xl">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-semibold text-slate-100">
                  {confirm === "delete"
                    ? "Delete document?"
                    : "Reindex document?"}
                </h2>
                <button
                  type="button"
                  onClick={() => setConfirm(null)}
                  className="text-slate-500 hover:text-slate-300"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <p className="mt-2 text-sm text-slate-400">
                {confirm === "delete"
                  ? "This permanently removes the document and its vector chunks. This cannot be undone."
                  : "Reindexing re-runs extraction, chunking, and embedding. Existing vectors may be replaced."}
              </p>
              <p className="mt-2 truncate text-xs text-slate-500">
                {doc.filename || doc.id}
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirm(null)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void (confirm === "delete" ? runDelete() : runReindex())
                  }
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-white disabled:opacity-50 ${
                    confirm === "delete"
                      ? "bg-rose-600 hover:bg-rose-500"
                      : "bg-sky-600 hover:bg-sky-500"
                  }`}
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : confirm === "delete" ? (
                    <Trash2 className="h-4 w-4" />
                  ) : (
                    <RotateCcw className="h-4 w-4" />
                  )}
                  {confirm === "delete" ? "Delete" : "Reindex"}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Quick stats */}
        <div className="grid gap-3 sm:grid-cols-3">
          <MiniStat
            icon={<Database className="h-4 w-4" />}
            label="Status"
            value={<StatusBadge status={String(doc.status)} />}
          />
          <MiniStat
            icon={<Layers className="h-4 w-4 text-sky-400" />}
            label="Chunks"
            value={chunkCountDisplay}
          />
          <MiniStat
            icon={<Clock className="h-4 w-4" />}
            label="Updated"
            value={formatRelative(
              doc.updated_at ?? doc.created_at ?? doc.uploaded_at
            )}
          />
        </div>

        {/* Snippet */}
        {(doc.text_snippet || doc.excerpt) && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
            <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              Preview
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              {String(doc.text_snippet || doc.excerpt)}
            </p>
          </section>
        )}

        {/* Tags */}
        {doc.tags?.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <Tag className="h-4 w-4 text-slate-500" />
            {doc.tags.map((t) => (
              <span
                key={t}
                className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-xs text-slate-300"
              >
                {t}
              </span>
            ))}
          </div>
        ) : null}

        {/* Metadata panel */}
        <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/50">
          <button
            type="button"
            onClick={() => setShowMeta((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left"
          >
            <h2 className="text-sm font-semibold text-slate-200">Metadata</h2>
            {showMeta ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>
          {showMeta ? (
            <dl className="divide-y divide-slate-800 border-t border-slate-800">
              {metaRows.map(([label, value]) => (
                <div
                  key={label}
                  className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    {label}
                  </dt>
                  <dd className="text-sm text-slate-200">{value}</dd>
                </div>
              ))}
              {doc.metadata && Object.keys(doc.metadata).length > 0 ? (
                <div className="px-4 py-3">
                  <dt className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                    Extra metadata
                  </dt>
                  <dd>
                    <pre className="max-h-48 overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-400">
                      {JSON.stringify(doc.metadata, null, 2)}
                    </pre>
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </section>

        {/* Chunks */}
        <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/50">
          <button
            type="button"
            onClick={() => setShowChunks((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left"
          >
            <h2 className="text-sm font-semibold text-slate-200">
              Chunks
              <span className="ml-2 rounded-full bg-slate-800 px-2 py-0.5 text-xs font-normal text-slate-400">
                {chunksTotal || chunks.length}
              </span>
            </h2>
            {showChunks ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>
          {showChunks ? (
            <div className="border-t border-slate-800">
              {chunksLoading ? (
                <div className="p-6">
                  <LoadingBlock label="Loading chunks…" />
                </div>
              ) : !chunks.length ? (
                <div className="p-6">
                  <EmptyState
                    title="No chunks"
                    description="This document has no indexed chunks yet, or the chunks API is unavailable."
                  />
                </div>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {chunks.map((c, i) => {
                    const text = c.text || c.content || "";
                    const idx = c.index ?? i;
                    return (
                      <li
                        key={c.id || `${documentId}-${idx}`}
                        className="px-4 py-3"
                      >
                        <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-medium text-slate-400">
                            #{idx}
                          </span>
                          {c.page != null ? <span>page {c.page}</span> : null}
                          {c.token_count != null ? (
                            <span>{c.token_count} tokens</span>
                          ) : null}
                        </div>
                        <p className="text-sm leading-relaxed text-slate-300">
                          {truncate(text, 400) || (
                            <span className="italic text-slate-600">
                              Empty chunk
                            </span>
                          )}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </section>

        {/* Actions */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void download()}
            className={BTN_BLUE}
          >
            <Download className="h-4 w-4" />
            Download file
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void downloadText()}
            className={BTN_BLUE}
            title="Download assembled plain text from indexed chunks"
          >
            <FileDown className="h-4 w-4" />
            Download text
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirm("reindex")}
            className={BTN_GHOST + " text-sky-300"}
          >
            <RotateCcw className="h-4 w-4" />
            Reindex
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void rescan()}
            className={BTN_GHOST + " text-amber-300"}
          >
            <Shield className="h-4 w-4" />
            Security rescan
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirm("delete")}
            className="inline-flex items-center gap-2 rounded-lg bg-rose-600/90 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {busy && confirm === "delete" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
            Delete
          </button>
        </div>
      </div>
    </PageTransition>
  );
}

function MiniStat({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-slate-500">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-sm font-medium text-slate-100">{value}</div>
    </div>
  );
}

export default DocumentsDetailsPage;