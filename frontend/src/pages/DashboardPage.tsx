/**
 * Dashboard page — enterprise ops overview.
 * Path: frontend/src/components/pages/DashboardPage.tsx
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  FileText,
  ShieldAlert,
  MessageSquare,
  Activity,
  RefreshCw,
  Database,
  Wifi,
  WifiOff,
  UploadCloud,
  AlertTriangle,
  Clock,
  TrendingUp,
  Server,
  HardDrive,
  Pause,
  Play,
  Radio,
} from "lucide-react";
import DocumentsService, {
  type DocumentRecord,
  getApiErrorMessage,
} from "../services/documents";
import SecurityService, {
  type SecurityStats,
  type SecurityEvent,
} from "../services/security";
import { apiClient } from "../services/api";
import { StatusBadge } from "../Common/StatusBadge";
import { ErrorBanner } from "../Common/ErrorBanner";
import { LoadingBlock } from "../Common/LoadingBlock";
import { EmptyState } from "../Common/EmptyState";
import {
  formatInteger,
  formatRelative,
  formatBytes,
  truncate,
} from "../utils";
import { severityRank } from "../utils/confidence";
import {
  downloadCsv,
  defaultExportName,
  securityEventsToRows,
} from "../utils/export";
import { storageGet, storageSet } from "../utils/storage";
import ChatPanel from "../Chat/ChatPanel";
import DocumentsPanel from "../Documents/DocumentsPanel";
import UploadPanel from "../Upload/UploadPanel";
import SecurityPanel from "../Security/SecurityPanel";
import { ThemeToggle } from "../Common/ThemeToggle";
import { PageTransition } from "../Common/PageTransition";
import {
  MetricChartCard,
  pushPoint,
  type ChartPoint,
} from "../Common/RealtimeCharts";
import { useRealtime } from "../../hooks/useRealtime";
import type { RealtimeEnvelope } from "../../services/realtime";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DashboardSection =
  | "overview"
  | "documents"
  | "upload"
  | "security"
  | "chat";

export interface DashboardPageProps {
  /** Initial section */
  section?: DashboardSection;
  /** Auto-refresh interval ms (0 = off). Default 30s. */
  refreshIntervalMs?: number;
  /** Optional navigation hooks for host routers */
  onNavigate?: (section: DashboardSection) => void;
}

type HealthView = {
  reachable: boolean;
  status?: string;
  qdrant_ok?: boolean;
  collection_ready?: boolean;
  uptime_seconds?: number;
  total_requests?: number;
  memory_usage_mb?: number | null;
  cpu_percent?: number | null;
  checkedAt?: number;
  error?: string;
};

type LiveState = "live" | "stale" | "offline" | "paused";
const INTERVAL_OPTIONS = [
  { label: "15s", ms: 15_000 },
  { label: "30s", ms: 30_000 },
  { label: "60s", ms: 60_000 },
  { label: "2m", ms: 120_000 },
] as const;

const AUTO_KEY = "doc_intel_auto_refresh";
const INTERVAL_KEY = "doc_intel_refresh_interval_ms";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseHealth(raw: unknown): HealthView {
  if (!raw || typeof raw !== "object") {
    return { reachable: false };
  }
  const data = raw as Record<string, unknown>;
  const vs = data.vector_store as Record<string, unknown> | undefined;
  return {
    reachable: true,
    status: String(data.status ?? "ok"),
    qdrant_ok: Boolean(data.qdrant_ok ?? vs?.ok ?? data.qdrant),
    collection_ready: Boolean(data.collection_ready ?? vs?.collection_ready),
    uptime_seconds:
      typeof data.uptime_seconds === "number" ? data.uptime_seconds : undefined,
    total_requests:
      typeof data.total_requests === "number" ? data.total_requests : undefined,
    memory_usage_mb:
      typeof data.memory_usage_mb === "number" ? data.memory_usage_mb : null,
    cpu_percent:
      typeof data.cpu_percent === "number" ? data.cpu_percent : null,
    checkedAt: Date.now(),
  };
}

function formatUptime(sec?: number): string {
  if (sec == null || Number.isNaN(sec)) return "—";
  const s = Math.floor(sec);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function readAutoEnabled(): boolean {
  return storageGet(AUTO_KEY, "local") !== "off";
}

function readIntervalMs(fallback: number): number {
  const raw = storageGet(INTERVAL_KEY, "local");
  const n = raw ? Number(raw) : NaN;
  if (Number.isFinite(n) && n >= 5_000) return n;
  return fallback;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function DashboardPage({
  section = "overview",
  refreshIntervalMs: refreshIntervalProp = 30_000,
  onNavigate,
}: DashboardPageProps) {
  const [docTotal, setDocTotal] = useState<number | null>(null);
  const [recentDocs, setRecentDocs] = useState<DocumentRecord[]>([]);
  const [secStats, setSecStats] = useState<SecurityStats | null>(null);
  const [recentEvents, setRecentEvents] = useState<SecurityEvent[]>([]);
  const [health, setHealth] = useState<HealthView>({ reachable: false });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<DashboardSection>(section);
  const [lastLoadedAt, setLastLoadedAt] = useState<number | null>(null);
  const [cpuSeries, setCpuSeries] = useState<ChartPoint[]>([]);
  const [memSeries, setMemSeries] = useState<ChartPoint[]>([]);
  const [reqSeries, setReqSeries] = useState<ChartPoint[]>([]);
  const [docSeries, setDocSeries] = useState<ChartPoint[]>([]);

  const [autoRefresh, setAutoRefresh] = useState(readAutoEnabled);
  const [intervalMs, setIntervalMs] = useState(() =>
    readIntervalMs(refreshIntervalProp)
  );
  const [tick, setTick] = useState(0);
  const [pageVisible, setPageVisible] = useState(
    () => typeof document === "undefined" || document.visibilityState !== "hidden"
  );
  const mounted = useRef(true);
  const loadInFlight = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
      }, []);

  useEffect(() => {
    setActive(section);
  }, [section]);

  // Page visibility — pause polling when tab is hidden
  useEffect(() => {
    const onVis = () => {
      const visible = document.visibilityState !== "hidden";
      setPageVisible(visible);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // 1s ticker for "updated Xs ago" + countdown
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1_000);
    return () => window.clearInterval(id);
  }, []);

  const go = useCallback(
    (s: DashboardSection) => {
      setActive(s);
      onNavigate?.(s);
    },
    [onNavigate]
  );

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    if (loadInFlight.current) return;
    loadInFlight.current = true;
    if (!opts?.silent) setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      const [docs, sec, events, h] = await Promise.all([
        DocumentsService.list({ limit: 8, sort: "-created_at" }).catch(() => ({
          total: 0,
          items: [] as DocumentRecord[],
        })),
        SecurityService.getStats().catch(() => null),
        SecurityService.listEvents({ limit: 8 }).catch(() => ({
          events: [] as SecurityEvent[],
          total: 0,
        })),
        apiClient.health().catch(() => null),
      ]);

      if (!mounted.current) return;

      setDocTotal(docs.total ?? docs.items?.length ?? 0);
      setRecentDocs(docs.items ?? []);
      setSecStats(sec);
      setRecentEvents(events.events ?? []);
      const parsed = h ? parseHealth(h) : { reachable: false, checkedAt: Date.now() };
      setHealth(parsed);
      setLastLoadedAt(Date.now());
      const total = docs.total ?? docs.items?.length ?? 0;
      if (parsed.reachable) {
        if (typeof parsed.cpu_percent === "number") {
          setCpuSeries((s) => pushPoint(s, parsed.cpu_percent as number));
        }
        if (typeof parsed.memory_usage_mb === "number") {
          setMemSeries((s) => pushPoint(s, parsed.memory_usage_mb as number));
        }
        if (typeof parsed.total_requests === "number") {
          setReqSeries((s) => pushPoint(s, parsed.total_requests as number));
        }
      }
      setDocSeries((s) => pushPoint(s, total));
    } catch (err) {
      if (mounted.current) setError(getApiErrorMessage(err));
    } finally {
      loadInFlight.current = false;
      if (mounted.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const recordMetrics = useCallback(
    (payload: {
      cpu_percent?: number | null;
      memory_usage_mb?: number | null;
      total_requests?: number;
      doc_total?: number;
    }) => {
      if (typeof payload.cpu_percent === "number") {
        setCpuSeries((s) => pushPoint(s, payload.cpu_percent as number));
      }
      if (typeof payload.memory_usage_mb === "number") {
        setMemSeries((s) => pushPoint(s, payload.memory_usage_mb as number));
              }
      if (typeof payload.total_requests === "number") {
        setReqSeries((s) => pushPoint(s, payload.total_requests as number));
      }
      if (typeof payload.doc_total === "number") {
        setDocSeries((s) => pushPoint(s, payload.doc_total as number));
      }
    },
    []
  );

  // Real-time stream — SSE/WS with poll fallback; mutates live state
  const handleStreamEvent = useCallback(
    (ev: RealtimeEnvelope) => {
      const data = ev.data as Record<string, unknown> | undefined;
      switch (ev.type) {
        case "health":
        case "metrics": {
          if (!data) break;
          setHealth((prev) => ({
            ...prev,
            reachable: true,
            status:
              data.status != null ? String(data.status) : prev.status ?? "ok",
            qdrant_ok:
              data.qdrant_ok != null
                ? Boolean(data.qdrant_ok)
                : Boolean(
                    (data.vector_store as { ok?: boolean } | undefined)?.ok ??
                      prev.qdrant_ok
                  ),
            collection_ready:
              data.collection_ready != null
                ? Boolean(data.collection_ready)
                : Boolean(
                    (
                      data.vector_store as
                        | { collection_ready?: boolean }
                        | undefined
                    )?.collection_ready ?? prev.collection_ready
                  ),
            uptime_seconds:
              typeof data.uptime_seconds === "number"
                ? data.uptime_seconds
                : prev.uptime_seconds,
            total_requests:
              typeof data.total_requests === "number"
                ? data.total_requests
                : prev.total_requests,
            memory_usage_mb:
              typeof data.memory_usage_mb === "number"
                ? data.memory_usage_mb
                : prev.memory_usage_mb,
            cpu_percent:
              typeof data.cpu_percent === "number"
                ? data.cpu_percent
                : prev.cpu_percent,
            checkedAt: Date.now(),
          }));
          setLastLoadedAt(Date.now());
          recordMetrics({
            cpu_percent:
              typeof data.cpu_percent === "number" ? data.cpu_percent : null,
            memory_usage_mb:
              typeof data.memory_usage_mb === "number"
                ? data.memory_usage_mb
                : null,
            total_requests:
              typeof data.total_requests === "number"
                ? data.total_requests
                : undefined,
          });
          break;
        }
        case "document.created":
        case "document.updated": {
          if (!data || data.id == null) break;
          const rec = data as unknown as DocumentRecord;
          setRecentDocs((prev) => {
            const rest = prev.filter((d) => d.id !== rec.id);
            return [rec, ...rest].slice(0, 8);
          });
          if (ev.type === "document.created") {
            setDocTotal((n) => {
              const next = n == null ? 1 : n + 1;
              setDocSeries((s) => pushPoint(s, next));
              return next;
            });
          }
          setLastLoadedAt(Date.now());
          break;
        }
        case "document.deleted": {
          if (!data || data.id == null) break;
          const id = String(data.id);
          setRecentDocs((prev) => prev.filter((d) => d.id !== id));
          setDocTotal((n) => {
            if (n == null) return n;
            const next = Math.max(0, n - 1);
            setDocSeries((s) => pushPoint(s, next));
            return next;
          });
          setLastLoadedAt(Date.now());
          break;
        }
                case "security.event": {
          if (!data || data.id == null) break;
          const evn = data as unknown as SecurityEvent;
          setRecentEvents((prev) => {
            const rest = prev.filter((e) => e.id !== evn.id);
            return [evn, ...rest].slice(0, 8);
          });
          setLastLoadedAt(Date.now());
          break;
        }
        case "security.stats": {
          if (!data) break;
          setSecStats((prev) => ({
            ...(prev ?? ({} as SecurityStats)),
            ...data,
          }));
          setLastLoadedAt(Date.now());
          break;
        }
        case "snapshot": {
          void load({ silent: true });
          break;
        }
        default:
          break;
      }
    },
    [load, recordMetrics]
  );

  const {
    status: streamStatus,
    transport: streamTransport,
    lastEventAt: streamLastEventAt,
    lastError: streamErrorInfo,
    reconnect: reconnectStream,
    isLive: streamLive,
  } = useRealtime({
    enabled: autoRefresh && pageVisible,
    prefer: ["ws", "sse", "poll"],
    pollIntervalMs: intervalMs,
    pollFn: async () => {
      try {
        const h = await apiClient.health();
        return { type: "health", data: h, ts: new Date().toISOString() };
      } catch {
        return { type: "error", data: { message: "poll failed" } };
      }
    },
    onEvent: handleStreamEvent,
  });

  useEffect(() => {
    if (!autoRefresh || !pageVisible || intervalMs < 5_000) return;
    if (streamLive && streamTransport !== "poll") return;
    const id = window.setInterval(
      () => void load({ silent: true }),
      intervalMs
    );
    return () => window.clearInterval(id);
  }, [load, autoRefresh, pageVisible, intervalMs, streamLive, streamTransport]);

  useEffect(() => {
    if (pageVisible && autoRefresh && lastLoadedAt) {
      const age = Date.now() - lastLoadedAt;
      if (age > intervalMs) void load({ silent: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageVisible]);

  const toggleAuto = () => {
    setAutoRefresh((prev) => {
      const next = !prev;
      storageSet(AUTO_KEY, next ? "on" : "off", "local");
      return next;
    });
  };

  const changeInterval = (ms: number) => {
    setIntervalMs(ms);
    storageSet(INTERVAL_KEY, String(ms), "local");
  };

  const secondsSinceLoad = lastLoadedAt
    ? Math.max(0, Math.floor((Date.now() - lastLoadedAt) / 1000))
    : null;

  void tick;

  const liveState: LiveState = !health.reachable && streamStatus !== "open"
    ? "offline"
    : !autoRefresh || !pageVisible
      ? "paused"
      : streamLive ||
          (secondsSinceLoad != null &&
            secondsSinceLoad <= intervalMs / 1000 + 10)
        ? "live"
        : "stale";

  const nextRefreshIn =
    autoRefresh && pageVisible && lastLoadedAt
      ? Math.max(0, Math.ceil(intervalMs / 1000 - (secondsSinceLoad ?? 0)))
      : null;
        const sortedEvents = useMemo(() => {
    return [...recentEvents].sort(
      (a, b) => severityRank(b.severity) - severityRank(a.severity)
    );
  }, [recentEvents]);

  const cards = useMemo(
    () => [
      {
        id: "documents" as const,
        label: "Documents",
        value: docTotal == null ? "—" : formatInteger(docTotal),
        hint: "Indexed library",
        icon: <FileText className="h-5 w-5 text-sky-400" />,
        onClick: () => go("documents"),
      },
      {
        id: "threats" as const,
        label: "Active threats",
        value: formatInteger(
          secStats?.active_threats ?? secStats?.critical_events ?? 0
        ),
        hint: "Critical / open",
        icon: <ShieldAlert className="h-5 w-5 text-amber-400" />,
        onClick: () => go("security"),
      },
      {
        id: "quarantine" as const,
        label: "Quarantined",
        value: formatInteger(secStats?.quarantined_documents ?? 0),
        hint: "Held by policy",
        icon: <AlertTriangle className="h-5 w-5 text-rose-400" />,
        onClick: () => go("security"),
      },
      {
        id: "api" as const,
        label: "API",
        value: health.reachable ? health.status || "online" : "down",
        hint: health.reachable
          ? `Uptime ${formatUptime(health.uptime_seconds)}`
          : health.error || "Unreachable",
        icon: health.reachable ? (
          <Wifi className="h-5 w-5 text-emerald-400" />
        ) : (
          <WifiOff className="h-5 w-5 text-rose-400" />
        ),
      },
    ],
    [docTotal, secStats, health, go]
  );

  const exportEvents = () => {
    if (!recentEvents.length) return;
    downloadCsv(
      securityEventsToRows(
        recentEvents as unknown as Array<Record<string, unknown>>
      ),
      defaultExportName("dashboard-events", "csv")
    );
  };

  const overviewBody = (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          icon={<Server className="h-4 w-4" />}
          label="Uptime"
          value={formatUptime(health.uptime_seconds)}
        />
        <Metric
          icon={<TrendingUp className="h-4 w-4" />}
          label="Requests"
          value={
            health.total_requests != null
              ? formatInteger(health.total_requests)
              : "—"
          }
        />
        <Metric
          icon={<HardDrive className="h-4 w-4" />}
          label="Memory"
          value={
            health.memory_usage_mb != null
              ? `${Math.round(health.memory_usage_mb)} MB`
              : "—"
          }
        />
        <Metric
          icon={<Activity className="h-4 w-4" />}
          label="CPU"
          value={
            health.cpu_percent != null
              ? `${Math.round(health.cpu_percent)}%`
              : "—"
          }
        />
      </div>
            {/* Real-time metric charts (WebSocket / SSE driven) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricChartCard
          label="CPU"
          value={
            health.cpu_percent != null
              ? `${Math.round(health.cpu_percent)}`
              : "—"
          }
          unit="%"
          data={cpuSeries}
          color="#fbbf24"
          hint={streamLive ? "live" : "sampled"}
        />
        <MetricChartCard
          label="Memory"
          value={
            health.memory_usage_mb != null
              ? `${Math.round(health.memory_usage_mb)}`
              : "—"
          }
          unit="MB"
          data={memSeries}
          color="#a78bfa"
          hint={streamLive ? "live" : "sampled"}
        />
        <MetricChartCard
          label="Requests"
          value={
            health.total_requests != null
              ? formatInteger(health.total_requests)
              : "—"
          }
          data={reqSeries}
          color="#38bdf8"
          hint={streamLive ? "live" : "sampled"}
        />
        <MetricChartCard
          label="Documents"
          value={docTotal == null ? "—" : formatInteger(docTotal)}
          data={docSeries}
          color="#34d399"
          hint={streamLive ? "live" : "sampled"}
        />
      </div>

      <div className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/40 p-4 transition-theme sm:grid-cols-3">
        <div className="flex items-center gap-2 text-sm text-slate-300">
          <Database className="h-4 w-4 text-slate-500" />
          Vector DB:{" "}
          <StatusBadge
            status={
              !health.reachable
                ? "unknown"
                : health.qdrant_ok
                  ? "indexed"
                  : "failed"
            }
            label={
              !health.reachable
                ? "Unknown"
                : health.qdrant_ok
                  ? "Online"
                  : "Degraded"
            }
          />
        </div>
        <div className="flex items-center gap-2 text-sm text-slate-300">
          <Activity className="h-4 w-4 text-slate-500" />
          Collection:{" "}
          <StatusBadge
            status={
              health.collection_ready
                ? "indexed"
                : health.reachable
                  ? "pending"
                  : "unknown"
            }
            label={
              health.collection_ready
                ? "Ready"
                : health.reachable
                  ? "Not ready"
                  : "Unknown"
            }
          />
        </div>
        <div className="flex items-center gap-2 text-sm text-slate-400">
          <Clock className="h-4 w-4" />
          Checked {lastLoadedAt ? formatRelative(lastLoadedAt) : "—"}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/40 transition-theme">
          <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-200">
              Recent documents
            </h2>
            <button
              type="button"
              onClick={() => go("documents")}
              className="text-xs text-sky-400 hover:text-sky-300"
            >
              View all
            </button>
          </header>
          {!recentDocs.length ? (
            <div className="p-4">
              <EmptyState
                title="No documents yet"
                description="Upload files to populate the library."
                action={
                  <button
                    type="button"
                    onClick={() => go("upload")}
                    className="rounded-lg bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-500"
                  >
                    Upload
                  </button>
                }
              />
            </div>
          ) : (
            <ul className="divide-y divide-slate-800">
              {recentDocs.map((d) => (
                <li
                  key={d.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-100">
                      {truncate(d.filename, 40)}
                    </div>
                    <div className="text-xs text-slate-500">
                      {formatBytes(d.size_bytes)} ·{" "}
                      {formatRelative(d.created_at ?? d.updated_at)}
                    </div>
                  </div>
                  <StatusBadge status={String(d.status)} />
                </li>
              ))}
            </ul>
          )}
        </section>
                <section className="rounded-2xl border border-slate-800 bg-slate-900/40 transition-theme">
          <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-200">
              Security events
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!recentEvents.length}
                onClick={exportEvents}
                className="text-xs text-slate-400 hover:text-slate-200 disabled:opacity-40"
              >
                Export
              </button>
              <button
                type="button"
                onClick={() => go("security")}
                className="text-xs text-amber-400 hover:text-amber-300"
              >
                Open security
              </button>
            </div>
          </header>
          {!sortedEvents.length ? (
            <div className="p-4">
              <EmptyState
                title="No recent events"
                description="Threat detections will appear here."
              />
            </div>
          ) : (
            <ul className="divide-y divide-slate-800">
              {sortedEvents.map((ev) => (
                <li
                  key={ev.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-100">
                      {ev.threat_type}
                    </div>
                    <div className="truncate text-xs text-slate-500">
                      {truncate(ev.detail || ev.filename || "—", 48)} ·{" "}
                      {formatRelative(ev.timestamp)}
                    </div>
                  </div>
                  <StatusBadge status={String(ev.severity)} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => go("upload")}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-medium text-white transition-ui hover:bg-violet-500 hover:scale-[1.02] active:scale-[0.98]"
        >
          <UploadCloud className="h-4 w-4" />
          Upload documents
        </button>
        <button
          type="button"
          onClick={() => go("chat")}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 transition-ui hover:bg-slate-700 hover:scale-[1.02] active:scale-[0.98]"
        >
          <MessageSquare className="h-4 w-4" />
          Open RAG chat
        </button>
        <button
          type="button"
          onClick={() => go("security")}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 transition-ui hover:bg-slate-700 hover:scale-[1.02] active:scale-[0.98]"
        >
          <ShieldAlert className="h-4 w-4" />
          Security ops
        </button>
      </div>
    </div>
  );
    return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 transition-theme sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-100">
            <LayoutDashboard className="h-7 w-7 text-blue-400" />
            Operations dashboard
          </h1>
          <p className="text-sm text-slate-400">
            Pipeline health, library size, security posture, and quick actions
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LiveBadge
            state={liveState}
            secondsSinceLoad={secondsSinceLoad}
            nextRefreshIn={nextRefreshIn}
            refreshing={refreshing}
            streamStatus={streamStatus}
            streamTransport={streamTransport}
            streamLastEventAt={streamLastEventAt}
            onReconnectStream={reconnectStream}
          />
          <ThemeToggle compact />
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading || refreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2.5 transition-theme">
        <button
          type="button"
          onClick={toggleAuto}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-ui ${
            autoRefresh
              ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
              : "bg-slate-800 text-slate-400 ring-1 ring-slate-700"
          }`}
        >
          {autoRefresh ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          Auto-refresh {autoRefresh ? "on" : "off"}
        </button>

        <div className="flex items-center gap-1">
          {INTERVAL_OPTIONS.map((opt) => (
            <button
              key={opt.ms}
              type="button"
              disabled={!autoRefresh}
              onClick={() => changeInterval(opt.ms)}
              className={`rounded-md px-2 py-1 text-xs font-medium transition-ui disabled:opacity-40 ${
                intervalMs === opt.ms
                  ? "bg-slate-700 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <span className="text-xs text-slate-500">
          {!pageVisible
            ? "Paused while tab is hidden"
            : streamLive
              ? `Streaming${streamTransport ? ` via ${streamTransport}` : ""}`
              : autoRefresh && nextRefreshIn != null
                ? `Next refresh in ${nextRefreshIn}s`
                : autoRefresh
                  ? streamStatus === "connecting" ||
                    streamStatus === "reconnecting"
                    ? `Stream ${streamStatus}…`
                    : "Waiting…"
                  : "Manual mode"}
          {streamErrorInfo ? ` · ${streamErrorInfo.message}` : ""}
        </span>
      </div>

      {error ? (
        <ErrorBanner message={error} onDismiss={() => setError(null)} />
      ) : null}

      {!health.reachable && !loading ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          <span className="inline-flex items-center gap-2">
            <WifiOff className="h-4 w-4" />
            API unreachable
            {health.error ? ` · ${health.error}` : ""}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-rose-400/40 px-2 py-1 text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      ) : null}
            {loading && docTotal == null ? (
        <LoadingBlock label="Loading dashboard…" />
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cards.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={c.onClick}
              className={`dashboard-card border-slate-800 bg-slate-900/60 px-4 py-4 text-left hover:border-slate-600 slide-up ${
                idx === 0
                  ? "stagger-1"
                  : idx === 1
                    ? "stagger-2"
                    : idx === 2
                      ? "stagger-3"
                      : "stagger-4"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {c.label}
                </span>
                {c.icon}
              </div>
              <div className="mt-2 text-2xl font-semibold capitalize text-slate-100">
                {c.value}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">{c.hint}</div>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-800 bg-slate-900/50 p-1">
        {(
          [
            ["overview", "Overview"],
            ["documents", "Documents"],
            ["upload", "Upload"],
            ["security", "Security"],
            ["chat", "Chat"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => go(id)}
            className={`min-w-[4.5rem] flex-1 rounded-md px-3 py-1.5 text-sm transition-ui ${
              active === id
                ? "bg-slate-700 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <PageTransition
        transitionKey={active}
        className="dashboard-section min-h-[12rem]"
      >
        {active === "documents" ? (
          <DocumentsPanel />
        ) : active === "upload" ? (
          <UploadPanel onUploaded={() => void load({ silent: true })} />
        ) : active === "security" ? (
          <SecurityPanel />
        ) : active === "chat" ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-950/40 p-2 transition-theme">
            <ChatPanel />
          </div>
        ) : (
          overviewBody
        )}
      </PageTransition>
    </div>
  );
}
// ---------------------------------------------------------------------------
// Subcomponents
// ---------------------------------------------------------------------------

function LiveBadge({
  state,
  secondsSinceLoad,
  nextRefreshIn,
  refreshing,
  streamStatus,
  streamTransport,
  streamLastEventAt,
  onReconnectStream,
}: {
  state: LiveState;
  secondsSinceLoad: number | null;
  nextRefreshIn: number | null;
  refreshing: boolean;
  streamStatus?: string;
  streamTransport?: string | null;
  streamLastEventAt?: number | null;
  onReconnectStream?: () => void;
}) {
  const styles: Record<LiveState, string> = {
    live: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    stale: "border-amber-500/40 bg-amber-500/10 text-amber-200",
    offline: "border-rose-500/40 bg-rose-500/10 text-rose-200",
    paused: "border-slate-600 bg-slate-800 text-slate-400",
  };

  const streaming = streamStatus === "open";
  const label =
    state === "live"
      ? refreshing
        ? "Updating…"
        : streaming
          ? "Streaming"
          : "Live"
      : state === "stale"
        ? "Stale"
        : state === "offline"
          ? "Offline"
          : "Paused";

  const detail =
    streamLastEventAt && Date.now() - streamLastEventAt < 3000
      ? "event"
      : secondsSinceLoad == null
        ? ""
        : secondsSinceLoad < 5
          ? "just now"
          : `${secondsSinceLoad}s ago`;

  const title = [
    streamTransport ? `Transport: ${streamTransport}` : null,
    streamStatus ? `Stream: ${streamStatus}` : null,
    nextRefreshIn != null ? `Next poll ${nextRefreshIn}s` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      onClick={onReconnectStream}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-theme ${styles[state]}`}
      title={title || detail || label}
    >
      <Radio
        className={`h-3 w-3 ${
          (state === "live" && !refreshing) || streaming ? "animate-pulse" : ""
        }`}
      />
      <span>{label}</span>
      {streamTransport ? (
        <span className="uppercase opacity-60">{streamTransport}</span>
      ) : null}
      {detail ? <span className="opacity-70">· {detail}</span> : null}
    </button>
  );
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2.5 transition-theme">
      <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-slate-500">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-lg font-semibold text-slate-100">{value}</div>
    </div>
  );
}

export default DashboardPage;