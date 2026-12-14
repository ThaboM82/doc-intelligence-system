/**
 * Security & Governance Operations page.
 * Path: frontend/src/components/pages/SecurityPage.tsx
 *
 * - Overview / threats / quarantine / compliance tabs
 * - Auto-refresh telemetry
 * - Quarantine release/delete with ConfirmDialog + AuditService.recordEvent
 * - Toast feedback via shared toast store
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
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
import PageHeader from "../Common/PageHeader";
import LoadingSpinner from "../Common/LoadingSpinner";
import ErrorState from "../Common/ErrorState";
import ConfirmDialog from "../Common/ConfirmDialog";
import { toast } from "../Common/toast";
import SecurityDashboard from "../Security/SecurityDashboard";
import QuarantineTable from "../Security/QuarantineTable";
import ThreatEventsTable from "../Security/ThreatEventsTable";
import ComplianceStatus from "../enterprise/ComplianceStatus";
import { useSecurity } from "../hooks/useSecurity";
import AuditService, {
  getApiErrorMessage,
  type AuditAction,
} from "../services/audit";
import SecurityService from "../services/security";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type SecurityTab = "overview" | "threats" | "quarantine" | "compliance";

type QuarantineActionKind = "release" | "delete";

interface PendingQuarantineAction {
  kind: QuarantineActionKind;
  id: string;
  filename?: string;
  documentId?: string;
}

export interface SecurityPageProps {
  /** Optional: jump to a tab on mount (e.g. deep link). */
  initialTab?: SecurityTab;
  /** Auto-refresh interval ms (default 60s). Set 0 to disable. */
  refreshIntervalMs?: number;
  className?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const SecurityPage: React.FC<SecurityPageProps> = ({
  initialTab = "overview",
  refreshIntervalMs = 60_000,
  className = "",
}) => {
  const [activeTab, setActiveTab] = useState<SecurityTab>(initialTab);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSynced, setLastSynced] = useState(() => new Date());
  const [actionBusy, setActionBusy] = useState(false);
  const [pending, setPending] = useState<PendingQuarantineAction | null>(null);

  const {
    metrics,
    threats,
    quarantinedItems,
    isLoading,
    error,
    fetchSecurityData,
    exportAuditLogs,
  } = useSecurity();

  // -------------------------------------------------------------------------
  // Data refresh
  // -------------------------------------------------------------------------

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchSecurityData();
      setLastSynced(new Date());
    } catch (err) {
      console.error("Failed to refresh security data:", err);
      toast.error(getApiErrorMessage(err) || "Failed to refresh security data.");
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchSecurityData]);

  useEffect(() => {
    if (!refreshIntervalMs || refreshIntervalMs < 5_000) return;
    const interval = setInterval(() => {
      void fetchSecurityData()
        .then(() => setLastSynced(new Date()))
        .catch(() => {
          /* keep previous data */
        });
    }, refreshIntervalMs);
    return () => clearInterval(interval);
  }, [fetchSecurityData, refreshIntervalMs]);

  // -------------------------------------------------------------------------
  // Audit helper (never blocks UX)
  // -------------------------------------------------------------------------

  const logAudit = useCallback(
    async (input: {
      action: AuditAction;
      success: boolean;
      documentId?: string;
      filename?: string;
      message?: string;
      metadata?: Record<string, unknown>;
    }) => {
      await AuditService.recordEvent({
        action: input.action,
        severity: input.success ? "info" : "high",
        success: input.success,
        message: input.message,
        resource: input.documentId
          ? {
              type: "document",
              id: String(input.documentId),
              name: input.filename,
            }
          : undefined,
        metadata: {
          filename: input.filename,
          ...input.metadata,
        },
      });
    },
    []
  );

  // -------------------------------------------------------------------------
  // Quarantine actions
  // -------------------------------------------------------------------------

  const requestRelease = useCallback(
    (item: { id: string; filename?: string; document_id?: string }) => {
      setPending({
        kind: "release",
        id: item.id,
        filename: item.filename,
        documentId: item.document_id,
      });
    },
    []
  );

  const requestDelete = useCallback(
    (item: { id: string; filename?: string; document_id?: string }) => {
      setPending({
        kind: "delete",
        id: item.id,
        filename: item.filename,
        documentId: item.document_id,
      });
    },
    []
  );

  const cancelPending = useCallback(() => {
    if (actionBusy) return;
    setPending(null);
  }, [actionBusy]);

  const confirmPending = useCallback(async () => {
    if (!pending) return;
    setActionBusy(true);
    const { kind, id, filename, documentId } = pending;
    const action: AuditAction =
      kind === "release" ? "quarantine.release" : "quarantine.delete";

    try {
      if (kind === "release") {
        await SecurityService.releaseQuarantine(id);
        toast.success(
          filename
            ? `Released “${filename}” from quarantine.`
            : "Item released from quarantine."
        );
      } else {
        await SecurityService.deleteQuarantine(id);
        toast.success(
          filename
            ? `Permanently deleted “${filename}”.`
            : "Quarantine item deleted."
        );
      }

      await logAudit({
        action,
        success: true,
        documentId,
        filename,
        message:
          kind === "release"
            ? `Quarantine release: ${filename || id}`
            : `Quarantine delete: ${filename || id}`,
        metadata: { quarantine_id: id },
      });

      setPending(null);
      await fetchSecurityData();
      setLastSynced(new Date());
    } catch (err) {
      const message = getApiErrorMessage(err);
      toast.error(message || `Failed to ${kind} quarantine item.`);
      await logAudit({
        action,
        success: false,
        documentId,
        filename,
        message: message || `Quarantine ${kind} failed`,
        metadata: { quarantine_id: id },
      });
    } finally {
      setActionBusy(false);
    }
  }, [pending, logAudit, fetchSecurityData]);

  const handleExportAudit = useCallback(async () => {
    try {
      await exportAuditLogs();
      toast.success("Audit export started.");
    } catch (err) {
      toast.error(getApiErrorMessage(err) || "Failed to export audit log.");
    }
  }, [exportAuditLogs]);

  // -------------------------------------------------------------------------
  // Derived UI
  // -------------------------------------------------------------------------

  const quarantineCount = quarantinedItems?.length ?? 0;
  const threatCount = threats?.length ?? 0;

  const subtitle = useMemo(
    () =>
      `Last synced: ${lastSynced.toLocaleTimeString()} · Active Threat Protection: Online`,
    [lastSynced]
  );

  const confirmCopy = useMemo(() => {
    if (!pending) {
      return {
        title: "",
        description: "",
        confirmLabel: "Confirm",
        tone: "default" as const,
      };
    }
    if (pending.kind === "release") {
      return {
        title: "Release from quarantine?",
        description: pending.filename
          ? `“${pending.filename}” will be restored to the document library and made available again.`
          : "This item will be restored to the document library.",
        confirmLabel: "Release",
        tone: "default" as const,
      };
    }
    return {
      title: "Permanently delete quarantined item?",
      description: pending.filename
        ? `“${pending.filename}” will be permanently deleted. This cannot be undone.`
        : "This quarantined item will be permanently deleted. This cannot be undone.",
      confirmLabel: "Delete permanently",
      tone: "danger" as const,
    };
  }, [pending]);

  // -------------------------------------------------------------------------
  // Loading / error
  // -------------------------------------------------------------------------

  if (isLoading && !metrics) {
    return (
      <div className="flex h-96 w-full items-center justify-center">
        <LoadingSpinner
          size="lg"
          message="Loading enterprise security telemetry…"
        />
      </div>
    );
  }

  if (error && !metrics) {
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

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div className={`space-y-6 p-6 ${className}`}>
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <PageHeader
          title="Security & Governance Operations"
          subtitle={subtitle}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
            title="Refresh security telemetry"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleExportAudit()}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
          >
            <Download className="h-4 w-4" />
            Export Audit Log
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
          Partial telemetry error: {error}{" "}
          <button
            type="button"
            className="underline hover:text-white"
            onClick={() => void handleRefresh()}
          >
            Retry
          </button>
        </div>
      ) : null}

      {/* Status cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="rounded-lg bg-emerald-500/10 p-3 text-emerald-400">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-400">DLP Firewall</p>
            <p className="text-lg font-bold text-slate-100">Active & Enforcing</p>
          </div>
        </div>
        <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="rounded-lg bg-amber-500/10 p-3 text-amber-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-400">Quarantine Queue</p>
            <p className="text-lg font-bold text-slate-100">
              {quarantineCount} Items Held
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

      {/* Tabs */}
      <div className="border-b border-slate-800">
        <nav
          className="-mb-px flex flex-wrap gap-x-8 gap-y-2"
          aria-label="Security sections"
        >
          {(
            [
              {
                id: "overview" as const,
                label: "Overview Dashboard",
                icon: ShieldAlert,
              },
              {
                id: "threats" as const,
                label: "Threat Events",
                icon: Activity,
              },
              {
                id: "quarantine" as const,
                label: "Quarantine Manager",
                icon: FileLock2,
              },
              {
                id: "compliance" as const,
                label: "Compliance & Audit",
                icon: Lock,
              },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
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
              {id === "quarantine" && quarantineCount > 0 ? (
                <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  {quarantineCount}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab panels */}
      <div className="mt-6">
        {activeTab === "overview" ? (
          <SecurityDashboard data={metrics} />
        ) : null}

        {activeTab === "threats" ? (
          <ThreatEventsTable events={threats} onRefresh={handleRefresh} />
        ) : null}

        {activeTab === "quarantine" ? (
          <QuarantineTable
            items={quarantinedItems}
            onUpdate={handleRefresh}
            onRelease={requestRelease}
            onDelete={requestDelete}
            busy={actionBusy}
          />
        ) : null}

        {activeTab === "compliance" ? (
          <ComplianceStatus onExportAudit={() => void handleExportAudit()} />
        ) : null}
      </div>

      {/* Confirm sensitive quarantine actions */}
      <ConfirmDialog
        open={pending != null}
        title={confirmCopy.title}
        description={confirmCopy.description}
        confirmLabel={confirmCopy.confirmLabel}
        cancelLabel="Cancel"
        tone={confirmCopy.tone}
        busy={actionBusy}
        onConfirm={() => void confirmPending()}
        onCancel={cancelPending}
      />
    </div>
  );
};

export default SecurityPage;