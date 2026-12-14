/**
 * Documents page — enterprise library: metrics, upload, search, bulk, preview.
 * Path: frontend/src/components/pages/Documents.tsx
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FileText,
  RefreshCw,
  Search,
  Trash2,
  RotateCcw,
  Download,
  FileDown,
  Upload,
  Filter,
  Shield,
  CheckSquare,
  Square,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Loader2,
  X,
  AlertTriangle,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Activity,
  Database,
  Eye,
  PanelRightClose,
} from "lucide-react";
import DocumentsService, {
  type DocumentRecord,
  getApiErrorMessage,
} from "../services/documents";
import UploadsService from "../services/uploads";
import { StatusBadge } from "../Common/StatusBadge";
import { EmptyState } from "../Common/EmptyState";
import { LoadingBlock } from "../Common/LoadingBlock";
import { ErrorBanner } from "../Common/ErrorBanner";
import { PageTransition } from "../Common/PageTransition";
import {
  formatBytes,
  formatRelative,
  formatInteger,
  formatDateTime,
  truncate,
} from "../utils";
import { downloadCsv, defaultExportName } from "../utils/export";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DocumentsPageProps {
  showUpload?: boolean;
  onOpenDocument?: (id: string) => void;
  selectedDocumentId?: string | null;
}

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "All statuses" },
  { value: "indexed", label: "Indexed" },
  { value: "processing", label: "Processing" },
  { value: "pending", label: "Pending" },
  { value: "scanning", label: "Scanning" },
  { value: "failed", label: "Failed" },
  { value: "quarantined", label: "Quarantined" },
];

const BTN_BLUE =
  "inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white shadow-sm hover:bg-sky-500 disabled:opacity-50";
const BTN_BLUE_LG =
  "inline-flex items-center gap-2 rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-sky-500 disabled:opacity-50";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function DocumentsPage({
  showUpload = true,
  onOpenDocument,
  selectedDocumentId = null,
}: DocumentsPageProps) {
  const [items, setItems] = useState<DocumentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [q, setQ] = useState("");
  const [qDraft, setQDraft] = useState("");
  const [status, setStatus] = useState("");
  const [securityOnly, setSecurityOnly] = useState<"all" | "passed" | "failed">(
    "all"
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(showUpload);
  const [dragOver, setDragOver] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);

  // Preview pane
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewUrlLoading, setPreviewUrlLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const security_passed =
        securityOnly === "passed"
          ? true
                    : securityOnly === "failed"
            ? false
            : undefined;

      const offset = page * pageSize;
      const res = await DocumentsService.list({
        q: q.trim() || undefined,
        status: status || undefined,
        security_passed,
        limit: pageSize,
        offset,
      });

      let list: DocumentRecord[] = Array.isArray(res.items)
        ? res.items
        : Array.isArray(res.documents)
          ? res.documents
          : [];

      // Client-side search fallback if API ignored q
      const query = q.trim().toLowerCase();
      if (query) {
        const filtered = list.filter((d) => {
          const hay = [
            d.id,
            d.filename,
            d.title,
            d.text_snippet,
            d.excerpt,
            d.content_type,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return hay.includes(query);
        });
        // Only apply client filter when server returned a full page that still matches poorly
        if (filtered.length < list.length) {
          list = filtered;
        }
      }

      const apiTotal =
        typeof res.total === "number" ? res.total : undefined;
      setItems(list);
      setTotal(
        apiTotal != null
          ? apiTotal
          : query
            ? list.length + offset
            : list.length < pageSize
              ? offset + list.length
              : offset + list.length + 1 // unknown next page
      );
      setSelected((prev) => {
        const ids = new Set(list.map((d) => d.id));
        return new Set([...prev].filter((id) => ids.has(id)));
      });
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [q, status, securityOnly, page, pageSize]);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep page in range when total shrinks
  useEffect(() => {
    const maxPage = Math.max(0, Math.ceil(Math.max(total, 1) / pageSize) - 1);
    if (page > maxPage) setPage(maxPage);
  }, [total, pageSize, page]);

  // Sync external selection into preview
  useEffect(() => {
    if (selectedDocumentId) {
      setPreviewId(selectedDocumentId);
    }
  }, [selectedDocumentId]);

  // Load preview document when previewId changes (same detail fetch as main details page)
  useEffect(() => {
    if (!previewId) {
      setPreviewDoc(null);
      setPreviewError(null);
      setPreviewUrl(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    // Instant paint from list row if present
    const fromList = items.find((d) => d.id === previewId);
    if (fromList) setPreviewDoc(fromList);

    void (async () => {
      try {
        const record = await DocumentsService.get(previewId);
        if (!cancelled) {
          setPreviewDoc(record);
          setPreviewError(null);
        }
      } catch (err) {
        if (!cancelled) {
          if (!fromList) setPreviewDoc(null);
          setPreviewError(getApiErrorMessage(err));
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run on id change
  }, [previewId]);
    const stats = useMemo(() => {
    const byStatus: Record<string, number> = {};
    let passed = 0;
    let failed = 0;
    let quarantined = 0;
    let indexed = 0;
    let processing = 0;
    let bytes = 0;
    let chunks = 0;

    for (const d of items) {
      const s = String(d.status || "unknown").toLowerCase();
      byStatus[s] = (byStatus[s] || 0) + 1;
      if (s === "indexed" || s === "completed") indexed += 1;
      if (s === "processing" || s === "pending" || s === "scanning") {
        processing += 1;
      }
      if (s === "quarantined") quarantined += 1;
      if (d.security_scan_passed === true) passed += 1;
      if (d.security_scan_passed === false) failed += 1;
      bytes += typeof d.size_bytes === "number" ? d.size_bytes : 0;
      const c = d.chunk_count ?? d.chunks ?? d.chunks_upserted;
      chunks += typeof c === "number" ? c : 0;
    }

    const scanned = passed + failed;
    const compliance =
      scanned > 0 ? Math.round((passed / scanned) * 100) : items.length ? 100 : 0;

    return {
      byStatus,
      passed,
      failed,
      quarantined,
      indexed,
      processing,
      bytes,
      chunks,
      compliance,
      total: total || items.length,
    };
  }, [items, total]);

  const metrics = useMemo(
    () => [
      {
        title: "Documents",
        value: formatInteger(stats.total),
        icon: <FileText className="h-4 w-4 text-sky-400" />,
        hint: `${stats.indexed} indexed`,
      },
      {
        title: "Threats / failed scans",
        value: formatInteger(stats.failed),
        icon: <ShieldAlert className="h-4 w-4 text-rose-400" />,
        hint: `${stats.passed} passed`,
      },
      {
        title: "Quarantined",
        value: formatInteger(stats.quarantined),
        icon: <Shield className="h-4 w-4 text-amber-400" />,
        hint: `${stats.processing} in pipeline`,
      },
      {
        title: "Compliance score",
        value: `${stats.compliance}%`,
        icon: <ShieldCheck className="h-4 w-4 text-emerald-400" />,
        hint: "scan pass rate in view",
      },
    ],
    [stats]
  );

  const allSelected = useMemo(
    () => items.length > 0 && selected.size === items.length,
    [items, selected]
  );

  const selectedIds = useMemo(() => [...selected], [selected]);

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(items.map((d) => d.id)));
  };

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isPdfDocument = (doc: DocumentRecord | null | undefined): boolean => {
    if (!doc) return false;
    const ct = String(doc.content_type || doc.mime_type || "").toLowerCase();
    if (ct.includes("pdf")) return true;
    const name = String(doc.filename || doc.title || "").toLowerCase();
    return name.endsWith(".pdf");
  };

  // Load signed URL for in-pane PDF preview
  useEffect(() => {
    if (!previewDoc?.id || !isPdfDocument(previewDoc)) {
      setPreviewUrl(null);
      setPreviewUrlLoading(false);
      return;
    }
    let cancelled = false;
    setPreviewUrlLoading(true);
    void (async () => {
      try {
        const { url } = await DocumentsService.getDownloadUrl(previewDoc.id);
        if (!cancelled) setPreviewUrl(url || null);
      } catch {
        if (!cancelled) setPreviewUrl(null);
      } finally {
        if (!cancelled) setPreviewUrlLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [previewDoc]);

  const openPreview = (id: string) => {
    setPreviewId(id);
  };

  const closePreview = () => {
    setPreviewId(null);
    setPreviewDoc(null);
    setPreviewError(null);
    setPreviewUrl(null);
    setPreviewUrlLoading(false);
  };

  const applySearch = () => {
    const next = qDraft.trim();
    setPage(0);
    setQ(next);
  };

  const clearFilters = () => {
    setQ("");
    setQDraft("");
    setStatus("");
    setSecurityOnly("all");
    setPage(0);
  };

  const totalPages = Math.max(1, Math.ceil(Math.max(total, 1) / pageSize));
  const canPrev = page > 0;
  const canNext = (page + 1) * pageSize < total || items.length >= pageSize;

  const removeOne = async (id: string) => {
    if (!confirm("Delete this document permanently?")) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await DocumentsService.remove(id);
      setSuccess("Document deleted.");
      if (previewId === id) closePreview();
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const bulkDelete = async () => {
    const ids = selectedIds;
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} document(s)?`)) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
            const res = await DocumentsService.bulkDelete(ids);
      const failedN = res.failed?.length ?? 0;
      setSuccess(
        `Deleted ${res.deleted}${failedN ? ` · ${failedN} failed` : ""}`
      );
      if (failedN && res.failed) {
        setError(
          res.failed
            .slice(0, 3)
            .map((f) => `${f.id}: ${f.reason}`)
            .join(" · ")
        );
      }
      if (previewId && ids.includes(previewId)) closePreview();
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const bulkReindex = async () => {
    const ids = selectedIds;
    if (!ids.length) return;
    if (!confirm(`Reindex ${ids.length} document(s)?`)) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await DocumentsService.bulkReindex(ids);
      const failedN = res.failed?.length ?? 0;
      setSuccess(
        `Reindex requested for ${res.reindexed}${
          failedN ? ` · ${failedN} failed` : ""
        }`
      );
      if (failedN && res.failed) {
        setError(
          res.failed
            .slice(0, 3)
            .map((f) => `${f.id}: ${f.reason}`)
            .join(" · ")
        );
      }
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reindexOne = async (id: string) => {
    if (!confirm("Reindex this document?")) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await DocumentsService.reindex(id);
      setSuccess("Reindex requested.");
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadOne = async (doc: DocumentRecord) => {
    setBusy(true);
    setError(null);
    try {
      await DocumentsService.download(doc.id, { filename: doc.filename });
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadTextOne = async (doc: DocumentRecord) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const base = (doc.filename || doc.title || doc.id).replace(/\.[^.]+$/, "");
      await DocumentsService.downloadRawText(doc.id, {
        filename: `${base || doc.id}.txt`,
      });
      setSuccess("Text download started.");
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const rows = items.map((d) => ({
      id: d.id,
      filename: d.filename,
      status: d.status,
      size_bytes: d.size_bytes ?? "",
      chunks: d.chunk_count ?? d.chunks ?? d.chunks_upserted ?? "",
      security_scan_passed: d.security_scan_passed ?? "",
      created_at: d.created_at ?? "",
      uploaded_by: d.uploaded_by ?? "",
    }));
    downloadCsv(rows, defaultExportName("documents"));
  };

  const handleFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    setUploadProgress(`Uploading 0 / ${list.length}…`);
    let ok = 0;
    const errors: string[] = [];
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      setUploadProgress(`Uploading ${i + 1} / ${list.length}: ${file.name}`);
      try {
        await UploadsService.upload(file);
        ok += 1;
      } catch (err) {
        errors.push(`${file.name}: ${getApiErrorMessage(err)}`);
      }
    }
    setUploadProgress(null);
    setBusy(false);
    if (ok) setSuccess(`Uploaded ${ok} file(s).`);
    if (errors.length) setError(errors.slice(0, 3).join(" · "));
    await load();
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files?.length) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const previewOpen = Boolean(previewId);

  return (
    <PageTransition transitionKey="documents-library">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 transition-theme sm:px-6">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-100">
              <FileText className="h-7 w-7 text-sky-400" />
              Documents
            </h1>
            <p className="text-sm text-slate-400">
              Browse, search, upload, reindex, preview, and manage your library.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void load()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-200 transition-ui hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading || busy ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setUploadOpen((o) => !o)}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-semibold text-white transition-ui hover:bg-sky-500"
            >
              <Upload className="h-4 w-4" />
                            {uploadOpen ? "Hide upload" : "Upload"}
            </button>
          </div>
        </header>

        {/* Primary metrics */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {metrics.map((m) => (
            <MetricCard
              key={m.title}
              title={m.title}
              value={m.value}
              icon={m.icon}
              hint={m.hint}
            />
          ))}
        </div>

        {/* Secondary stats
            1. Total size — sum of size_bytes in current result set
            2. Chunks — sum of chunk_count / chunks / chunks_upserted
            3. Security — passed vs failed scan counts
            4. Pipeline — processing + pending + scanning count
        */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total size"
            value={formatBytes(stats.bytes)}
            icon={<Database className="h-4 w-4" />}
          />
          <StatCard
            label="Chunks"
            value={formatInteger(stats.chunks)}
            icon={<Layers className="h-4 w-4 text-sky-400" />}
          />
          <StatCard
            label="Security"
            value={`${stats.passed} pass · ${stats.failed} fail`}
            icon={<Shield className="h-4 w-4 text-amber-400" />}
          />
          <StatCard
            label="Pipeline"
            value={`${stats.processing} active`}
            icon={<Activity className="h-4 w-4 text-emerald-400" />}
          />
        </div>

        {error ? (
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        ) : null}
        {success ? (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
            {success}
          </div>
        ) : null}
        {uploadProgress ? (
          <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-100">
            <Loader2 className="h-4 w-4 animate-spin" />
            {uploadProgress}
          </div>
        ) : null}

        {/* Upload zone */}
        {uploadOpen ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={`rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-theme ${
              dragOver
                ? "border-sky-400 bg-sky-500/10"
                : "border-slate-700 bg-slate-900/40"
            }`}
          >
            <Upload className="mx-auto h-8 w-8 text-slate-500" />
            <p className="mt-2 text-sm text-slate-300">
              Drag & drop files here, or{" "}
              <label className="cursor-pointer font-medium text-sky-400 hover:text-sky-300">
                browse
                <input
                  type="file"
                  multiple
                  className="hidden"
                  disabled={busy}
                  onChange={(e) => {
                    if (e.target.files) void handleFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              PDF, DOCX, TXT, MD, CSV, JSON, XLSX · max per env
            </p>
          </div>
        ) : null}

        {/* Search bar (primary) */}
        <div className="sticky top-0 z-10 rounded-2xl border border-sky-500/20 bg-slate-950/95 p-3 shadow-lg backdrop-blur">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              applySearch();
            }}
          >
            <div className="relative min-w-[16rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sky-400" />
              <input
                value={qDraft}
                onChange={(e) => setQDraft(e.target.value)}
                placeholder="Search documents by filename, title, id, or snippet…"
                aria-label="Search documents"
                className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 pl-10 pr-3 text-sm text-slate-100 outline-none ring-sky-500/30 placeholder:text-slate-500 focus:border-sky-500 focus:ring-2"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-500"
            >
              <Search className="h-4 w-4" />
              Search
            </button>
            {q ? (
              <button
                type="button"
                onClick={() => {
                  setQ("");
                  setQDraft("");
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 px-3 py-2.5 text-sm text-slate-300 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
                Clear search
              </button>
            ) : null}
          </form>
          {q ? (
            <p className="mt-2 text-xs text-slate-500">
              Showing results for{" "}
              <span className="font-medium text-sky-300">&quot;{q}&quot;</span>
            </p>
          ) : null}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-3">
          <label className="inline-flex items-center gap-1.5 text-sm text-slate-400">
            <Filter className="h-4 w-4" />
            <select
              value={status}
              onChange={(e) => {
                setPage(0);
                setStatus(e.target.value);
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-sm text-slate-200 outline-none focus:border-sky-500"
            >
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value || "all"} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <select
            value={securityOnly}
            onChange={(e) => {
              setPage(0);
              setSecurityOnly(e.target.value as "all" | "passed" | "failed");
            }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-sm text-slate-200 outline-none focus:border-sky-500"
          >
            <option value="all">Security: all</option>
            <option value="passed">Security: passed</option>
            <option value="failed">Security: failed</option>
          </select>
          {(q || status || securityOnly !== "all") && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        {/* Bulk bar */}
        {selected.size > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
            <span className="font-medium">{selected.size} selected</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void bulkReindex()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-slate-100 hover:bg-slate-700 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reindex
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void bulkDelete()}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600/90 px-2.5 py-1 text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="text-xs text-amber-200/80 hover:text-white"
            >
              Clear selection
            </button>
                      </div>
        ) : null}

        {/* Library + preview split */}
        <div
          className={`grid gap-4 ${
            previewOpen ? "lg:grid-cols-[1fr_minmax(280px,380px)]" : ""
          }`}
        >
          {/* Table */}
          <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/50 transition-theme">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
              <h2 className="text-sm font-semibold text-slate-200">
                Library
                <span className="ml-2 rounded-full bg-slate-800 px-2 py-0.5 text-xs font-normal text-slate-400">
                  {total || items.length}
                </span>
              </h2>
              <button
                type="button"
                onClick={exportCsv}
                disabled={!items.length}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>

            {loading ? (
              <div className="p-8">
                <LoadingBlock label="Loading documents…" />
              </div>
            ) : !items.length ? (
              <div className="p-6">
                <EmptyState
                  title="No documents"
                  description="Upload a file or adjust filters to see results."
                  action={
                    !uploadOpen ? (
                      <button
                        type="button"
                        onClick={() => setUploadOpen(true)}
                        className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-500"
                      >
                        <Upload className="h-4 w-4" />
                        Upload
                      </button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-slate-800 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="w-10 px-3 py-2">
                        <button
                          type="button"
                          onClick={toggleAll}
                          className="text-slate-400 hover:text-slate-200"
                          aria-label="Select all"
                        >
                          {allSelected ? (
                            <CheckSquare className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2 font-medium">Document</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Size</th>
                      <th className="px-3 py-2 font-medium">Chunks</th>
                      <th className="px-3 py-2 font-medium">Security</th>
                      <th className="px-3 py-2 font-medium">Updated</th>
                      <th className="px-3 py-2 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {items.map((doc) => {
                      const id = doc.id;
                      const active =
                        previewId === id ||
                        selectedDocumentId === id ||
                        selected.has(id);
                      const chunkN =
                        doc.chunk_count ?? doc.chunks ?? doc.chunks_upserted;
                      const updated =
                        doc.updated_at ?? doc.created_at ?? doc.uploaded_at;
                      return (
                        <tr
                          key={id}
                          className={`transition-ui hover:bg-slate-800/40 ${
                            active ? "bg-slate-800/60" : ""
                          }`}
                        >
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => toggleOne(id)}
                              className="text-slate-400 hover:text-slate-200"
                              aria-label={
                                selected.has(id) ? "Deselect" : "Select"
                              }
                            >
                              {selected.has(id) ? (
                                <CheckSquare className="h-4 w-4 text-sky-400" />
                              ) : (
                                <Square className="h-4 w-4" />
                              )}
                            </button>
                          </td>
                          <td className="max-w-[220px] px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                openPreview(id);
                                onOpenDocument?.(id);
                              }}
                              className="group text-left"
                            >
                              <div className="flex items-center gap-1 font-medium text-slate-100 group-hover:text-sky-300">
                                <span className="truncate">
                                  {doc.title || doc.filename || id}
                                </span>
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-0 group-hover:opacity-100" />
                              </div>
                              <div className="truncate text-xs text-slate-500">
                                {truncate(doc.filename || doc.id, 48)}
                              </div>
                            </button>
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusBadge status={String(doc.status)} />
                          </td>
                          <td className="px-3 py-2.5 text-slate-300">
                            {formatBytes(doc.size_bytes)}
                          </td>
                          <td className="px-3 py-2.5 text-slate-300">
                            {typeof chunkN === "number"
                              ? formatInteger(chunkN)
                              : "—"}
                          </td>
                          <td className="px-3 py-2.5">
                            {doc.security_scan_passed == null ? (
                              <span className="text-slate-500">—</span>
                            ) : doc.security_scan_passed ? (
                              <span className="text-emerald-300">Passed</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-300">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Failed
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-slate-400">
                            {formatRelative(
                              updated != null ? String(updated) : undefined
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                title="Preview"
                                disabled={busy}
                                onClick={() => openPreview(id)}
                                className={BTN_BLUE}
                              >
                                <Eye className="h-3 w-3" />
                                Preview
                              </button>
                              <button
                                type="button"
                                title="Download original file"
                                disabled={busy}
                                onClick={() => void downloadOne(doc)}
                                className={BTN_BLUE}
                              >
                                <Download className="h-3 w-3" />
                                File
                              </button>
                              <button
                                type="button"
                                title="Download raw text"
                                disabled={busy}
                                onClick={() => void downloadTextOne(doc)}
                                className={BTN_BLUE}
                              >
                                <FileDown className="h-3 w-3" />
                                Text
                              </button>
                              <IconBtn
                                title="Reindex"
                                disabled={busy}
                                onClick={() => void reindexOne(id)}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </IconBtn>
                              <IconBtn
                                title="Delete"
                                disabled={busy}
                                danger
                                onClick={() => void removeOne(id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </IconBtn>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {previewOpen ? (
            <aside className="flex max-h-[min(720px,80vh)] flex-col overflow-hidden rounded-2xl border border-sky-500/25 bg-slate-900/70 shadow-lg transition-theme lg:sticky lg:top-4">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Eye className="h-4 w-4 text-sky-400" />
                  Document preview
                </h2>
                <div className="flex items-center gap-1">
                  {previewDoc ? (
                    <button
                      type="button"
                      disabled={busy || previewLoading}
                      onClick={() => {
                        if (previewId) {
                          setPreviewLoading(true);
                          void DocumentsService.get(previewId)
                            .then((r) => setPreviewDoc(r))
                            .catch((err) =>
                              setPreviewError(getApiErrorMessage(err))
                            )
                            .finally(() => setPreviewLoading(false));
                        }
                      }}
                      className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                      title="Refresh preview"
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${
                          previewLoading ? "animate-spin" : ""
                        }`}
                      />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={closePreview}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                    title="Close preview"
                    aria-label="Close preview"
                  >
                    <PanelRightClose className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4">
                {previewLoading && !previewDoc ? (
                  <LoadingBlock label="Loading preview…" />
                ) : previewError && !previewDoc ? (
                  <ErrorBanner message={previewError} />
                ) : previewDoc ? (
                  <div className="space-y-4">
                    <div>
                      <h3 className="break-all text-base font-semibold text-slate-100">
                        {previewDoc.title ||
                          previewDoc.filename ||
                          previewDoc.id}
                      </h3>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {previewDoc.filename || previewDoc.id}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <StatusBadge status={String(previewDoc.status)} />
                      {previewDoc.security_scan_passed === true ? (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300">
                          Security passed
                        </span>
                      ) : previewDoc.security_scan_passed === false ? (
                        <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-xs text-rose-300">
                          Security failed
                        </span>
                      ) : null}
                    </div>

                    <dl className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-slate-500">Size</dt>
                        <dd className="text-slate-200">
                          {formatBytes(previewDoc.size_bytes)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Chunks</dt>
                        <dd className="text-slate-200">
                          {formatInteger(
                            previewDoc.chunk_count ??
                              previewDoc.chunks ??
                              previewDoc.chunks_upserted
                          ) || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Created</dt>
                        <dd className="text-slate-200">
                          {formatDateTime(previewDoc.created_at) ||
                            formatRelative(
                              previewDoc.uploaded_at != null
                                ? String(previewDoc.uploaded_at)
                                : undefined
                            )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Updated</dt>
                        <dd className="text-slate-200">
                          {formatRelative(
                            previewDoc.updated_at ??
                              previewDoc.created_at ??
                              previewDoc.uploaded_at
                          )}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-slate-500">Content type</dt>
                        <dd className="text-slate-200">
                          {previewDoc.content_type ||
                            (typeof previewDoc.mime_type === "string"
                              ? previewDoc.mime_type
                              : "—")}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-slate-500">ID</dt>
                        <dd className="break-all font-mono text-[11px] text-slate-400">
                          {previewDoc.id}
                        </dd>
                      </div>
                    </dl>

                    {previewDoc.error_message ? (
                      <div className="flex gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-200">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {previewDoc.error_message}
                      </div>
                    ) : null}

                    {isPdfDocument(previewDoc) ? (
                      <div>
                        <h4 className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">
                          PDF preview
                        </h4>
                        {previewUrlLoading ? (
                          <div className="flex h-64 items-center justify-center rounded-lg border border-slate-800 bg-slate-950/60">
                            <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                          </div>
                        ) : previewUrl ? (
                          <div className="overflow-hidden rounded-lg border border-slate-700 bg-slate-950">
                            <iframe
                              title={`PDF preview: ${previewDoc.filename || previewDoc.id}`}
                              src={`${previewUrl}#view=FitH`}
                              className="h-[min(420px,50vh)] w-full bg-white"
                            />
                            <div className="border-t border-slate-800 px-2 py-1.5 text-[11px] text-slate-500">
                              If the PDF does not render,{" "}
                              <a
                                href={previewUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sky-400 hover:text-sky-300"
                              >
                                open in a new tab
                              </a>
                              .
                            </div>
                          </div>
                        ) : (
                          <p className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-sm text-slate-400">
                            PDF preview unavailable. Use Download file to view
                            the document.
                          </p>
                        )}
                      </div>
                    ) : null}

                    {(previewDoc.text_snippet || previewDoc.excerpt) && (
                      <div>
                        <h4 className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">
                          Text preview
                        </h4>
                        <p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-sm leading-relaxed text-slate-300">
                          {String(
                            previewDoc.text_snippet || previewDoc.excerpt
                          )}
                        </p>
                      </div>
                    )}

                    {previewDoc.tags?.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {previewDoc.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {previewLoading ? (
                      <p className="text-xs text-slate-500">Refreshing…</p>
                    ) : null}
                    {previewError ? (
                      <p className="text-xs text-amber-300/90">{previewError}</p>
                    ) : null}

                    <div className="flex flex-wrap gap-2 border-t border-slate-800 pt-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void downloadOne(previewDoc)}
                        className={BTN_BLUE_LG}
                      >
                        <Download className="h-4 w-4" />
                        Download file
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void downloadTextOne(previewDoc)}
                        className={BTN_BLUE_LG}
                      >
                        <FileDown className="h-4 w-4" />
                        Download text
                      </button>
                      {onOpenDocument ? (
                        <button
                          type="button"
                          onClick={() => onOpenDocument(previewDoc.id)}
                          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-200 hover:bg-slate-700"
                        >
                          Full details
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <EmptyState
                    title="Select a document"
                    description="Click a row or Preview to inspect metadata and text."
                  />
                )}
              </div>
            </aside>
          ) : null}
        </div>

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-3 text-sm text-slate-300">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">
              Page{" "}
              <span className="font-semibold text-slate-100">{page + 1}</span>
              {total > 0 ? (
                <>
                  {" "}
                  of{" "}
                  <span className="font-semibold text-slate-100">
                    {Math.max(1, Math.ceil(total / pageSize))}
                  </span>
                </>
              ) : null}
              <span className="mx-2 text-slate-600">·</span>
              {formatInteger(total)} document{total === 1 ? "" : "s"}
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              Rows
              <select
                value={pageSize}
                onChange={(e) => {
                  setPage(0);
                  setPageSize(Number(e.target.value) || 25);
                }}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200 outline-none focus:border-sky-500"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!canPrev || loading}
              onClick={() => setPage(0)}
              className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              title="First page"
            >
              <ChevronsLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canPrev || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              title="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canNext || loading}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              title="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={loading || total <= 0}
              onClick={() =>
                setPage(Math.max(0, Math.ceil(total / pageSize) - 1))
              }
              className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              title="Last page"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </PageTransition>
  );
}

// ---------------------------------------------------------------------------
// Small UI bits
// ---------------------------------------------------------------------------

function MetricCard({
  title,
  value,
  icon,
  hint,
}: {
  title: string;
  value: string;
  icon: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-3.5 transition-theme">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {title}
        </span>
        {icon}
      </div>
      <div className="mt-2 text-2xl font-bold tracking-tight text-slate-50">
        {value}
      </div>
      {hint ? (
        <div className="mt-1 text-xs text-slate-500">{hint}</div>
      ) : null}
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2.5 transition-theme">
      <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-slate-500">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-sm font-semibold text-slate-100">{value}</div>
    </div>
  );
}

function IconBtn({
  children,
  title,
  onClick,
  disabled,
  danger,
}: {
  children: React.ReactNode;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md border border-slate-700 p-1.5 transition-ui disabled:opacity-40 ${
        danger
          ? "text-rose-300 hover:bg-rose-500/20"
          : "text-slate-300 hover:bg-slate-800"
      }`}
    >
      {children}
    </button>
  );
}

export default DocumentsPage;
