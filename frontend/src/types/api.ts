/**
 * Shared API / transport types — enterprise production-ready.
 * Path: frontend/src/components/types/api.ts
 *
 * Canonical shapes for HTTP envelopes, pagination, errors, and request options.
 * Safe to import from services, hooks, and UI without circular deps on the client.
 */

// ---------------------------------------------------------------------------
// Envelope & primitives
// ---------------------------------------------------------------------------

/** Standard success/error envelope used by many backend routes. */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data: T;
  message?: string;
  error?: string;
  code?: string;
  request_id?: string;
  /** Server-side processing time, when provided. */
  latency_ms?: number;
  meta?: PageMeta | Record<string, unknown>;
}

/** Lightweight result when the API returns a bare payload or { data }. */
export type ApiData<T> = T | ApiResponse<T>;

/** List envelope used by some backends: { data: T[], meta }. */
export interface ApiListResponse<T> {
  success?: boolean;
  data: T[];
  meta?: PageMeta;
  message?: string;
  request_id?: string;
}

/** Void / no-content success. */
export interface ApiEmptyResponse {
  success: boolean;
  message?: string;
  request_id?: string;
}

export type QueryParamValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Array<string | number | boolean>;

export type QueryParams = Record<string, QueryParamValue>;

export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS";

export type ContentType =
  | "application/json"
  | "application/problem+json"
  | "multipart/form-data"
  | "application/x-www-form-urlencoded"
  | "text/plain"
  | "text/csv"
  | "text/event-stream"
  | "application/octet-stream"
  | string;

export type HttpStatusCode =
  | 200
  | 201
  | 202
  | 204
  | 301
  | 302
  | 304
  | 400
  | 401
  | 403
  | 404
  | 405
  | 408
  | 409
  | 413
  | 415
  | 422
  | 429
  | 500
  | 501
  | 502
  | 503
  | 504
  | number;

// ---------------------------------------------------------------------------
// Request options
// ---------------------------------------------------------------------------

export interface ApiRequestOptions {
  headers?: Record<string, string>;
  params?: QueryParams;
  body?: unknown;
  signal?: AbortSignal;
  /** Override default client timeout (ms). */
  timeoutMs?: number;
  /** Skip Authorization / bearer injection. */
  skipAuth?: boolean;
  /** Disable automatic retry on 502/503/504. */
  noRetry?: boolean;
  /** Disable in-flight GET coalescing. */
  noCoalesce?: boolean;
  /** Unwrap { success, data } envelopes automatically. Default true for apiClient. */
  unwrap?: boolean;
  /** Optional idempotency key for unsafe methods. */
  idempotencyKey?: string;
  /** Override Accept / Content-Type when needed. */
  contentType?: ContentType;
  accept?: ContentType;
  /** Prefer raw Response / blob (skip JSON parse). */
  raw?: boolean;
  responseType?: "json" | "text" | "blob" | "arrayBuffer";
  /** Cache hints for the client layer (not HTTP Cache-Control). */
  cacheTtlMs?: number;
  cacheKey?: string;
  /** Extra fetch/axios init fields. */
  init?: Omit<RequestInit, "headers" | "body" | "signal" | "method">;
}

export interface RetryPolicy {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** HTTP statuses that trigger retry. */
  retryStatuses?: number[];
  /** Retry on network failure. Default true. */
  retryOnNetworkError?: boolean;
  /** Respect Retry-After header when present. */
  respectRetryAfter?: boolean;
}

export interface RequestContext {
  method: HttpMethod;
  path: string;
  params?: QueryParams;
  startedAt: number;
  requestId?: string;
  attempt?: number;
}

export type RequestInterceptor = (
  ctx: RequestContext,
  init: RequestInit
) => RequestInit | Promise<RequestInit>;

export type ResponseInterceptor = (
  ctx: RequestContext,
  response: Response
) => Response | Promise<Response>;

export type ErrorInterceptor = (
  ctx: RequestContext,
  error: ApiErrorLike
) => ApiErrorLike | Promise<ApiErrorLike> | null;

// ---------------------------------------------------------------------------
// Pagination & sorting
// ---------------------------------------------------------------------------

export interface PaginationParams {
  page?: number;
  page_size?: number;
  /** 0-based offset alternative to page. */
  offset?: number;
  limit?: number;
  cursor?: string;
}

export type SortDirection = "asc" | "desc";

export interface SortParams {
  sort?: string;
  order?: SortDirection;
  /** Multi-field sort: "created_at:desc,name:asc" */
  sort_by?: string;
}

export interface PageMeta {
  page?: number;
  page_size?: number;
  total?: number;
  total_pages?: number;
  has_more?: boolean;
  next_cursor?: string;
  prev_cursor?: string;
}

export interface Paginated<T> extends PageMeta {
  items: T[];
}

export interface CursorPage<T> {
  items: T[];
  next_cursor?: string | null;
  prev_cursor?: string | null;
  has_more?: boolean;
}

export interface OffsetPage<T> {
  items: T[];
  offset: number;
  limit: number;
  total?: number;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type ApiErrorCode =
  | "network_error"
  | "timeout"
  | "aborted"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "validation_error"
  | "rate_limited"
  | "server_error"
  | "export_failed"
  | "unsupported_media"
  | "payload_too_large"
  | "not_implemented"
  | "service_unavailable"
  | "parse_error"
  | "unknown"
  | string;

/** RFC 7807-ish problem details (subset). */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  code?: ApiErrorCode;
  errors?: Record<string, string | string[]>;
  request_id?: string;
  [key: string]: unknown;
}

export interface ApiErrorBody {
  message?: string;
  error?: string;
  code?: ApiErrorCode;
  detail?: string | string[] | Record<string, unknown>;
  details?: unknown;
  field_errors?: Record<string, string | string[]>;
  request_id?: string;
  /** Present when backend speaks problem+json */
  problem?: ProblemDetails;
}

export interface ApiErrorLike {
  name?: string;
  message: string;
  status?: number;
  code?: ApiErrorCode;
  details?: unknown;
  path?: string;
  method?: HttpMethod;
  request_id?: string;
  field_errors?: Record<string, string | string[]>;
  retryable?: boolean;
  rate_limit?: RateLimitInfo;
  cause?: unknown;
}

// ---------------------------------------------------------------------------
// Rate limiting
// ---------------------------------------------------------------------------

export interface RateLimitInfo {
  limit?: number;
  remaining?: number;
  reset_at?: ISODateTime;
  /** Seconds until reset (from Retry-After or X-RateLimit-Reset). */
  retry_after_sec?: number;
  policy?: string;
}

// ---------------------------------------------------------------------------
// Batch / bulk
// ---------------------------------------------------------------------------

export type BatchItemStatus = "ok" | "error" | "skipped";

export interface BatchItemResult<T = unknown> {
  id?: string;
  index?: number;
  status: BatchItemStatus;
  data?: T;
  error?: string;
  code?: ApiErrorCode;
}

export interface BatchResponse<T = unknown> {
  results: BatchItemResult<T>[];
  succeeded: number;
  failed: number;
  skipped?: number;
  request_id?: string;
}

export interface BulkDeleteRequest {
  ids: EntityId[];
}

export interface BulkDeleteResult {
  deleted: EntityId[];
  failed: Array<{ id: EntityId; error: string }>;
}

// ---------------------------------------------------------------------------
// Downloads / uploads (transport-level)
// ---------------------------------------------------------------------------

export interface DownloadResult {
  blob: Blob;
  filename?: string;
  contentType?: string;
  size?: number;
}

export interface UploadRequestOptions extends ApiRequestOptions {
  onProgress?: (loaded: number, total: number) => void;
  fieldName?: string;
}

// ---------------------------------------------------------------------------
// Health / meta
// ---------------------------------------------------------------------------

export type HealthStatus =
  | "ok"
  | "healthy"
  | "degraded"
  | "unhealthy"
  | "unreachable"
  | string;

export interface HealthComponent {
  name: string;
  status: HealthStatus;
  latency_ms?: number;
  message?: string;
  details?: Record<string, unknown>;
}

export interface HealthSnapshot {
  status?: HealthStatus;
  reachable: boolean;
  qdrant_ok?: boolean;
  collection_ready?: boolean;
  uptime_seconds?: number;
  total_requests?: number;
  memory_usage_mb?: number | null;
  cpu_percent?: number | null;
  version?: string;
  checkedAt?: number;
  error?: string;
  components?: HealthComponent[];
  details?: Record<string, unknown>;
}

export interface VersionInfo {
  version: string;
  git_sha?: string;
  build_time?: ISODateTime;
  api?: string;
  environment?: string;
}

// ---------------------------------------------------------------------------
// ID & time helpers
// ---------------------------------------------------------------------------

export type EntityId = string | number;

/** ISO-8601 timestamp string. */
export type ISODateTime = string;

export interface DateRange {
  from?: ISODateTime;
  to?: ISODateTime;
}

export type RelativeWindow =
  | "1h"
  | "24h"
  | "7d"
  | "30d"
  | "90d"
  | "12m"
  | "ytd";

// ---------------------------------------------------------------------------
// Streaming / SSE / WebSocket
// ---------------------------------------------------------------------------

export type SseEventType = string;

export interface SseEvent<T = unknown> {
  event?: SseEventType;
  id?: string;
  data: T;
  retry?: number;
}

export type WebSocketStatus =
  | "connecting"
  | "open"
  | "closing"
  | "closed"
  | "error";

export interface WebSocketMessage<T = unknown> {
  type: string;
  payload?: T;
  id?: string;
  ts?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Link / HATEOAS (optional)
// ---------------------------------------------------------------------------

export interface ApiLink {
  rel: string;
  href: string;
  method?: HttpMethod;
  type?: ContentType;
}

export interface WithLinks {
  _links?: ApiLink[];
}

// ---------------------------------------------------------------------------
// Client config snapshot (for diagnostics)
// ---------------------------------------------------------------------------

export interface ApiClientConfig {
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  withCredentials: boolean;
  unwrapDefault: boolean;
}

// ---------------------------------------------------------------------------
// Type guards / utilities
// ---------------------------------------------------------------------------

export function isApiResponse<T = unknown>(
  value: unknown
): value is ApiResponse<T> {
  return (
    !!value &&
    typeof value === "object" &&
    "success" in value &&
    typeof (value as ApiResponse).success === "boolean" &&
    "data" in value
  );
}

export function unwrapApiData<T>(payload: ApiData<T>): T {
  if (isApiResponse<T>(payload)) return payload.data;
  return payload as T;
}

export function isPaginated<T = unknown>(
  value: unknown
): value is Paginated<T> {
  return (
    !!value &&
    typeof value === "object" &&
    Array.isArray((value as Paginated<T>).items)
  );
}

export function isApiErrorLike(value: unknown): value is ApiErrorLike {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as ApiErrorLike).message === "string" &&
    ("status" in (value as object) || "code" in (value as object))
  );
}

export function statusToErrorCode(status: number): ApiErrorCode {
  if (status === 0) return "network_error";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 408) return "timeout";
  if (status === 409) return "conflict";
  if (status === 413) return "payload_too_large";
  if (status === 415) return "unsupported_media";
  if (status === 422) return "validation_error";
  if (status === 429) return "rate_limited";
  if (status === 501) return "not_implemented";
  if (status === 503) return "service_unavailable";
  if (status >= 500) return "server_error";
  if (status >= 400) return "unknown";
  return "unknown";
}

export function isRetryableStatus(status: number): boolean {
  return (
    status === 408 ||
    status === 429 ||
    status === 502 ||
    status === 503 ||
    status === 504
  );
}

export function buildQueryString(params?: QueryParams): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [key, raw] of Object.entries(params)) {
    if (raw === undefined || raw === null) continue;
    if (Array.isArray(raw)) {
      for (const v of raw) sp.append(key, String(v));
    } else {
      sp.set(key, String(raw));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export function normalizePageMeta(
  meta?: Partial<PageMeta> | null,
  itemCount = 0
): PageMeta {
  const page = meta?.page ?? 1;
  const page_size = meta?.page_size ?? itemCount;
  const total = meta?.total;
  const total_pages =
    meta?.total_pages ??
    (total != null && page_size > 0 ? Math.ceil(total / page_size) : undefined);
  return {
    page,
    page_size,
    total,
    total_pages,
    has_more:
      meta?.has_more ??
      (total != null && page_size > 0 ? page * page_size < total : undefined),
    next_cursor: meta?.next_cursor,
    prev_cursor: meta?.prev_cursor,
  };
}

/** Parse Content-Disposition filename=… */
export function filenameFromContentDisposition(
  header: string | null | undefined
): string | undefined {
  if (!header) return undefined;
  const utf8 = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].trim().replace(/^"|"$/g, ""));
    } catch {
      return utf8[1].trim().replace(/^"|"$/g, "");
    }
  }
  const plain = /filename\s*=\s*("?)([^";]+)\1/i.exec(header);
  return plain?.[2]?.trim();
}

export function joinUrl(base: string, path: string): string {
  const b = base.replace(/\/+$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${b}${p}`;
}

export function defaultRetryPolicy(): Required<
  Pick<
    RetryPolicy,
    | "maxRetries"
    | "baseDelayMs"
    | "maxDelayMs"
    | "retryStatuses"
    | "retryOnNetworkError"
    | "respectRetryAfter"
  >
> {
  return {
    maxRetries: 2,
    baseDelayMs: 400,
    maxDelayMs: 4000,
    retryStatuses: [408, 429, 502, 503, 504],
    retryOnNetworkError: true,
    respectRetryAfter: true,
  };
}