/**
 * App — Doc Intelligence enterprise shell.
 * Path: frontend/src/App.tsx
 *
 * - Auth gate + bearer token panel (legacy-compatible)
 * - Primary tabs with URL sync (?tab=) and keyboard shortcuts (Alt+1…n)
 * - Health polling (visibility-aware) + offline banner
 * - Global ToastHost + local pushToast bridge
 * - Theme init + ThemeToggle
 * - Error boundary around main content
 * - Deep-link document open (?doc=)
 */
import React, {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import {
  ShieldCheck,
  FileText,
  MessageSquareText,
  ShieldAlert,
  Cpu,
  Activity,
  X,
  Wifi,
  WifiOff,
  Database,
  RefreshCw,
  LayoutDashboard,
  KeyRound,
  LogOut,
  Menu,
  Clock,
  AlertTriangle,
  UploadCloud,
  Settings as SettingsIcon,
  ScrollText,
} from "lucide-react";
import LoginForm from "./components/LoginForm";
import ChatPanel from "./components/Chat/ChatPanel";
import UploadPanel from "./components/Upload/UploadPanel";
import DocumentsPanel from "./components/Documents/DocumentsPanel";
import SecurityPanel from "./components/Security/SecurityPanel";
import EnterprisePanels from "./components/enterprise/EnterprisePanels";
import {
  LoginPage,
  NotFound,
  ChatPage,
  UploadPage,
  DocumentsPage,
  DashboardPage,
  AuditPage,
  SecurityPage,
  SettingsPage,
} from "./components/pages";
import { apiClient } from "./components/services/api";
import {
  STORAGE_KEYS,
  storageGet,
  storageSet,
  storageRemove,
  storageJsonGet,
  storageJsonSet,
} from "./components/utils/storage";
import { ThemeToggle } from "./components/Common/ThemeToggle";
import { PageTransition } from "./components/Common/PageTransition";
import { ToastHost } from "./components/Common/ToastHost";
import { initTheme } from "./components/Common/theme";
import {
  pushSuccess,
  pushError,
  pushWarn,
  pushInfo,
} from "./components/Common/toast";
import "./index.css";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TabId =
  | "dashboard"
  | "chat"
  | "documents"
  | "upload"
  | "security"
  | "audit"
  | "admin"
  | "settings";

type ToastType = "success" | "error" | "warn" | "info";

type Notification = {
  id: string;
  message: string;
  type: ToastType;
};

type HealthSnapshot = {
  status?: string;
  qdrant_ok?: boolean;
  collection_ready?: boolean;
  uptime_seconds?: number;
  total_requests?: number;
  memory_usage_mb?: number | null;
  cpu_percent?: number | null;
  reachable: boolean;
  checkedAt?: number;
  error?: string;
};

type UploadSuccessPayload = {
  document_id?: string;
  filename?: string;
  status?: string;
  message?: string;
  chunks_upserted?: number;
  security_scan_passed?: boolean;
};

type HealthState = "ok" | "warn" | "bad" | "unknown";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const VALID_TABS: TabId[] = [
  "dashboard",
  "chat",
  "documents",
  "upload",
  "security",
  "audit",
  "admin",
  "settings",
];

const APP_NAME = "Doc Intelligence & Security";
const APP_VERSION = "0.4.0";
const AUTH_TOKEN_KEY = STORAGE_KEYS.ACCESS_TOKEN;
const AUTH_TOKEN_LEGACY = "auth_token";
const AUTH_TOKEN_LEGACY_2 = "doc_intelligence_token";
const LIBRARY_KEY = "doc_intel_library_v1";
const HEALTH_INTERVAL_MS = 30_000;
const TOAST_MS = 4_500;
const MAX_TOASTS = 4;

/** Prefer page components when available; fall back to panels. */
const USE_PAGE_COMPONENTS = true;

const TABS: {
  id: TabId;
  label: string;
  short: string;
  icon: React.ReactNode;
  description: string;
}[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    short: "Home",
    icon: <LayoutDashboard className="h-4 w-4" />,
    description: "Ops overview",
  },
  {
    id: "chat",
    label: "RAG Chat",
    short: "Chat",
    icon: <MessageSquareText className="h-4 w-4" />,
    description: "Query indexed documents",
  },
  {
    id: "documents",
    label: "Documents",
    short: "Docs",
    icon: <FileText className="h-4 w-4" />,
    description: "Library & details",
  },
  {
    id: "upload",
    label: "Upload",
    short: "Upload",
    icon: <UploadCloud className="h-4 w-4" />,
    description: "Ingest & manage files",
  },
  {
    id: "security",
    label: "Security",
    short: "Security",
    icon: <ShieldAlert className="h-4 w-4" />,
    description: "Threats, quarantine, scans",
  },
  {
    id: "audit",
    label: "Audit",
    short: "Audit",
    icon: <ScrollText className="h-4 w-4" />,
    description: "Activity & compliance log",
  },
  {
    id: "admin",
    label: "Admin",
    short: "Admin",
    icon: <Cpu className="h-4 w-4" />,
    description: "Ops & enterprise panels",
  },
  {
    id: "settings",
    label: "Settings",
    short: "Settings",
    icon: <SettingsIcon className="h-4 w-4" />,
    description: "Workspace preferences",
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function tabFromSearch(): TabId {
  try {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t && VALID_TABS.includes(t as TabId)) return t as TabId;
  } catch {
    /* ignore */
  }
  return "dashboard";
}

function docFromSearch(): string | null {
  try {
    return new URLSearchParams(window.location.search).get("doc");
  } catch {
    return null;
  }
}

function setTabInUrl(tab: TabId, docId?: string | null) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    if (docId) url.searchParams.set("doc", docId);
    else url.searchParams.delete("doc");
    window.history.replaceState({}, "", url.toString());
  } catch {
    /* ignore */
  }
}

function formatUptime(sec?: number) {
  if (sec == null || Number.isNaN(sec)) return "—";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function formatCheckedAt(ts?: number) {
  if (!ts) return "Never";
  const ago = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (ago < 5) return "Just now";
  if (ago < 60) return `${ago}s ago`;
  if (ago < 3600) return `${Math.floor(ago / 60)}m ago`;
  return new Date(ts).toLocaleTimeString();
}

function StatusDot({ state }: { state: HealthState }) {
  const color =
    state === "ok"
      ? "bg-emerald-500"
      : state === "warn"
        ? "bg-amber-500"
        : state === "bad"
          ? "bg-rose-500"
          : "bg-slate-300";
  const pulse = state === "ok" ? "animate-pulse" : "";
  return (
    <span
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${color} ${pulse}`}
      aria-hidden
    />
  );
}

function readStoredToken(): string {
  try {
    return (
      storageGet(AUTH_TOKEN_KEY, "session") ||
      storageGet(AUTH_TOKEN_KEY, "local") ||
      localStorage.getItem(AUTH_TOKEN_LEGACY) ||
      localStorage.getItem(AUTH_TOKEN_LEGACY_2) ||
      ""
    );
  } catch {
    return "";
  }
}

function applyClientToken(token: string | null) {
  try {
    if (
      typeof (apiClient as { setAccessToken?: (t: string | null) => void })
        .setAccessToken === "function"
    ) {
      (
        apiClient as { setAccessToken: (t: string | null) => void }
      ).setAccessToken(token);
      return;
    }
  } catch {
    /* fall through */
  }
  if (token) {
    storageSet(AUTH_TOKEN_KEY, token, "session");
  } else {
    storageRemove(AUTH_TOKEN_KEY, "session");
    storageRemove(AUTH_TOKEN_KEY, "local");
  }
}

function newToastId() {
  return `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function toastTone(type: ToastType) {
  switch (type) {
    case "success":
      return "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200";
    case "warn":
      return "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100";
    case "info":
      return "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-100";
    default:
      return "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200";
  }
}

function resolveApiBase(): string {
  const fromEnv = (import.meta.env.VITE_API_URL as string | undefined)?.replace(
    /\/$/,
    ""
  );
  if (fromEnv) return fromEnv;
  try {
    if (typeof apiClient.getBaseUrl === "function") {
      return apiClient.getBaseUrl().replace(/\/$/, "");
    }
  } catch {
    /* ignore */
  }
  return "http://localhost:8000";
}

// ---------------------------------------------------------------------------
// Error boundary
// ---------------------------------------------------------------------------

type BoundaryProps = { children: ReactNode; onReset?: () => void };
type BoundaryState = { error: Error | null };

class AppErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[AppErrorBoundary]", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-lg px-4 py-16 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-rose-500" />
          <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
            Something went wrong
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            {this.state.error.message || "Unexpected UI error."}
          </p>
          <button
            type="button"
            className="mt-6 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset?.();
            }}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export default function App() {
  const [authToken, setAuthToken] = useState(readStoredToken);
  const [authed, setAuthed] = useState(() => Boolean(readStoredToken()));
  const [activeTab, setActiveTab] = useState<TabId>(() => tabFromSearch());
  const [selectedDocId, setSelectedDocId] = useState<string | null>(() =>
    docFromSearch()
  );
  const [toasts, setToasts] = useState<Notification[]>([]);
  const [health, setHealth] = useState<HealthSnapshot>({ reachable: false });
  const [healthLoading, setHealthLoading] = useState(true);
  const [tokenDraft, setTokenDraft] = useState(readStoredToken);
  const [showAuthPanel, setShowAuthPanel] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [online, setOnline] = useState(
    () => typeof navigator === "undefined" || navigator.onLine
  );
  const [pageVisible, setPageVisible] = useState(
    () =>
      typeof document === "undefined" ||
      document.visibilityState !== "hidden"
  );

  const toastTimers = useRef<Map<string, number>>(new Map());
  const authPanelRef = useRef<HTMLDivElement | null>(null);
  const authButtonRef = useRef<HTMLButtonElement | null>(null);
  const healthInFlight = useRef(false);

  const apiBase = useMemo(() => resolveApiBase(), []);

  useEffect(() => {
    try {
      initTheme();
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    applyClientToken(authToken || null);
  }, [authToken]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  useEffect(() => {
    const onVis = () =>
      setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const selectTab = useCallback((tab: TabId, docId?: string | null) => {
    setActiveTab(tab);
    if (docId !== undefined) setSelectedDocId(docId);
    setTabInUrl(tab, docId === undefined ? selectedDocId : docId);
    setMobileNavOpen(false);
  }, [selectedDocId]);

  const openDocument = useCallback(
    (id: string) => {
      setSelectedDocId(id);
      selectTab("documents", id);
    },
    [selectTab]
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = toastTimers.current.get(id);
    if (timer != null) {
      window.clearTimeout(timer);
      toastTimers.current.delete(id);
    }
  }, []);

  const pushToast = useCallback(
    (message: string, type: ToastType = "success") => {
      try {
        if (type === "success") pushSuccess(message);
        else if (type === "error") pushError(message);
        else if (type === "warn") pushWarn(message);
        else pushInfo(message);
      } catch {
        /* local fallback below */
      }

      const id = newToastId();
      setToasts((prev) => {
        const next = [...prev, { id, message, type }];
        return next.slice(-MAX_TOASTS);
      });
      const timer = window.setTimeout(() => dismissToast(id), TOAST_MS);
      toastTimers.current.set(id, timer);
    },
    [dismissToast]
  );

  const persistToken = useCallback((t: string) => {
    setAuthToken(t);
    setTokenDraft(t);
    setAuthed(Boolean(t));
    try {
      if (t) {
        storageSet(AUTH_TOKEN_KEY, t, "session");
        localStorage.setItem(AUTH_TOKEN_LEGACY, t);
      } else {
        storageRemove(AUTH_TOKEN_KEY, "session");
        storageRemove(AUTH_TOKEN_KEY, "local");
        localStorage.removeItem(AUTH_TOKEN_LEGACY);
        localStorage.removeItem(AUTH_TOKEN_LEGACY_2);
      }
    } catch {
      /* ignore */
    }
    applyClientToken(t || null);
  }, []);

  const saveToken = () => {
    const t = tokenDraft.trim();
    persistToken(t);
    setShowAuthPanel(false);
    pushToast(
      t ? "API token saved for this browser." : "Token cleared.",
      "info"
    );
  };

  const signOut = useCallback(() => {
    persistToken("");
    setShowAuthPanel(false);
    setMobileNavOpen(false);
    setAuthed(false);
    pushToast("Signed out.", "info");
  }, [persistToken, pushToast]);

  const refreshHealth = useCallback(async () => {
    if (healthInFlight.current) return;
    healthInFlight.current = true;
    setHealthLoading(true);
    try {
      const data = (await apiClient.health()) as Record<string, unknown>;
      setHealth({
        status: String(data.status ?? "unknown"),
        qdrant_ok: Boolean(
          data.qdrant_ok ??
            (data.vector_store as { ok?: boolean } | undefined)?.ok ??
            data.qdrant
        ),
        collection_ready: Boolean(
          data.collection_ready ??
            (data.vector_store as { collection_ready?: boolean } | undefined)
              ?.collection_ready
        ),
        uptime_seconds:
          typeof data.uptime_seconds === "number"
            ? data.uptime_seconds
            : undefined,
        total_requests:
          typeof data.total_requests === "number"
            ? data.total_requests
            : undefined,
        memory_usage_mb:
          typeof data.memory_usage_mb === "number"
            ? data.memory_usage_mb
            : null,
        cpu_percent:
          typeof data.cpu_percent === "number" ? data.cpu_percent : null,
        reachable: true,
        checkedAt: Date.now(),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof (err as { message?: unknown })?.message === "string"
            ? String((err as { message: string }).message)
            : "Health check failed";
      setHealth({
        reachable: false,
        status: "unreachable",
        checkedAt: Date.now(),
        error: msg,
      });
    } finally {
      healthInFlight.current = false;
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authed || !pageVisible || !online) return;
    void refreshHealth();
    const id = window.setInterval(
      () => void refreshHealth(),
      HEALTH_INTERVAL_MS
    );
    return () => window.clearInterval(id);
  }, [authed, pageVisible, online, refreshHealth]);

  useEffect(() => {
    return () => {
      toastTimers.current.forEach((t) => window.clearTimeout(t));
      toastTimers.current.clear();
    };
  }, []);

  useEffect(() => {
    const onPop = () => {
      setActiveTab(tabFromSearch());
      setSelectedDocId(docFromSearch());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowAuthPanel(false);
        setMobileNavOpen(false);
      }
      if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const idx = Number(e.key);
        if (idx >= 1 && idx <= TABS.length) {
          e.preventDefault();
          selectTab(TABS[idx - 1].id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectTab]);

  useEffect(() => {
    if (!showAuthPanel) return;
    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        authPanelRef.current?.contains(target) ||
        authButtonRef.current?.contains(target)
      ) {
        return;
      }
      setShowAuthPanel(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [showAuthPanel]);

  const onUploadSuccess = useCallback(
    (data?: UploadSuccessPayload) => {
      try {
        if (data?.document_id && data?.filename) {
          const list = storageJsonGet<Array<Record<string, unknown>>>(
            LIBRARY_KEY,
            []
          );
          const next = [
            {
              document_id: data.document_id,
              filename: data.filename,
              status: data.status || "unknown",
              chunks_upserted: data.chunks_upserted,
              security_scan_passed: data.security_scan_passed,
              message: data.message,
              uploaded_at: Date.now(),
            },
            ...list.filter((d) => d.document_id !== data.document_id),
          ].slice(0, 50);
          storageJsonSet(LIBRARY_KEY, next);
          window.dispatchEvent(new Event("doc-library-updated"));
        }
      } catch {
        /* ignore */
      }

      const st = (data?.status || "").toLowerCase();
      const name = data?.filename ? ` (${data.filename})` : "";

      if (st === "quarantined") {
        pushToast(
          data?.message || `Document quarantined by security scan${name}.`,
          "warn"
        );
      } else if (st === "failed" || st === "rejected") {
        pushToast(data?.message || `Ingest failed${name}.`, "error");
      } else {
        const chunks =
          data?.chunks_upserted != null
            ? ` · ${data.chunks_upserted} chunks`
            : "";
        pushToast(
          data?.message || `Document indexed${name}${chunks}.`,
          "success"
        );
      }
      void refreshHealth();
    },
    [pushToast, refreshHealth]
  );

  const activeTabMeta = useMemo(
    () => TABS.find((t) => t.id === activeTab),
    [activeTab]
  );

  if (!authed) {
    const LoginComponent = LoginPage ?? LoginForm;
    return (
      <>
        <ToastHost />
        <LoginComponent
          onLoginSuccess={(token?: string) => {
            const t = token || readStoredToken() || "session";
            persistToken(t);
            setAuthed(true);
            pushToast("Signed in.", "success");
          }}
        />
      </>
    );
  }

  const qdrantState: HealthState = !health.reachable
    ? "bad"
    : health.qdrant_ok
      ? "ok"
      : "warn";
  const collectionState: HealthState = !health.reachable
    ? "bad"
    : health.collection_ready
      ? "ok"
      : "warn";
  const apiState: HealthState = health.reachable
    ? health.status === "ok" || health.status === "healthy"
      ? "ok"
      : "warn"
    : "bad";

  const shellDark =
    activeTab === "security" ||
    activeTab === "admin" ||
    activeTab === "audit" ||
    activeTab === "dashboard";
  const shellBg = shellDark
    ? "bg-slate-950 text-slate-100"
    : "bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100";
  const headerBg = shellDark
    ? "bg-slate-900/90 border-slate-800 backdrop-blur"
    : "bg-white/90 border-slate-200 shadow-sm backdrop-blur dark:bg-slate-900/90 dark:border-slate-800";
  const muted = shellDark
    ? "text-slate-400"
    : "text-slate-500 dark:text-slate-400";
  const card = shellDark
    ? "bg-slate-900/80 border-slate-800"
    : "bg-white border-slate-200 dark:bg-slate-900/80 dark:border-slate-800";

  const renderMain = () => {
    if (USE_PAGE_COMPONENTS) {
      switch (activeTab) {
        case "dashboard":
          return (
            <DashboardPage
              section="overview"
              onNavigate={(section) => {
                if (section === "chat") selectTab("chat");
                else if (section === "documents") selectTab("documents");
                else if (section === "security") selectTab("security");
                else if (section === "upload") selectTab("upload");
              }}
            />
          );
        case "chat":
          return <ChatPage onOpenDocument={openDocument} />;
        case "documents":
          return (
            <DocumentsPage
              selectedDocumentId={selectedDocId}
              onOpenDocument={openDocument}
            />
          );
        case "upload":
          return (
            <UploadPage
              onUploaded={() => {
                onUploadSuccess({
                  status: "indexed",
                  message: "Upload batch finished.",
                });
              }}
            />
          );
        case "security":
          return <SecurityPage onOpenDocument={openDocument} />;
        case "audit":
          return <AuditPage window="7d" />;
        case "settings":
          return <SettingsPage />;
        case "admin":
          return (
            <div className="space-y-4">
              {!authToken ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                  Admin APIs need a JWT. Open the key icon and paste a token from{" "}
                  <code className="text-xs">POST /api/v1/auth/login</code>.
                </div>
              ) : null}
              <DocumentsPanel />
              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-2">
                <EnterprisePanels defaultTab="documents" />
              </div>
            </div>
          );
        default:
          return (
            <NotFound
              onGoHome={() => selectTab("dashboard")}
              showThemeToggle={false}
            />
          );
      }
    }

    switch (activeTab) {
      case "chat":
        return <ChatPanel onOpenDocument={openDocument} />;
      case "upload":
        return (
          <>
            <UploadPanel
              onUploaded={() => {
                onUploadSuccess({
                  status: "indexed",
                  message: "Upload batch finished.",
                });
                selectTab("documents");
              }}
            />
            <DocumentsPanel />
          </>
        );
      case "security":
        return <SecurityPanel />;
      default:
        return <DocumentsPanel />;
    }
  };
    return (
    <div
      className={`flex min-h-screen flex-col font-sans transition-colors ${shellBg}`}
    >
      <ToastHost />

      <header className={`sticky top-0 z-50 border-b ${headerBg}`}>
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className={`rounded-xl border p-2 lg:hidden ${
                shellDark
                  ? "border-slate-700 text-slate-300"
                  : "border-slate-200 text-slate-600 dark:border-slate-700"
              }`}
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle navigation"
              aria-expanded={mobileNavOpen}
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md shadow-blue-500/20">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1
                  className={`truncate text-base font-bold tracking-tight sm:text-lg ${
                    shellDark ? "text-white" : "text-slate-900 dark:text-white"
                  }`}
                >
                  {APP_NAME}
                </h1>
                <span className="hidden rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-600 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300 sm:inline-block">
                  v{APP_VERSION}
                </span>
              </div>
              <p className={`truncate text-xs ${muted}`}>
                RAG · Ingest · Threat detection · Audit
                {activeTabMeta ? ` · ${activeTabMeta.label}` : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <nav
              className={`hidden max-w-none items-center gap-0.5 overflow-x-auto rounded-xl border p-1 md:flex ${
                shellDark
                  ? "border-slate-700 bg-slate-800/80"
                  : "border-slate-200/60 bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80"
              }`}
              role="tablist"
              aria-label="Primary"
            >
              {TABS.map((tab, idx) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  title={`${tab.label} (Alt+${idx + 1})`}
                  onClick={() => selectTab(tab.id)}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-medium transition-all lg:px-2.5 lg:text-sm ${
                    activeTab === tab.id
                      ? shellDark
                        ? "bg-slate-700 text-blue-300 shadow-sm"
                        : "bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-300"
                      : shellDark
                        ? "text-slate-400 hover:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                  }`}
                >
                  {tab.icon}
                  <span className="hidden xl:inline">{tab.label}</span>
                  <span className="xl:hidden">{tab.short}</span>
                </button>
              ))}
            </nav>

            <ThemeToggle compact />

            <button
              ref={authButtonRef}
              type="button"
              onClick={() => setShowAuthPanel((v) => !v)}
              className={`rounded-xl border p-2 text-sm ${
                shellDark
                  ? "border-slate-700 text-slate-300 hover:bg-slate-800"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700"
              } ${authToken ? "ring-1 ring-emerald-500/40" : ""}`}
              title="API bearer token"
              aria-label="Auth token"
              aria-expanded={showAuthPanel}
            >
              <KeyRound className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={signOut}
              className={`rounded-xl border p-2 text-sm ${
                shellDark
                  ? "border-slate-700 text-slate-300 hover:bg-slate-800"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700"
              }`}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {mobileNavOpen ? (
          <div
            className={`border-t px-4 py-2 md:hidden ${
              shellDark
                ? "border-slate-800 bg-slate-900"
                : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            }`}
          >
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                    activeTab === tab.id
                      ? "bg-blue-600 text-white"
                      : shellDark
                        ? "text-slate-300 hover:bg-slate-800"
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-300"
                  }`}
                >
                  {tab.icon}
                  {tab.short}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {showAuthPanel ? (
          <div
            ref={authPanelRef}
            className={`border-t px-4 py-3 sm:px-6 ${
              shellDark
                ? "border-slate-800 bg-slate-900"
                : "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
            }`}
          >
            <div className="mx-auto flex max-w-7xl flex-col items-stretch gap-2 sm:flex-row sm:items-center">
              <input
                type="password"
                value={tokenDraft}
                onChange={(e) => setTokenDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveToken();
                }}
                placeholder="Paste JWT access_token from POST /api/v1/auth/login"
                className={`flex-1 rounded-lg border px-3 py-2 text-sm ${
                  shellDark
                    ? "border-slate-700 bg-slate-950 text-slate-100"
                    : "border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                }`}
                autoComplete="off"
              />
              <button
                type="button"
                onClick={saveToken}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Save token
              </button>
              <button
                type="button"
                onClick={signOut}
                className={`inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm ${
                  shellDark
                    ? "border-slate-700 text-slate-300"
                    : "border-slate-200 text-slate-600 dark:border-slate-700"
                }`}
              >
                <LogOut className="h-3.5 w-3.5" />
                Clear / sign out
              </button>
            </div>
            <p className={`mx-auto mt-2 max-w-7xl text-[11px] ${muted}`}>
              Token is stored in this browser only. Press Esc to close.
            </p>
          </div>
        ) : null}
      </header>

      {toasts.length > 0 ? (
        <div
          className="pointer-events-none fixed right-4 top-20 z-[60] flex w-[min(100%-2rem,24rem)] flex-col gap-2"
          aria-live="polite"
        >
          {toasts.map((n) => (
            <div
              key={n.id}
              role="status"
              className={`pointer-events-auto flex items-start justify-between gap-3 rounded-xl border p-3 text-sm shadow-lg ${toastTone(
                n.type
              )}`}
            >
              <span className="min-w-0 flex-1 break-words">{n.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(n.id)}
                className="shrink-0 rounded-md p-1 opacity-60 hover:opacity-100"
                aria-label="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {!online ? (
        <div className="mx-auto mt-4 w-full max-w-7xl px-4 sm:px-6">
          <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-100 p-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
            <WifiOff className="h-4 w-4 shrink-0" />
            You are offline. Some features will be unavailable until connectivity
            returns.
          </div>
        </div>
      ) : null}

      {!health.reachable && !healthLoading ? (
        <div className="mx-auto mt-4 w-full max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            <span className="inline-flex flex-wrap items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0" />
              Cannot reach API at{" "}
              <code className="rounded bg-white/60 px-1 text-xs dark:bg-black/30">
                {apiBase}
              </code>
              . Set <code className="text-xs">VITE_API_URL</code> and{" "}
              <code className="text-xs">CORS_ORIGINS</code>.
              {health.error ? (
                <span className="text-xs opacity-80">({health.error})</span>
              ) : null}
            </span>
            <button
              type="button"
              onClick={() => void refreshHealth()}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs font-semibold dark:border-rose-800 dark:bg-rose-950"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        </div>
      ) : null}

      {health.reachable &&
      health.qdrant_ok &&
      health.collection_ready === false ? (
        <div className="mx-auto mt-4 w-full max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Vector collection is not ready. Upload documents or check Qdrant
            configuration.
          </div>
        </div>
      ) : null}

      <div className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-8 px-4 py-8 sm:px-6 lg:grid-cols-4">
        <main className="min-w-0 space-y-6 lg:col-span-3" role="tabpanel">
          <AppErrorBoundary onReset={() => selectTab("dashboard")}>
            <PageTransition transitionKey={activeTab}>
              {renderMain()}
            </PageTransition>
          </AppErrorBoundary>
        </main>

        <aside className="space-y-6">
          <div className={`space-y-4 rounded-2xl border p-6 shadow-sm ${card}`}>
            <div className="flex items-center justify-between">
              <h3
                className={`flex items-center gap-2 text-sm font-semibold ${
                  shellDark ? "text-white" : "text-slate-900 dark:text-white"
                }`}
              >
                <Activity className="h-4 w-4 text-blue-600" />
                <span>Pipeline health</span>
              </h3>
              <button
                type="button"
                onClick={() => void refreshHealth()}
                className={`rounded-lg p-1.5 ${
                  shellDark
                    ? "text-slate-400 hover:bg-slate-800 hover:text-white"
                    : "text-slate-400 hover:bg-slate-50 hover:text-slate-700"
                }`}
                title="Refresh"
                aria-label="Refresh health"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${healthLoading ? "animate-spin" : ""}`}
                />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {(
                [
                  {
                    label: "API",
                    icon: health.reachable ? (
                      <Wifi className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <WifiOff className="h-3.5 w-3.5 text-rose-400" />
                    ),
                    state: apiState,
                    value: healthLoading
                      ? "…"
                      : health.reachable
                        ? health.status || "online"
                        : "Down",
                  },
                  {
                    label: "Vector DB",
                    icon: <Database className="h-3.5 w-3.5 text-slate-400" />,
                    state: qdrantState,
                    value: !health.reachable
                      ? "Unknown"
                      : health.qdrant_ok
                        ? "Online"
                        : "Degraded",
                  },
                  {
                    label: "Collection",
                    icon: null as React.ReactNode,
                    state: collectionState,
                    value: !health.reachable
                      ? "Unknown"
                      : health.collection_ready
                        ? "Ready"
                        : "Not ready",
                  },
                ] as const
              ).map((row) => (
                <div
                  key={row.label}
                  className={`flex items-center justify-between rounded-xl border p-2.5 ${
                    shellDark
                      ? "border-slate-800 bg-slate-950/60"
                      : "border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60"
                  }`}
                >
                  <span
                    className={`inline-flex items-center gap-1.5 font-medium ${
                      shellDark ? "text-slate-400" : "text-slate-600"
                    }`}
                  >
                    {row.icon}
                    {row.label}
                  </span>
                  <span className="flex items-center gap-1 font-semibold">
                    <StatusDot state={row.state} />
                    <span>{row.value}</span>
                  </span>
                </div>
              ))}

              <div
                className={`flex items-center justify-between rounded-xl border p-2.5 ${
                  shellDark
                    ? "border-slate-800 bg-slate-950/60"
                    : "border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60"
                }`}
              >
                <span className="font-medium text-slate-500">Uptime</span>
                <span className="font-semibold">
                  {formatUptime(health.uptime_seconds)}
                </span>
              </div>

              {health.cpu_percent != null ? (
                <div
                  className={`flex items-center justify-between rounded-xl border p-2.5 ${
                    shellDark
                      ? "border-slate-800 bg-slate-950/60"
                      : "border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60"
                  }`}
                >
                  <span className="font-medium text-slate-500">CPU</span>
                  <span className="font-semibold">
                    {Math.round(health.cpu_percent)}%
                  </span>
                </div>
              ) : null}

              {health.memory_usage_mb != null ? (
                <div
                  className={`flex items-center justify-between rounded-xl border p-2.5 ${
                    shellDark
                      ? "border-slate-800 bg-slate-950/60"
                      : "border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60"
                  }`}
                >
                  <span className="font-medium text-slate-500">Memory</span>
                  <span className="font-semibold">
                    {Math.round(health.memory_usage_mb)} MB
                  </span>
                </div>
              ) : null}

              <div
                className={`flex items-center justify-between rounded-xl border p-2.5 ${
                  shellDark
                    ? "border-slate-800 bg-slate-950/60"
                    : "border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60"
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  Checked
                </span>
                <span className="font-semibold">
                  {formatCheckedAt(health.checkedAt)}
                </span>
              </div>
            </div>

            <p className={`break-all text-[10px] ${muted}`}>
              API: <code>{apiBase}</code>
              {authToken ? " · token set" : " · no token"}
              {!pageVisible ? " · paused" : ""}
            </p>
          </div>

          <div className="space-y-4 rounded-2xl bg-gradient-to-br from-blue-900 to-slate-900 p-6 text-white shadow-md">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-blue-200">
                Architecture stack
              </h3>
              <Cpu className="h-5 w-5 text-blue-400" />
            </div>
            <ul className="space-y-2 text-xs text-slate-300">
              {[
                "FastAPI API gateway",
                "Qdrant vector store",
                "RAG + security scan",
                "Auth / RBAC · Audit trail",
                "React + Tailwind",
              ].map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="text-[10px] text-slate-500">
              Shortcuts: Alt+1–{TABS.length} tabs · Esc close panels
            </p>
          </div>
        </aside>
      </div>

      <footer
        className={`border-t py-4 text-center text-xs ${
          shellDark
            ? "border-slate-800 bg-slate-900 text-slate-500"
            : "border-slate-200 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500"
        }`}
      >
        {APP_NAME} · FastAPI · Qdrant · v{APP_VERSION}
      </footer>
    </div>
  );
}