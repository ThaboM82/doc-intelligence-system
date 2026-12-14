/**
 * Cross-cutting UI / domain primitives — enterprise production-ready.
 * Path: frontend/src/components/types/common.ts
 */

import type { EntityId, ISODateTime } from "./api";

// ---------------------------------------------------------------------------
// Status & severity
// ---------------------------------------------------------------------------

export type LoadState = "idle" | "loading" | "success" | "error";

export type AsyncStatus =
  | LoadState
  | "refreshing"
  | "submitting"
  | "stale"
  | "revalidating";

export type Severity =
  | "info"
  | "success"
  | "warn"
  | "warning"
  | "error"
  | "critical";

export type ToastType = "success" | "error" | "warn" | "info";

export interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
  title?: string;
  createdAt?: number;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
  dismissible?: boolean;
}

export interface BannerMessage {
  id?: string;
  message: string;
  severity: Severity;
  title?: string;
  dismissible?: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

// ---------------------------------------------------------------------------
// Selection & filters
// ---------------------------------------------------------------------------

export type ID = EntityId;

export interface SelectOption<T extends string | number = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
  icon?: string;
  group?: string;
  meta?: Record<string, unknown>;
}

export interface SelectGroup<T extends string | number = string> {
  label: string;
  options: SelectOption<T>[];
}

export interface FilterChip {
  id: string;
  label: string;
  value?: string;
  tone?: Severity;
  onRemove?: () => void;
}

export interface SearchQuery {
  q?: string;
  filters?: Record<string, string | number | boolean | string[] | null | undefined>;
  page?: number;
  page_size?: number;
  sort_by?: string;
  sort_order?: "asc" | "desc";
}

export type SortDirection = "asc" | "desc";

export interface SortState {
  sort_by?: string;
  sort_order?: SortDirection;
}

export interface PaginationState {
  page: number;
  page_size: number;
  total?: number;
  has_more?: boolean;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export type TableColumnAlign = "left" | "center" | "right";

export interface TableColumn<T = unknown> {
  id: string;
  header: string;
  accessor?: keyof T | string;
  width?: number | string;
  minWidth?: number | string;
  align?: TableColumnAlign;
  sortable?: boolean;
  hidden?: boolean;
  sticky?: boolean;
}

export interface TableSelectionState {
  selectedIds: string[];
  allSelected?: boolean;
}

export interface TableState extends SortState, PaginationState {
  selection?: TableSelectionState;
  density?: "comfortable" | "compact";
}

// ---------------------------------------------------------------------------
// Files & media
// ---------------------------------------------------------------------------

export type MimeType = string;

export interface FileRef {
  id?: string;
  name: string;
  size?: number;
  mime_type?: MimeType;
  url?: string;
  checksum?: string;
  last_modified?: ISODateTime | number;
}

export type UploadStatus =
  | "queued"
  | "uploading"
  | "processing"
  | "done"
  | "error"
  | "cancelled";

export interface UploadProgress {
  id?: string;
  fileName: string;
  loaded: number;
  total: number;
  percent: number;
  status: UploadStatus;
  error?: string;
  document_id?: string;
}

// ---------------------------------------------------------------------------
// Time & labels
// ---------------------------------------------------------------------------

export type { ISODateTime, EntityId };

export interface LabeledValue<T = string> {
  label: string;
  value: T;
  description?: string;
}

export interface KeyValuePair {
  key: string;
  value: string | number | boolean | null;
}

export interface DateRange {
  from?: ISODateTime | string;
  to?: ISODateTime | string;
}

// ---------------------------------------------------------------------------
// Result helpers
// ---------------------------------------------------------------------------

export type Result<T, E = string> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E = string>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function isOk<T, E>(r: Result<T, E>): r is { ok: true; value: T } {
  return r.ok === true;
}

export function isErr<T, E>(r: Result<T, E>): r is { ok: false; error: E } {
  return r.ok === false;
}

export function unwrap<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(String(r.error));
  return r.value;
}

// ---------------------------------------------------------------------------
// Maybe / nullable helpers
// ---------------------------------------------------------------------------

export type Maybe<T> = T | null | undefined;

export function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

export function coalesce<T>(...values: Array<T | null | undefined>): T | undefined {
  for (const v of values) {
    if (v !== null && v !== undefined) return v;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Theme / preference
// ---------------------------------------------------------------------------

export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export type UIDensity = "comfortable" | "compact";

export interface UserPreferences {
  theme?: ThemeMode;
  toasts_enabled?: boolean;
  auto_refresh?: boolean;
  auto_refresh_interval_sec?: number;
  locale?: string;
  timezone?: string;
  density?: UIDensity;
  sidebar_collapsed?: boolean;
  reduced_motion?: boolean;
}

// ---------------------------------------------------------------------------
// Confirm / dialog / modal
// ---------------------------------------------------------------------------

export interface ConfirmRequest {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loadingLabel?: string;
}

export type DialogSize = "sm" | "md" | "lg" | "xl" | "full";

export interface DialogState {
  open: boolean;
  title?: string;
  size?: DialogSize;
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

export type FieldError = string | string[] | null | undefined;

export type FormErrors<T extends string = string> = Partial<Record<T, FieldError>>;

export interface FieldState {
  value: unknown;
  touched?: boolean;
  dirty?: boolean;
  error?: FieldError;
}

export interface FormState<T extends string = string> {
  values: Partial<Record<T, unknown>>;
  errors: FormErrors<T>;
  submitting?: boolean;
  submitCount?: number;
  valid?: boolean;
}

// ---------------------------------------------------------------------------
// Route / nav leaf (shared with layout)
// ---------------------------------------------------------------------------

export interface NavBadge {
  text: string;
  tone?: Severity;
}

export interface NavItem {
  id: string;
  label: string;
  path?: string;
  icon?: string;
  badge?: NavBadge;
  disabled?: boolean;
  children?: NavItem[];
  roles?: string[];
  permissions?: string[];
}

export interface BreadcrumbItem {
  label: string;
  path?: string;
  current?: boolean;
}

// ---------------------------------------------------------------------------
// Clipboard / copy
// ---------------------------------------------------------------------------

export interface CopyState {
  copied: boolean;
  error?: string | null;
}

// ---------------------------------------------------------------------------
// Empty / error UI
// ---------------------------------------------------------------------------

export interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: string;
}

export interface ErrorStateProps {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
  code?: string | number;
}

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function formatBytes(bytes: number, fractionDigits = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024))
  );
  const value = bytes / 1024 ** i;
  return `${value.toFixed(fractionDigits)} ${units[i]}`;
}

export function formatPercent(value: number, fractionDigits = 0): string {
  if (!Number.isFinite(value)) return "—";
  return `${(value * (value > 1 ? 1 : 100)).toFixed(fractionDigits)}%`.replace(
    /100\.0+%/,
    "100%"
  );
}

export function safeJsonParse<T = unknown>(
  text: string,
  fallback?: T
): Result<T, string> {
  try {
    return ok(JSON.parse(text) as T);
  } catch (e) {
    return err(e instanceof Error ? e.message : "Invalid JSON");
  }
}

// ---------------------------------------------------------------------------
// UI resource / query state (list, detail, mutation)
// ---------------------------------------------------------------------------

/**
 * Generic async resource state for list/detail panels.
 * Prefer this over ad-hoc `{ data, loading, error }` bags.
 */
export interface ResourceState<T> {
  data: T | null;
  status: AsyncStatus;
  error: UiError | null;
  /** ISO timestamp of last successful load. */
  updatedAt?: string | null;
  /** True when showing stale data while a refresh is in flight. */
  isStale?: boolean;
}

export interface ListResourceState<T> extends ResourceState<T[]> {
  data: T[];
  total?: number;
  page?: number;
  page_size?: number;
  has_more?: boolean;
  query?: SearchQuery;
}

export interface MutationState<T = unknown> {
  status: Extract<AsyncStatus, "idle" | "submitting" | "success" | "error">;
  error: UiError | null;
  data?: T | null;
  /** Last submitted payload (debug / retry). */
  lastPayload?: unknown;
}

export function idleResource<T>(initial: T | null = null): ResourceState<T> {
  return { data: initial, status: "idle", error: null, updatedAt: null };
}

export function idleListResource<T>(): ListResourceState<T> {
  return {
    data: [],
    status: "idle",
    error: null,
    total: 0,
    page: 1,
    page_size: 20,
    has_more: false,
  };
}

export function idleMutation<T = unknown>(): MutationState<T> {
  return { status: "idle", error: null, data: null };
}

export function isLoadingStatus(status: AsyncStatus): boolean {
  return (
    status === "loading" ||
    status === "refreshing" ||
    status === "revalidating" ||
    status === "submitting"
  );
}

export function isSuccessStatus(status: AsyncStatus): boolean {
  return status === "success";
}

export function isErrorStatus(status: AsyncStatus): boolean {
  return status === "error";
}

// ---------------------------------------------------------------------------
// UI error model (serializable, toast-safe)
// ---------------------------------------------------------------------------

/**
 * Lightweight, serializable error for UI state.
 * Map from AppError / ApiError via `toUiError`.
 */
export interface UiError {
  message: string;
  /** Machine code (e.g. "validation_error", "unauthorized"). */
  code?: string;
  /** HTTP status when applicable. */
  status?: number;
  /** Field-level errors for forms. */
  fieldErrors?: Record<string, string | string[]>;
  /** Severity for banners / toasts. */
  severity?: Severity;
  /** True when a retry button should be shown. */
  retryable?: boolean;
  /** Correlation id for support. */
  requestId?: string;
  /** Optional short title for dialogs. */
  title?: string;
  /** Epoch ms when the error was captured. */
  at?: number;
}

export interface UiErrorOptions {
  code?: string;
  status?: number;
  fieldErrors?: Record<string, string | string[]>;
  severity?: Severity;
  retryable?: boolean;
  requestId?: string;
  title?: string;
}

export function createUiError(
  message: string,
  opts: UiErrorOptions = {}
): UiError {
  return {
    message: message || "Something went wrong.",
    code: opts.code,
    status: opts.status,
    fieldErrors: opts.fieldErrors,
    severity: opts.severity ?? severityFromHttpStatus(opts.status),
    retryable: opts.retryable ?? isRetryableHttpStatus(opts.status),
    requestId: opts.requestId,
    title: opts.title,
    at: Date.now(),
  };
}

export function severityFromHttpStatus(status?: number): Severity {
  if (status == null || status === 0) return "error";
  if (status === 401 || status === 403 || status === 404 || status === 422)
    return "warning";
  if (status === 429) return "warning";
  if (status >= 500) return "error";
  if (status >= 400) return "warning";
  return "error";
}

export function isRetryableHttpStatus(status?: number): boolean {
  if (status == null) return false;
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/**
 * Best-effort mapper from unknown / AppError-like values into UiError.
 * Does not import lib/errors to keep this module UI-layer pure.
 */
export function toUiError(err: unknown, fallback = "Something went wrong."): UiError {
  if (err == null) return createUiError(fallback);

  if (typeof err === "string") {
    return createUiError(err.trim() || fallback);
  }

  if (typeof err === "object") {
    const o = err as Record<string, unknown>;

    // Already a UiError
    if (typeof o.message === "string" && ("severity" in o || "fieldErrors" in o || "retryable" in o)) {
      return {
        message: o.message || fallback,
        code: typeof o.code === "string" ? o.code : undefined,
        status: typeof o.status === "number" ? o.status : undefined,
        fieldErrors: o.fieldErrors as UiError["fieldErrors"],
        severity: (o.severity as Severity) || severityFromHttpStatus(
          typeof o.status === "number" ? o.status : undefined
        ),
        retryable:
          typeof o.retryable === "boolean"
            ? o.retryable
            : isRetryableHttpStatus(
                typeof o.status === "number" ? o.status : undefined
              ),
        requestId:
          typeof o.requestId === "string"
            ? o.requestId
            : typeof o.request_id === "string"
              ? o.request_id
              : undefined,
        title: typeof o.title === "string" ? o.title : undefined,
        at: typeof o.at === "number" ? o.at : Date.now(),
      };
    }

    // AppError / ApiError shape
    const message =
      (typeof o.userMessage === "string" && o.userMessage) ||
      (typeof o.message === "string" && o.message) ||
      fallback;
    const status = typeof o.status === "number" ? o.status : undefined;
    const code =
      typeof o.code === "string"
        ? o.code
        : typeof o.errorCode === "string"
          ? o.errorCode
          : undefined;
    const fieldErrors =
      (o.field_errors as UiError["fieldErrors"]) ||
      (o.fieldErrors as UiError["fieldErrors"]);
    const requestId =
      (typeof o.request_id === "string" && o.request_id) ||
      (typeof o.requestId === "string" && o.requestId) ||
      undefined;
    const retryable =
      typeof o.retryable === "boolean" ? o.retryable : isRetryableHttpStatus(status);

    return createUiError(message, {
      code,
      status,
      fieldErrors,
      retryable,
      requestId,
      severity: severityFromHttpStatus(status),
    });
  }

  return createUiError(fallback);
}

export function uiErrorToToast(error: UiError): ToastMessage {
  const type: ToastType =
    error.severity === "warning" || error.severity === "warn"
      ? "warn"
      : error.severity === "info" || error.severity === "success"
        ? (error.severity as ToastType)
        : "error";
  return {
    id: `err-${error.at ?? Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    message: error.message,
    type,
    title: error.title,
    createdAt: error.at ?? Date.now(),
    durationMs: error.retryable ? 8000 : 5000,
  };
}

export function uiErrorToBanner(error: UiError): BannerMessage {
  return {
    message: error.message,
    severity: error.severity ?? "error",
    title: error.title,
    dismissible: true,
  };
}

export function firstFieldError(
  fieldErrors?: Record<string, string | string[]> | null
): string | undefined {
  if (!fieldErrors) return undefined;
  for (const v of Object.values(fieldErrors)) {
    if (Array.isArray(v) && v[0]) return String(v[0]);
    if (typeof v === "string" && v.trim()) return v;
  }
  return undefined;
}

export function flattenFieldErrors(
  fieldErrors?: Record<string, string | string[]> | null
): string[] {
  if (!fieldErrors) return [];
  const out: string[] = [];
  for (const [key, v] of Object.entries(fieldErrors)) {
    if (Array.isArray(v)) {
      for (const item of v) out.push(`${key}: ${item}`);
    } else if (typeof v === "string" && v.trim()) {
      out.push(`${key}: ${v}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// UI action / feedback helpers
// ---------------------------------------------------------------------------

export type FeedbackKind = "none" | "toast" | "banner" | "inline";

export interface UiFeedback {
  kind: FeedbackKind;
  error?: UiError | null;
  toast?: ToastMessage | null;
  banner?: BannerMessage | null;
}

export function feedbackFromError(
  err: unknown,
  kind: FeedbackKind = "toast"
): UiFeedback {
  const error = toUiError(err);
  if (kind === "none") return { kind, error };
  if (kind === "banner") return { kind, error, banner: uiErrorToBanner(error) };
  if (kind === "inline") return { kind, error };
  return { kind: "toast", error, toast: uiErrorToToast(error) };
}

export interface WithErrorHandlingOptions {
  fallbackMessage?: string;
  onError?: (error: UiError) => void;
  rethrow?: boolean;
}

/**
 * Wrap an async action and normalize failures into UiError.
 * Returns Result so callers can branch without try/catch.
 */
export async function withUiError<T>(
  fn: () => Promise<T>,
  opts: WithErrorHandlingOptions = {}
): Promise<Result<T, UiError>> {
  try {
    const value = await fn();
    return ok(value);
  } catch (e) {
    const error = toUiError(e, opts.fallbackMessage);
    opts.onError?.(error);
    if (opts.rethrow) throw e;
    return err(error);
  }
}