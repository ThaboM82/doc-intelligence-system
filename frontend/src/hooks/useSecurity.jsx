import React, { useState, useEffect, useCallback } from "react";
import {
  ShieldAlert,
  Lock,
  FileLock2,
  Activity,
  RefreshCw,
  Download,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import { PageHeader } from "../components/Common/PageHeader";
import LoadingSpinner from "../components/Common/LoadingSpinner";
import ErrorState from "../components/Common/ErrorState";
import SecurityDashboard from "../components/Security/SecurityDashboard";
import QuarantineTable from "../components/Security/QuarantineTable";
import ThreatEventsTable from "../components/Security/ThreatEventsTable";
import ComplianceStatus from "../components/enterprise/ComplianceStatus";
import { useSecurity } from "./useSecurity";

const SecurityPage = () => {
  const [activeTab, setActiveTab] = useState("overview");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSynced, setLastSynced] = useState(() => new Date());
  const [confirm, setConfirm] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);

  const {
    metrics,
    threats,
    quarantinedItems,
    isLoading,
    error,
    actionError,
    quarantineLoading,
    fetchSecurityData,
    exportAuditLogs,
    releaseItem,
    deleteItem,
  } = useSecurity();

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchSecurityData();
      setLastSynced(new Date());
    } catch (err) {
      console.error("Failed to refresh security data:", err);
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchSecurityData]);

  // Enterprise polling (60s)
  useEffect(() => {
    const interval = setInterval(() => {
      void fetchSecurityData().then(() => setLastSynced(new Date()));
    }, 60_000);
    return () => clearInterval(interval);
  }, [fetchSecurityData]);

  const openReleaseConfirm = useCallback((item) => {
    setConfirm({
      type: "release",
      id: item.id,
      fileName: item.fileName,
    });
  }, []);

  const openDeleteConfirm = useCallback((item) => {
    setConfirm({
      type: "delete",
      id: item.id,
      fileName: item.fileName,
    });
  }, []);

  const runConfirmedAction = useCallback(async () => {
    if (!confirm || !releaseItem || !deleteItem) return;
    setActionBusy(true);
    try {
      if (confirm.type === "release") {
        await releaseItem({ id: confirm.id, fileName: confirm.fileName });
      } else {
        await deleteItem({ id: confirm.id, fileName: confirm.fileName });
      }
      setConfirm(null);
      setLastSynced(new Date());
    } catch (err) {
      console.error("Quarantine action failed:", err);
      // actionError is set inside the hook
    } finally {
      setActionBusy(false);
    }
  }, [confirm, releaseItem, deleteItem]);

  if (isLoading && !metrics) {
    return (
      <div className="flex h-96 w-full items-center justify-center">
        <LoadingSpinner
          size="lg"
          message="Loading enterprise security telemetry..."
        />
      </div>
    );
  }

  if (error && !metrics && !(quarantinedItems?.length)) {
    return (
      <div className="p-6">
        <ErrorState
          title="Security Telemetry Error"
          message={error}
          onRetry={handleRefresh}
        />
      </div>
    );
  }

  const heldCount = quarantinedItems?.length ?? 0;
  const threatCount = threats?.length ?? 0;

  return (
    <div className="space-y-6 p-6">
      {/* Page Header with Actions */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <PageHeader
          title="Security & Governance Operations"
          subtitle={`Last synced: ${lastSynced.toLocaleTimeString()} | Active Threat Protection: Online`}
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
            title="Refresh Security Telemetry"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void exportAuditLogs?.()}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
          >
            <Download className="h-4 w-4" />
            Export Audit Log
          </button>
        </div>
      </div>

      {(error || actionError) && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100"
        >
          {actionError || error}
          <button
            type="button"
            className="ml-3 underline"
            onClick={() => void handleRefresh()}
          >
            Retry
          </button>
        </div>
      )}

      {/* Security Status Banner */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="rounded-lg bg-emerald-500/10 p-3 text-emerald-400">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-400">DLP Firewall</p>
            <p className="text-lg font-bold text-slate-100">
              Active &amp; Enforcing
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="rounded-lg bg-amber-500/10 p-3 text-amber-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-400">Quarantine Queue</p>
            <p className="text-lg font-bold text-slate-100">
              {heldCount} Items Held
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="rounded-lg bg-indigo-500/10 p-3 text-indigo-400">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-400">
              Threat Events (24h)
            </p>
            <p className="text-lg font-bold text-slate-100">
              {threatCount} Detected
            </p>
          </div>
        </div>
      </div>

      {/* Enterprise Navigation Tabs */}
      <div className="border-b border-slate-800">
        <nav className="-mb-px flex space-x-8" aria-label="Security sections">
          {[
            ["overview", "Overview Dashboard", ShieldAlert],
            ["threats", "Threat Events", Activity],
            ["quarantine", "Quarantine Manager", FileLock2],
            ["compliance", "Compliance & Audit", Lock],
          ].map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-2 border-b-2 pb-4 text-sm font-medium transition ${
                activeTab === id
                  ? "border-indigo-500 text-indigo-400"
                  : "border-transparent text-slate-400 hover:border-slate-600 hover:text-slate-300"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Content */}
      <div className="mt-6">
        {activeTab === "overview" && <SecurityDashboard data={metrics} />}
        {activeTab === "threats" && (
          <ThreatEventsTable events={threats} onRefresh={handleRefresh} />
        )}
        {activeTab === "quarantine" && (
          <QuarantineTable
            items={quarantinedItems}
            loading={quarantineLoading || isRefreshing}
            onRelease={openReleaseConfirm}
            onDelete={openDeleteConfirm}
            onUpdate={handleRefresh}
          />
        )}
        {activeTab === "compliance" && <ComplianceStatus />}
      </div>

      {/* Confirm release / delete */}
      {confirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quarantine-confirm-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-xl">
            <h2
              id="quarantine-confirm-title"
              className="text-base font-semibold text-slate-100"
            >
              {confirm.type === "release"
                ? "Release from quarantine"
                : "Delete quarantined record"}
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              {confirm.type === "release"
                ? `Release “${confirm.fileName || confirm.id}” and allow indexing? This writes a DOCUMENT_RELEASED audit event.`
                : `Permanently remove “${confirm.fileName || confirm.id}” from quarantine? This cannot be undone from the UI.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setConfirm(null)}
                className="rounded-lg border border-slate-600 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void runConfirmedAction()}
                className={`rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${
                  confirm.type === "release"
                    ? "bg-indigo-600 hover:bg-indigo-500"
                    : "bg-red-600 hover:bg-red-500"
                }`}
              >
                {actionBusy
                  ? "Working…"
                  : confirm.type === "release"
                    ? "Release"
                    : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SecurityPage;