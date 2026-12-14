/**
 * Analytics / metrics types — enterprise production-ready.
 * Path: frontend/src/components/types/analytics.ts
 *
 * Aligns with frontend/src/services/analytics.ts and dashboard panels.
 */

import type {
  DateRange,
  EntityId,
  ISODateTime,
  PaginationParams,
  RelativeWindow,
  SortParams,
} from "./api";

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

export type TimeGranularity =
  | "minute"
  | "hour"
  | "day"
  | "week"
  | "month"
  | "quarter"
  | "year";

/** Relative windows supported by analytics APIs (extends shared RelativeWindow). */
export type AnalyticsWindow = RelativeWindow | "15m" | "48h" | "all";

export interface AnalyticsDateRange extends DateRange {
  /** Relative window, e.g. 7d, 30d, 90d, 12m */
  window?: AnalyticsWindow;
  granularity?: TimeGranularity;
  /** IANA timezone for bucket alignment (default UTC). */
  timezone?: string;
}

export interface ResolvedPeriod {
  from: ISODateTime;
  to: ISODateTime;
}

// ---------------------------------------------------------------------------
// KPI overview
// ---------------------------------------------------------------------------

export interface AnalyticsOverview {
  total_documents: number;
  total_chunks: number;
  total_queries: number;
  active_users_24h: number;
  ingestion_success_rate: number;
  avg_query_latency_ms: number;
  storage_bytes: number;
  /** Optional extended KPIs */
  failed_ingestions?: number;
  p95_query_latency_ms?: number;
  p99_query_latency_ms?: number;
  unique_documents_queried?: number;
  period?: ResolvedPeriod;
  generated_at?: ISODateTime;
  /** Optional extra KPIs from the backend. */
  extra?: Record<string, number>;
}

/** KPI with current value, previous period, and relative change. */
export interface MetricDelta {
  current: number;
  previous: number;
  /** (current - previous) / |previous| ; null if previous is 0 and current !== 0 */
  change_ratio: number | null;
  change_abs: number;
  /** Prefer higher = good (default) or lower = good (latency, errors). */
  direction?: "up_good" | "down_good" | "neutral";
}

export type OverviewDeltaKey =
  | "total_documents"
  | "total_chunks"
  | "total_queries"
  | "active_users_24h"
  | "ingestion_success_rate"
  | "avg_query_latency_ms"
  | "storage_bytes";

export type OverviewDeltas = {
  [K in OverviewDeltaKey]: MetricDelta;
} & Record<string, MetricDelta>;

export interface AnalyticsOverviewCompare {
  current: AnalyticsOverview;
  previous: AnalyticsOverview;
  deltas: OverviewDeltas;
}

// ---------------------------------------------------------------------------
// Time series & trends
// ---------------------------------------------------------------------------

export interface TimeSeriesPoint {
  /** Bucket start (ISO) or epoch ms depending on API. Prefer ISO. */
  t: string | number;
  value: number;
  label?: string;
  /** Optional secondary metric (e.g. error rate alongside volume). */
  value2?: number;
}

export interface NamedSeries {
  key: string;
  label?: string;
  points: TimeSeriesPoint[];
  unit?: string;
  color?: string;
  /** Stacking / chart hints for UI. */
  stack?: string;
  chart_type?: "line" | "bar" | "area" | "step";
}

export interface AnalyticsTrends {
  granularity: TimeGranularity;
  period: ResolvedPeriod;
  series: NamedSeries[];
  generated_at?: ISODateTime;
}

export interface HistogramBin {
  start: number;
  end: number;
  count: number;
  label?: string;
}

export interface LatencyHistogram {
  period: ResolvedPeriod;
  unit: "ms";
  bins: HistogramBin[];
  p50?: number;
  p90?: number;
  p95?: number;
  p99?: number;
  max?: number;
  generated_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Usage / search / RAG / cost
// ---------------------------------------------------------------------------

export interface UsageByUser {
  user_id: string;
  label?: string;
  queries: number;
  documents?: number;
  tokens?: number;
  last_active_at?: ISODateTime;
}

export interface UsageByEndpoint {
  path: string;
  method?: string;
  count: number;
  avg_latency_ms?: number;
  error_rate?: number;
}

export interface AnalyticsUsage {
  period: ResolvedPeriod;
  by_user?: UsageByUser[];
  by_endpoint?: UsageByEndpoint[];
  by_day?: TimeSeriesPoint[];
  by_hour?: TimeSeriesPoint[];
  total_api_calls?: number;
  total_tokens?: number;
  unique_users?: number;
  generated_at?: ISODateTime;
}

export interface TopQueryRow {
  query: string;
  count: number;
  avg_score?: number;
  avg_latency_ms?: number;
  zero_result_share?: number;
}

export interface TopDocumentRow {
  document_id: string;
  title?: string;
  filename?: string;
  hits: number;
  avg_score?: number;
}

export interface SearchAnalytics {
  period: ResolvedPeriod;
  total_searches: number;
  avg_latency_ms?: number;
  zero_result_rate?: number;
  top_queries?: TopQueryRow[];
  top_documents?: TopDocumentRow[];
  by_day?: TimeSeriesPoint[];
  generated_at?: ISODateTime;
}

export interface RagFeedbackCounts {
  up: number;
  down: number;
  neutral?: number;
}

export interface RagByModel {
  model: string;
  count: number;
  avg_latency_ms?: number;
  avg_tokens?: number;
  cost?: number;
}

export interface RagAnalytics {
  period: ResolvedPeriod;
  total_queries: number;
  avg_latency_ms?: number;
  avg_citations?: number;
  avg_confidence?: number;
  feedback?: RagFeedbackCounts;
  by_model?: RagByModel[];
  by_day?: TimeSeriesPoint[];
  stream_share?: number;
  generated_at?: ISODateTime;
}

export interface CostByModel {
  model: string;
  cost: number;
  tokens?: number;
  requests?: number;
}

export interface CostAnalytics {
  period: ResolvedPeriod;
  currency?: string;
  total_cost: number;
  embedding_cost?: number;
  llm_cost?: number;
  storage_cost?: number;
  other_cost?: number;
  by_day?: TimeSeriesPoint[];
  by_model?: CostByModel[];
  generated_at?: ISODateTime;
}

export interface AuditAnalyticsSummary {
  period: ResolvedPeriod;
  total_events: number;
  failed_auth_count: number;
  by_action?: Array<{ key: string; count: number }>;
  by_severity?: Array<{ key: string; count: number }>;
  by_actor?: Array<{ actor_id: string; label?: string; count: number }>;
  by_day?: TimeSeriesPoint[];
  generated_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Ingestion / pipeline
// ---------------------------------------------------------------------------

export type PipelineStage =
  | "upload"
  | "scan"
  | "parse"
  | "chunk"
  | "embed"
  | "index"
  | "done"
  | "failed";

export interface PipelineStageStats {
  stage: PipelineStage;
  count: number;
  avg_duration_ms?: number;
  error_count?: number;
}

export interface IngestionAnalytics {
  period: ResolvedPeriod;
  documents_received: number;
  documents_indexed: number;
  documents_failed: number;
  success_rate: number;
  avg_e2e_ms?: number;
  stages?: PipelineStageStats[];
  by_day?: TimeSeriesPoint[];
  by_mime?: Array<{ mime_type: string; count: number; failed?: number }>;
  generated_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

export interface StorageAnalytics {
  period?: ResolvedPeriod;
  total_bytes: number;
  document_bytes?: number;
  index_bytes?: number;
  by_collection?: Array<{
    collection_id: string;
    label?: string;
    bytes: number;
    documents?: number;
  }>;
  growth_by_day?: TimeSeriesPoint[];
  generated_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Retention / cohorts (optional enterprise)
// ---------------------------------------------------------------------------

export interface RetentionCohort {
  cohort: string;
  size: number;
  /** retention[i] = share still active in period i */
  retention: number[];
}

export interface RetentionAnalytics {
  granularity: TimeGranularity;
  cohorts: RetentionCohort[];
  generated_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Realtime / live snapshot
// ---------------------------------------------------------------------------

export interface LiveAnalyticsSnapshot {
  active_sessions: number;
  queries_per_minute: number;
  ingest_queue_depth?: number;
  error_rate_5m?: number;
  avg_latency_ms_5m?: number;
  as_of: ISODateTime;
}

// ---------------------------------------------------------------------------
// Alerts (analytics-driven)
// ---------------------------------------------------------------------------

export type AnalyticsAlertSeverity = "info" | "warn" | "critical";

export type AnalyticsAlertStatus = "open" | "ack" | "resolved";

export interface AnalyticsAlert {
  id: string;
  name: string;
  severity: AnalyticsAlertSeverity;
  status: AnalyticsAlertStatus;
  metric?: string;
  threshold?: number;
  current_value?: number;
  message?: string;
  fired_at?: ISODateTime;
  resolved_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Dashboard composition
// ---------------------------------------------------------------------------

export type AnalyticsWidgetType =
  | "kpi"
  | "kpi_compare"
  | "timeseries"
  | "bar"
  | "table"
  | "histogram"
  | "donut"
  | "leaderboard";

export type AnalyticsWidgetSource =
  | "overview"
  | "trends"
  | "usage"
  | "search"
  | "rag"
  | "cost"
  | "audit"
  | "ingestion"
  | "storage"
  | "live";

export interface AnalyticsWidget {
  id: string;
  type: AnalyticsWidgetType;
  title: string;
  /** Data scope this widget binds to. */
  source: AnalyticsWidgetSource;
  /** Series keys or metric paths. */
  metrics?: string[];
  span?: 1 | 2 | 3 | 4;
  refresh_sec?: number;
}

export interface AnalyticsDashboard {
  id: string;
  name: string;
  description?: string;
  range?: AnalyticsDateRange;
  widgets: AnalyticsWidget[];
  owner_id?: EntityId;
  updated_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export type AnalyticsExportFormat = "csv" | "json" | "xlsx" | "parquet";

export type AnalyticsExportKind =
  | "overview"
  | "trends"
  | "usage"
  | "search"
  | "rag"
  | "cost"
  | "audit"
  | "ingestion"
  | "storage";

export type AnalyticsExportStatus =
  | "pending"
  | "processing"
  | "ready"
  | "failed"
  | "expired";

export interface AnalyticsExportRequest extends AnalyticsDateRange {
  kind: AnalyticsExportKind;
  format?: AnalyticsExportFormat;
  /** Extra filters for the chosen kind. */
  filters?: Record<string, string | number | boolean>;
  columns?: string[];
}

export interface AnalyticsExportResult {
  job_id?: string;
  status?: AnalyticsExportStatus;
  download_url?: string;
  format?: AnalyticsExportFormat;
  byte_size?: number;
  row_count?: number;
  expires_at?: ISODateTime;
  error?: string;
  created_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Query helpers
// ---------------------------------------------------------------------------

export interface AnalyticsQuery
  extends AnalyticsDateRange,
    PaginationParams,
    SortParams {
  /** Free-text filter where supported. */
  q?: string;
  user_id?: string;
  document_id?: string;
  model?: string;
  collection_id?: string;
  endpoint?: string;
}

/** Soft-cache key builder input. */
export interface AnalyticsCacheKeyParts {
  scope: string;
  range: AnalyticsDateRange;
  extra?: string;
}

// ---------------------------------------------------------------------------
// Request option bag (service layer)
// ---------------------------------------------------------------------------

export interface AnalyticsRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Bypass soft cache. */
  noCache?: boolean;
  headers?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Pure helpers (UI-safe, no I/O)
// ---------------------------------------------------------------------------

export function metricDelta(
  current: number,
  previous: number,
  direction: MetricDelta["direction"] = "up_good"
): MetricDelta {
  const change_abs = current - previous;
  let change_ratio: number | null;
  if (previous === 0) {
    change_ratio = current === 0 ? 0 : null;
  } else {
    change_ratio = change_abs / Math.abs(previous);
  }
  return { current, previous, change_abs, change_ratio, direction };
}

export function formatChangeRatio(
  ratio: number | null | undefined,
  digits = 1
): string {
  if (ratio == null || Number.isNaN(ratio)) return "—";
  const pct = ratio * 100;
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(digits)}%`;
}

export function isDeltaPositive(delta: MetricDelta): boolean | null {
  if (delta.change_ratio == null) return null;
  if (delta.direction === "neutral") return null;
  if (delta.direction === "down_good") return delta.change_ratio < 0;
  return delta.change_ratio > 0;
}

export function buildCacheKey(parts: AnalyticsCacheKeyParts): string {
  const r = parts.range;
  return [
    parts.scope,
    r.window ?? "",
    r.from ?? "",
    r.to ?? "",
    r.granularity ?? "",
    r.timezone ?? "",
    parts.extra ?? "",
  ].join("|");
}