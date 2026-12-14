import 
/**
 * Settings page — appearance, API, session, security policies.
 * Path: frontend/src/components/pages/SettingsPage.tsx
 */
import React, { useCallback, useEffect, useState } from "react";
import {
  Settings,
  Palette,
  Server,
  KeyRound,
  Bell,
  Save,
  RefreshCw,
  CheckCircle2,
  Shield,
  ShieldAlert,
  UploadCloud,
  FileType,
} from "lucide-react";
import { ThemeToggle } from "../Common/ThemeToggle";
import { PageTransition } from "../Common/PageTransition";
import { ErrorBanner } from "../Common/ErrorBanner";
import { LoadingBlock } from "../Common/LoadingBlock";
import {
  STORAGE_KEYS,
  storageGet,
  storageSet,
  storageRemove,
} from "../utils/storage";
import { apiClient, getApiErrorMessage } from "../services/api";
import {
  getStoredTheme,
  setStoredTheme,
  resolveTheme,
  applyThemeClass,
  type ThemeMode,
} from "../Common/theme";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type SettingsTab =
  | "appearance"
  | "api"
  | "security"
  | "notifications"
  | "session";

export type SecuritySettings = {
  enforceScan?: boolean;
  quarantineOnDetection?: boolean;
  maxUploadSizeMb?: number;
  allowedMimeTypes?: string[];
};

export interface SettingsPageProps {
  onSaved?: () => void;
}

const TABS: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: "appearance", label: "Appearance", icon: <Palette className="h-4 w-4" /> },
  { id: "api", label: "API", icon: <Server className="h-4 w-4" /> },
  { id: "security", label: "Security", icon: <Shield className="h-4 w-4" /> },
  { id: "notifications", label: "Notifications", icon: <Bell className="h-4 w-4" /> },
  { id: "session", label: "Session", icon: <KeyRound className="h-4 w-4" /> },
];

const DEFAULT_MIME =
  "application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/csv,application/json";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function SettingsPage({ onSaved }: SettingsPageProps) {
  const [tab, setTab] = useState<SettingsTab>("appearance");

  const [apiBase, setApiBase] = useState(
    () =>
      storageGet("doc_intel_api_base", "local") ||
      (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ||
      (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(
        /\/$/,
        ""
      ) ||
      "http://localhost:8000"
  );
  const [tokenDraft, setTokenDraft] = useState(
    () =>
      storageGet(STORAGE_KEYS.ACCESS_TOKEN, "local") ||
      storageGet(STORAGE_KEYS.ACCESS_TOKEN, "session") ||
      ""
  );
  const [toastsEnabled, setToastsEnabled] = useState(
    () => storageGet("doc_intel_toasts", "local") !== "off"
  );
  const [autoRefresh, setAutoRefresh] = useState(
    () => storageGet("doc_intel_auto_refresh", "local") !== "off"
  );
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [healthLabel, setHealthLabel] = useState<string>("—");

  const [security, setSecurity] = useState<SecuritySettings>({
    enforceScan: true,
    quarantineOnDetection: true,
    maxUploadSizeMb: 50,
    allowedMimeTypes: DEFAULT_MIME.split(","),
  });
  const [securityLoading, setSecurityLoading] = useState(false);
  const [securityLoaded, setSecurityLoaded] = useState(false);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const probe = useCallback(async () => {
    try {
      const h = await apiClient.health({ timeoutMs: 5_000, skipAuth: true });
      const status =
        h && typeof h === "object"
          ? String((h as { status?: string }).status ?? "ok")
          : "ok";
      setHealthLabel(status);
    } catch (err) {
      setHealthLabel(getApiErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    void probe();
  }, [probe]);

  const loadSecurity = useCallback(async () => {
    setSecurityLoading(true);
    setError(null);
    try {
      const data = await apiClient
        .get<{
          settings?: SecuritySettings;
          data?: SecuritySettings;
        }>("/api/v1/settings/security")
        .catch(async () => {
          return apiClient.get<{
            settings?: SecuritySettings;
            data?: SecuritySettings;
          }>("/settings/security");
        });

      const next = data.settings ?? data.data ?? (data as SecuritySettings);
      if (next && typeof next === "object") {
        setSecurity({
          enforceScan: next.enforceScan ?? true,
          quarantineOnDetection: next.quarantineOnDetection ?? true,
          maxUploadSizeMb: next.maxUploadSizeMb ?? 50,
          allowedMimeTypes: next.allowedMimeTypes?.length
            ? next.allowedMimeTypes
            : DEFAULT_MIME.split(","),
        });
      }
      setSecurityLoaded(true);
    } catch (err) {
      setError(getApiErrorMessage(err));
      setSecurityLoaded(true);
    } finally {
      setSecurityLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "security" && !securityLoaded && !securityLoading) {
      void loadSecurity();
    }
  }, [tab, securityLoaded, securityLoading, loadSecurity]);

  const saveLocal = () => {
    storageSet(
      "doc_intel_api_base",
      apiBase.trim().replace(/\/$/, ""),
      "local"
    );
    storageSet("doc_intel_toasts", toastsEnabled ? "on" : "off", "local");
    storageSet(
      "doc_intel_auto_refresh",
      autoRefresh ? "on" : "off",
      "local"
    );

    const token = tokenDraft.trim();
    if (token) {
      storageSet(STORAGE_KEYS.ACCESS_TOKEN, token, "local");
      storageRemove(STORAGE_KEYS.ACCESS_TOKEN, "session");
    }
  };

  const saveSecurity = async () => {
    await apiClient
      .put("/api/v1/settings/security", security)
      .catch(() => apiClient.put("/settings/security", security));
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      saveLocal();
      if (tab === "security" || securityLoaded) {
        await saveSecurity();
      }
      setMessage("Settings saved.");
      onSaved?.();
      void probe();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const clearSession = () => {
    storageRemove(STORAGE_KEYS.ACCESS_TOKEN, "local");
    storageRemove(STORAGE_KEYS.ACCESS_TOKEN, "session");
    storageRemove(STORAGE_KEYS.REFRESH_TOKEN, "local");
    storageRemove(STORAGE_KEYS.REFRESH_TOKEN, "session");
    setTokenDraft("");
    setMessage(
      "Session cleared. Sign in again to continue authenticated calls."
    );
  };

  const applyTheme = (mode: ThemeMode) => {
    setThemeMode(mode);
    setStoredTheme(mode);
    applyThemeClass(resolveTheme(mode));
  };
    return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            <Settings className="h-7 w-7 text-sky-500" />
            Settings
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Appearance, API endpoint, security policies, and session
          </p>
        </div>
        <ThemeToggle compact className="shadow-sm" />
      </header>

      {error ? (
        <ErrorBanner message={error} onDismiss={() => setError(null)} />
      ) : null}
      {message ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {message}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition ${
              tab === t.id
                ? "border-sky-500 text-sky-600 dark:text-sky-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      <PageTransition transitionKey={`settings-${tab}`}>
        {tab === "appearance" ? (
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/50">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Theme
            </h2>
            <div className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  ["light", "Light"],
                  ["dark", "Dark"],
                  ["system", "System"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => applyTheme(id)}
                  className={`rounded-xl border px-3 py-3 text-sm font-medium transition ${
                    themeMode === id
                      ? "border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                      : "border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {tab === "api" ? (
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                API endpoint
              </h2>
              <button
                type="button"
                onClick={() => void probe()}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-sky-600"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Probe · {healthLabel}
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Base URL
              </label>
              <input
                value={apiBase}
                onChange={(e) => setApiBase(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                placeholder="http://localhost:8000"
              />
              <p className="mt-1 text-xs text-slate-500">
                Stored locally as{" "}
                <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                  doc_intel_api_base
                </code>
                . Reload after changing.
              </p>
            </div>
          </section>
        ) : null}

        {tab === "security" ? (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/80">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                <ShieldAlert className="h-4 w-4 text-rose-500" />
                Security policies
              </h2>
              <button
                type="button"
                disabled={securityLoading}
                onClick={() => void loadSecurity()}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-sky-600 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${securityLoading ? "animate-spin" : ""}`}
                />
                Reload
              </button>
            </div>

            {securityLoading && !securityLoaded ? (
              <div className="p-8">
                <LoadingBlock label="Loading security settings…" />
              </div>
            ) : (
              <div className="space-y-4 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 transition hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/40">
                    <input
                      type="checkbox"
                      checked={!!security.enforceScan}
                      onChange={(e) =>
                        setSecurity((s) => ({
                          ...s,
                          enforceScan: e.target.checked,
                        }))
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600"
                    />
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Enforce scan
                      </div>
                      <div className="text-xs text-slate-500">
                        Block or quarantine when threats are detected on upload.
                      </div>
                    </div>
                  </label>

                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 transition hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/40">
                    <input
                      type="checkbox"
                      checked={!!security.quarantineOnDetection}
                      onChange={(e) =>
                        setSecurity((s) => ({
                          ...s,
                          quarantineOnDetection: e.target.checked,
                        }))
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600"
                    />
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Quarantine on detection
                      </div>
                      <div className="text-xs text-slate-500">
                        Move suspicious uploads to quarantine for review.
                      </div>
                    </div>
                  </label>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
                    <UploadCloud className="h-3.5 w-3.5" />
                    Max upload size (MB)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1024}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    value={security.maxUploadSizeMb ?? ""}
                    onChange={(e) =>
                      setSecurity((s) => ({
                        ...s,
                        maxUploadSizeMb:
                          e.target.value === ""
                            ? undefined
                            : Number(e.target.value),
                      }))
                    }
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
                    <FileType className="h-3.5 w-3.5" />
                    Allowed MIME types
                  </label>
                  <input
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    placeholder="application/pdf,image/png,text/plain"
                    value={(security.allowedMimeTypes ?? []).join(",")}
                    onChange={(e) =>
                      setSecurity((s) => ({
                        ...s,
                        allowedMimeTypes: e.target.value
                          .split(",")
                          .map((x) => x.trim())
                          .filter(Boolean),
                      }))
                    }
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Comma-separated list of accepted content types.
                  </p>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy || securityLoading}
                    onClick={() => void loadSecurity()}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Reset
                  </button>
                </div>
              </div>
            )}
          </section>
        ) : null}

        {tab === "notifications" ? (
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/50">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Preferences
            </h2>
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-3 transition hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50">
              <span className="text-sm text-slate-700 dark:text-slate-200">
                Show toast notifications
              </span>
              <input
                type="checkbox"
                checked={toastsEnabled}
                onChange={(e) => setToastsEnabled(e.target.checked)}
                className="h-4 w-4 rounded"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-3 transition hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50">
              <span className="text-sm text-slate-700 dark:text-slate-200">
                Auto-refresh dashboard
              </span>
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="h-4 w-4 rounded"
              />
            </label>
          </section>
        ) : null}

        {tab === "session" ? (
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/50">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Access token
            </h2>
            <p className="text-xs text-slate-500">
              Paste a JWT from{" "}
              <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                POST /api/v1/auth/login
              </code>{" "}
              for admin APIs. Prefer signing in via the login page when
              available.
            </p>
            <textarea
              value={tokenDraft}
              onChange={(e) => setTokenDraft(e.target.value)}
              rows={4}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              placeholder="eyJhbGciOi…"
              autoComplete="off"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTokenDraft("")}
                className="text-xs text-rose-600 hover:text-rose-500 dark:text-rose-400"
              >
                Clear draft
              </button>
              <button
                type="button"
                onClick={clearSession}
                className="text-xs text-rose-600 hover:text-rose-500 dark:text-rose-400"
              >
                Clear stored session
              </button>
            </div>
          </section>
        ) : null}
      </PageTransition>

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-sky-500/20 hover:bg-sky-500 disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {busy ? "Saving…" : "Save settings"}
        </button>
      </div>
    </div>
  );
}

export default SettingsPage;