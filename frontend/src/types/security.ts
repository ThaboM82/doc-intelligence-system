/**
 * Security, scanning, and quarantine types — enterprise production-ready.
 * Path: frontend/src/components/types/security.ts
 *
 * Aligns with SecurityPage / security service and Settings security policies.
 */

import type {
  EntityId,
  ISODateTime,
  Paginated,
  PaginationParams,
  SortParams,
} from "./api";
import type { DocumentSecurityStatus, DocumentStatus } from "./document";
import type { Severity } from "./common";

// ---------------------------------------------------------------------------
// Threats & findings
// ---------------------------------------------------------------------------

export type ThreatSeverity = "low" | "medium" | "high" | "critical";

export type ThreatStatus =
  | "open"
  | "acknowledged"
  | "quarantined"
  | "released"
  | "deleted"
  | "false_positive"
  | "resolved"
  | "suppressed";

export type ThreatCategory =
  | "malware"
  | "ransomware"
  | "pua"
  | "phishing"
  | "exploit"
  | "policy_violation"
  | "suspicious_content"
  | "unknown"
  | string;

export interface ThreatIndicator {
  type: string;
  value: string;
  description?: string;
  source?: string;
  confidence?: number;
}

export interface SecurityThreat {
  id: string;
  document_id?: string;
  filename?: string;
  mime_type?: string;
  severity: ThreatSeverity;
  status: ThreatStatus;
  category?: ThreatCategory;
  engine?: string;
  signature?: string;
  cve?: string[];
  title?: string;
  description?: string;
  indicators?: ThreatIndicator[];
  detected_at?: ISODateTime;
  updated_at?: ISODateTime;
  resolved_at?: ISODateTime;
  resolved_by?: EntityId;
  acknowledged_at?: ISODateTime;
  acknowledged_by?: EntityId;
  assignee_id?: EntityId;
  notes?: string;
  score?: number;
  metadata?: Record<string, unknown>;
}

export interface ThreatUpdateRequest {
  status?: ThreatStatus;
  severity?: ThreatSeverity;
  assignee_id?: EntityId | null;
  notes?: string;
  category?: ThreatCategory;
}

export interface ThreatBulkAction {
  action:
    | "acknowledge"
    | "quarantine"
    | "release"
    | "delete"
    | "false_positive"
    | "resolve"
    | "assign";
  threat_ids: string[];
  assignee_id?: EntityId;
  notes?: string;
}

export interface ThreatBulkResult {
  succeeded: string[];
  failed: Array<{ id: string; error: string }>;
}

// ---------------------------------------------------------------------------
// Quarantine
// ---------------------------------------------------------------------------

export type QuarantineStatus =
  | "held"
  | "under_review"
  | "released"
  | "purged"
  | "expired";

export interface QuarantineItem {
  id: string;
  document_id?: string;
  filename?: string;
  mime_type?: string;
  size_bytes?: number;
  reason?: string;
  severity?: ThreatSeverity;
  status: QuarantineStatus;
  threat_id?: string;
  threat_ids?: string[];
  held_at?: ISODateTime;
  held_by?: EntityId;
  released_at?: ISODateTime;
  released_by?: EntityId;
  expires_at?: ISODateTime;
  reviewer_id?: EntityId;
  notes?: string;
  metadata?: Record<string, unknown>;
}

export interface QuarantineActionRequest {
  action: "release" | "purge" | "reassign" | "extend" | "review";
  ids: string[];
  notes?: string;
  assignee_id?: EntityId;
  /** Days to extend hold (for action=extend). */
  extend_days?: number;
}

export interface QuarantineActionResult {
  succeeded: string[];
  failed: Array<{ id: string; error: string }>;
}

// ---------------------------------------------------------------------------
// Scans
// ---------------------------------------------------------------------------

export type ScanStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "partial";

export type ScanScope = "document" | "selection" | "library" | "collection";

export interface SecurityScan {
  id: string;
  document_id?: string;
  document_ids?: string[];
  filename?: string;
  status: ScanStatus;
  scope?: ScanScope;
  engine?: string;
  engines?: string[];
  progress?: number;
  started_at?: ISODateTime;
  finished_at?: ISODateTime;
  queued_at?: ISODateTime;
  result?: DocumentSecurityStatus;
  threats_found?: number;
  files_scanned?: number;
  files_total?: number;
  error?: string;
  error_code?: string;
  triggered_by?: EntityId;
  details?: Record<string, unknown>;
}

export interface ScanRequest {
  document_ids?: string[];
  collection_id?: string;
  /** Full library rescan when true. */
  full?: boolean;
  engine?: string;
  engines?: string[];
  priority?: "low" | "normal" | "high";
  force?: boolean;
}

export interface ScanJob {
  job_id: string;
  status: ScanStatus;
  scope?: ScanScope;
  total?: number;
  completed?: number;
  failed?: number;
  threats_found?: number;
  created_at?: ISODateTime;
  finished_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Engines & detectors
// ---------------------------------------------------------------------------

export type ScanEngineStatus = "healthy" | "degraded" | "down" | "unknown";

export interface ScanEngineInfo {
  id: string;
  name: string;
  version?: string;
  status: ScanEngineStatus;
  last_heartbeat?: ISODateTime;
  signatures_version?: string;
  signatures_updated_at?: ISODateTime;
  capabilities?: string[];
  metadata?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Policies (settings)
// ---------------------------------------------------------------------------

export type UploadPolicyAction = "allow" | "block" | "quarantine" | "scan";

export interface MimePolicyRule {
  mime_type: string;
  action: UploadPolicyAction;
  max_size_mb?: number;
}

export interface SecuritySettings {
  enforceScan?: boolean;
  quarantineOnDetection?: boolean;
  quarantineOnSuspicious?: boolean;
  maxUploadSizeMb?: number;
  allowedMimeTypes?: string[];
  blockedMimeTypes?: string[];
  mimeRules?: MimePolicyRule[];
  blockOnCritical?: boolean;
  blockOnHigh?: boolean;
  notifyOnDetection?: boolean;
  notifyEmails?: string[];
  retentionDays?: number;
  quarantineRetentionDays?: number;
  autoReleaseClean?: boolean;
  requireReviewForRelease?: boolean;
  scanTimeoutSec?: number;
  defaultEngines?: string[];
  allowSkipScanRoles?: string[];
}

export interface SecuritySettingsUpdate extends Partial<SecuritySettings> {}

export interface SecurityPolicyValidation {
  valid: boolean;
  errors?: string[];
  warnings?: string[];
}

// ---------------------------------------------------------------------------
// Allow / deny lists
// ---------------------------------------------------------------------------

export type ListEntryType = "hash" | "filename" | "mime" | "domain" | "yara";

export interface SecurityListEntry {
  id: string;
  list: "allow" | "deny";
  type: ListEntryType;
  value: string;
  note?: string;
  created_at?: ISODateTime;
  created_by?: EntityId;
  expires_at?: ISODateTime;
}

export interface SecurityListEntryCreate {
  list: "allow" | "deny";
  type: ListEntryType;
  value: string;
  note?: string;
  expires_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Lists & overview
// ---------------------------------------------------------------------------

export interface SecurityThreatQuery extends PaginationParams, SortParams {
  q?: string;
  severity?: ThreatSeverity | ThreatSeverity[];
  status?: ThreatStatus | ThreatStatus[];
  category?: ThreatCategory | ThreatCategory[];
  document_id?: string;
  engine?: string;
  assignee_id?: EntityId;
  from?: ISODateTime;
  to?: ISODateTime;
}

export interface SecurityThreatList
  extends Partial<Paginated<SecurityThreat>> {
  items: SecurityThreat[];
  total?: number;
  page?: number;
  page_size?: number;
  has_more?: boolean;
}

export interface QuarantineQuery extends PaginationParams, SortParams {
  q?: string;
  status?: QuarantineStatus | QuarantineStatus[];
  severity?: ThreatSeverity | ThreatSeverity[];
  from?: ISODateTime;
  to?: ISODateTime;
}

export interface QuarantineList
  extends Partial<Paginated<QuarantineItem>> {
  items: QuarantineItem[];
  total?: number;
}

export interface ScanListQuery extends PaginationParams, SortParams {
  status?: ScanStatus | ScanStatus[];
  document_id?: string;
  from?: ISODateTime;
  to?: ISODateTime;
}

export interface SecurityOverview {
  open_threats: number;
  critical_open: number;
  high_open?: number;
  quarantined: number;
  scans_24h: number;
  scans_running?: number;
  clean_rate?: number;
  mean_time_to_resolve_hours?: number;
  last_scan_at?: ISODateTime;
  engines_healthy?: number;
  engines_total?: number;
  generated_at?: ISODateTime;
  by_severity?: Array<{ severity: ThreatSeverity; count: number }>;
  by_status?: Array<{ status: ThreatStatus; count: number }>;
  trend_7d?: Array<{ date: string; open: number; resolved: number }>;
}

// ---------------------------------------------------------------------------
// Alerts / notifications
// ---------------------------------------------------------------------------

export type SecurityAlertChannel = "email" | "webhook" | "in_app" | "slack";

export interface SecurityAlertRule {
  id: string;
  name: string;
  enabled: boolean;
  min_severity?: ThreatSeverity;
  categories?: ThreatCategory[];
  channels: SecurityAlertChannel[];
  recipients?: string[];
  webhook_url?: string;
  cooldown_minutes?: number;
  created_at?: ISODateTime;
  updated_at?: ISODateTime;
}

export interface SecurityAlertRuleUpdate extends Partial<Omit<SecurityAlertRule, "id">> {}

// ---------------------------------------------------------------------------
// Audit (security-scoped)
// ---------------------------------------------------------------------------

export type SecurityAuditAction =
  | "threat_acknowledged"
  | "threat_resolved"
  | "threat_false_positive"
  | "quarantine_held"
  | "quarantine_released"
  | "quarantine_purged"
  | "scan_started"
  | "scan_completed"
  | "policy_updated"
  | "list_entry_added"
  | "list_entry_removed"
  | string;

export interface SecurityAuditEvent {
  id: string;
  action: SecurityAuditAction;
  actor_id?: EntityId;
  actor_name?: string;
  target_type?: "threat" | "quarantine" | "scan" | "policy" | "list" | string;
  target_id?: string;
  at?: ISODateTime;
  detail?: string;
  metadata?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Document bridge
// ---------------------------------------------------------------------------

export interface SecuredDocumentRef {
  document_id: string;
  filename?: string;
  status?: DocumentStatus;
  security_status?: DocumentSecurityStatus;
  threat_count?: number;
  last_scanned_at?: ISODateTime;
  quarantine_id?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SEVERITY_RANK: Record<ThreatSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function threatSeverityRank(severity: ThreatSeverity): number {
  return SEVERITY_RANK[severity] ?? 0;
}

export function isThreatOpen(threat: SecurityThreat | null | undefined): boolean {
  if (!threat) return false;
  return (
    threat.status === "open" ||
    threat.status === "acknowledged" ||
    threat.status === "quarantined"
  );
}

export function isQuarantineActive(
  item: QuarantineItem | null | undefined
): boolean {
  if (!item) return false;
  return item.status === "held" || item.status === "under_review";
}

export function securityStatusTone(
  status: DocumentSecurityStatus | string | undefined
): Severity {
  switch (status) {
    case "clean":
      return "success";
    case "suspicious":
      return "warning";
    case "malicious":
      return "error";
    case "skipped":
      return "info";
    default:
      return "info";
  }
}

export function threatSeverityTone(severity: ThreatSeverity): Severity {
  switch (severity) {
    case "low":
      return "info";
    case "medium":
      return "warning";
    case "high":
      return "error";
    case "critical":
      return "critical";
    default:
      return "info";
  }
}