/**
 * Enterprise audit service — production-ready client.
 * Path: frontend/src/components/services/audit.ts
 * Re-export: frontend/src/services/audit.ts
 *
 * Features:
 * - Typed audit log search, detail, export, and summary APIs
 * - Client-side recordEvent for sensitive UI actions (quarantine, etc.)
 * - Filters: actor, action, resource, severity, date range, free-text
 * - Pagination (page/cursor), AbortSignal, soft cache for summaries
 * - Retry + jitter, in-flight GET coalescing via shared api layer
 * - Browser export download helper with polling
 * - Real-time WebSocket stream with auto-reconnect + heartbeat
 * - Normalize helpers for mixed backend shapes
 * - ApiError-friendly messages for UI toasts
 */
import {
  apiClient,
  ApiError,
  getApiErrorMessage,
  type ApiRequestOptions,
  type QueryParams,
} from "./api";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AuditSeverity = "info" | "low" | "medium" | "high" | "critical";

export type AuditAction =
  | "login"
  | "logout"
  | "login_failed"
  | "mfa_challenge"
  | "mfa_success"
  | "mfa_failed"
  | "password_reset"
  | "user.create"
  | "user.update"
  | "user.delete"
  | "role.assign"
  | "role.revoke"
  | "document.upload"
  | "document.delete"
  | "document.download"
  | "document.view"
  | "search"
  | "rag.query"
  | "export"
  | "settings.update"
  | "api.access"
  | "quarantine.release"
  | "quarantine.delete"
  | "quarantine.purge"
  | "quarantine.hold"
  | "security.scan"
  | "security.policy_update"
  | string;

export interface AuditActor {
  id: string | number;
  username?: string;
  email?: string;
  display_name?: string;
  roles?: string[];
}

export interface AuditResource {
  type: string;
  id: string;
  name?: string;
}

export interface AuditEvent {
  id: string;
  ts: string;
  action: AuditAction;
  severity: AuditSeverity;
  actor?: AuditActor;
  resource?: AuditResource;
  ip?: string;
  user_agent?: string;
  request_id?: string;
  session_id?: string;
  message?: string;
  metadata?: Record<string, unknown>;
  success?: boolean;
}

export interface AuditListResponse {
  items: AuditEvent[];
  total?: number;
  page?: number;
  page_size?: number;
  next_cursor?: string;
  has_more?: boolean;
}

export interface AuditQuery {
  q?: string;
  actor_id?: string | number;
  action?: AuditAction | AuditAction[];
  resource_type?: string;
  resource_id?: string;
  severity?: AuditSeverity | AuditSeverity[];
  success?: boolean;
  from?: string;
  to?: string;
  window?: "1h" | "24h" | "7d" | "30d" | "90d";
  page?: number;
  page_size?: number;
  cursor?: string;
  sort?: "ts_desc" | "ts_asc" | "severity_desc";
}

export interface AuditSummary {
  total_events: number;
  failed_auth_count: number;
  by_action: Array<{ key: string; count: number; pct?: number }>;
  by_severity: Array<{ key: AuditSeverity; count: number; pct?: number }>;
  by_actor: Array<{ key: string; label?: string; count: number }>;
  period: { from: string; to: string };
  generated_at?: string;
}

export type AuditExportFormat = "csv" | "json" | "xlsx";

export interface AuditExportRequest extends AuditQuery {
  format?: AuditExportFormat;
}

export type AuditExportStatus = "ready" | "processing" | "failed" | "expired";

export interface AuditExportResult {
  download_url?: string;
  job_id?: string;
  status: AuditExportStatus;
  expires_at?: string;
  filename?: string;
  byte_size?: number;
  row_count?: number;
  error?: string;
}

export type AuditRequestOptions = Pick<
  ApiRequestOptions,
  "signal" | "timeoutMs" | "noRetry" | "skipAuth"
>;

export interface RecordAuditEventInput {
  action: AuditAction;
  severity?: AuditSeverity;
  resource?: AuditResource;
  message?: string;
  metadata?: Record<string, unknown>;
  success?: boolean;
}

// ---------------------------------------------------------------------------
// WebSocket types
// ---------------------------------------------------------------------------

export type AuditSocketStatus =
  | "idle"
  | "connecting"
  | "open"
  | "reconnecting"
  | "closed"
  | "error";

export type AuditStreamFilter = {
  actions?: AuditAction[];
  severities?: AuditSeverity[];
  actor_id?: string | number;
  resource_type?: string;
};

export type AuditStreamHandlers = {
  onEvent?: (event: AuditEvent) => void;
  onStatus?: (status: AuditSocketStatus) => void;
  onError?: (err: Error) => void;
  onPing?: () => void;
};

export type AuditStreamOptions = AuditStreamFilter &
  AuditStreamHandlers & {
    path?: string;
    maxRetries?: number;
    reconnectBaseMs?: number;
    reconnectMaxMs?: number;
    heartbeatMs?: number;
  };

export type AuditStreamSubscription = {
  getStatus: () => AuditSocketStatus;
  updateFilters: (filters: AuditStreamFilter) => void;
  reconnect: () => void;
  close: () => void;
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const AUDIT_DEFAULT_PAGE_SIZE = 50;
export const AUDIT_SUMMARY_TTL_MS = 20_000;
export const AUDIT_EXPORT_POLL_MS = 1_500;
export const AUDIT_EXPORT_TIMEOUT_MS = 60_000;
export const AUDIT_WS_HEARTBEAT_MS = 25_000;
export const AUDIT_WS_RECONNECT_BASE_MS = 1_000;
export const AUDIT_WS_RECONNECT_MAX_MS = 30_000;

const SEVERITY_RANK: Record<string, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};

// ---------------------------------------------------------------------------
// Internals — query / cache / time
// ---------------------------------------------------------------------------

function toParams(query?: AuditQuery): QueryParams {
  if (!query) return {};
  const p: QueryParams = {};
  if (query.q) p.q = query.q;
  if (query.actor_id != null) p.actor_id = query.actor_id;
  if (query.action != null) {
    p.action = Array.isArray(query.action)
      ? query.action.join(",")
      : query.action;
  }
  if (query.resource_type) p.resource_type = query.resource_type;
  if (query.resource_id) p.resource_id = query.resource_id;
  if (query.severity != null) {
    p.severity = Array.isArray(query.severity)
      ? query.severity.join(",")
      : query.severity;
  }
  if (query.success != null) p.success = query.success;
  if (query.from) p.from = query.from;
  if (query.to) p.to = query.to;
  if (query.window) p.window = query.window;
  if (query.page != null) p.page = query.page;
  if (query.page_size != null) p.page_size = query.page_size;
  if (query.cursor) p.cursor = query.cursor;
  if (query.sort) p.sort = query.sort;
  return p;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(
        new ApiError("Request cancelled.", { status: 0, code: "cancelled" })
      );
      return;
    }
    const t = setTimeout(resolve, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(
        new ApiError("Request cancelled.", { status: 0, code: "cancelled" })
      );
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

type CacheEntry = { expires: number; data: unknown };
const summaryCache = new Map<string, CacheEntry>();

function cacheGet<T>(key: string): T | undefined {
  const hit = summaryCache.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expires) {
    summaryCache.delete(key);
    return undefined;
  }
  return hit.data as T;
}

function cacheSet(
  key: string,
  data: unknown,
  ttl = AUDIT_SUMMARY_TTL_MS
): void {
  summaryCache.set(key, { data, expires: Date.now() + ttl });
}

export function clearAuditCache(): void {
  summaryCache.clear();
}

export { getApiErrorMessage, ApiError };

// ---------------------------------------------------------------------------
// Normalize helpers
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function asString(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return undefined;
}

function normalizeSeverity(value: unknown): AuditSeverity {
  const s = String(value ?? "info").toLowerCase();
  if (
    s === "critical" ||
    s === "high" ||
    s === "medium" ||
    s === "low" ||
    s === "info"
  ) {
    return s;
  }
  if (s === "warn" || s === "warning") return "medium";
  if (s === "error" || s === "err") return "high";
  return "info";
}

export function severityRank(severity: string | null | undefined): number {
  return SEVERITY_RANK[String(severity ?? "").toLowerCase()] ?? 0;
}

export function compareSeverity(
  a: string | null | undefined,
  b: string | null | undefined
): number {
  return severityRank(a) - severityRank(b);
}

export function normalizeAuditActor(raw: unknown): AuditActor | undefined {
  const o = asRecord(raw);
  if (!o || o.id == null) return undefined;
  return {
    id: o.id as string | number,
    username: asString(o.username),
    email: asString(o.email),
    display_name: asString(o.display_name ?? o.displayName ?? o.name),
    roles: Array.isArray(o.roles)
      ? o.roles.map((r) => String(r))
      : undefined,
  };
}

export function normalizeAuditResource(
  raw: unknown
): AuditResource | undefined {
  const o = asRecord(raw);
  if (!o) return undefined;
  const id = asString(o.id ?? o.resource_id);
  const type = asString(o.type ?? o.resource_type);
  if (!id || !type) return undefined;
  return {
    type,
    id,
    name: asString(o.name ?? o.label ?? o.title),
  };
}

/**
 * Coerce mixed backend payloads into a stable AuditEvent.
 */
export function normalizeAuditEvent(raw: unknown): AuditEvent | null {
  const o = asRecord(raw);
  if (!o) return null;

  const id = asString(o.id ?? o.event_id ?? o.uuid);
  const ts = asString(o.ts ?? o.timestamp ?? o.created_at ?? o.time);
  const action = asString(o.action ?? o.event_type ?? o.type);
  if (!id || !ts || !action) return null;

  return {
    id,
    ts,
    action,
    severity: normalizeSeverity(o.severity ?? o.level),
    actor: normalizeAuditActor(o.actor ?? o.user),
    resource: normalizeAuditResource(o.resource),
    ip: asString(o.ip ?? o.ip_address ?? o.client_ip),
    user_agent: asString(o.user_agent ?? o.userAgent ?? o.ua),
    request_id: asString(o.request_id ?? o.requestId ?? o.correlation_id),
    session_id: asString(o.session_id ?? o.sessionId),
    message: asString(o.message ?? o.detail ?? o.description),
    metadata: asRecord(o.metadata ?? o.meta ?? o.context) ?? undefined,
    success:
      typeof o.success === "boolean"
        ? o.success
        : o.ok === true
          ? true
          : o.ok === false
            ? false
            : undefined,
  };
}

export function normalizeAuditListResponse(raw: unknown): AuditListResponse {
  const o = asRecord(raw);
  if (!o) return { items: [] };

  const list =
    (Array.isArray(o.items) && o.items) ||
    (Array.isArray(o.events) && o.events) ||
    (Array.isArray(o.results) && o.results) ||
    (Array.isArray(o.data) && o.data) ||
    (Array.isArray(raw) ? (raw as unknown[]) : []);

  const items = list
    .map((item) => normalizeAuditEvent(item))
    .filter((e): e is AuditEvent => e != null);

  return {
    items,
    total:
      typeof o.total === "number"
        ? o.total
        : typeof o.count === "number"
          ? o.count
          : items.length,
    page: typeof o.page === "number" ? o.page : undefined,
    page_size:
      typeof o.page_size === "number"
        ? o.page_size
        : typeof o.limit === "number"
          ? o.limit
          : undefined,
    next_cursor: asString(o.next_cursor ?? o.nextCursor ?? o.cursor),
    has_more:
      typeof o.has_more === "boolean"
        ? o.has_more
        : typeof o.hasMore === "boolean"
          ? o.hasMore
          : undefined,
  };
}

export function isTerminalExportStatus(
  status: string | null | undefined
): boolean {
  const s = String(status ?? "").toLowerCase();
  return s === "ready" || s === "failed" || s === "expired";
}

// ---------------------------------------------------------------------------
// WebSocket stream implementation
// ---------------------------------------------------------------------------

function httpToWsBase(httpBase: string): string {
  if (httpBase.startsWith("https://")) {
    return "wss://" + httpBase.slice("https://".length);
  }
  if (httpBase.startsWith("http://")) {
    return "ws://" + httpBase.slice("http://".length);
  }
  if (typeof window !== "undefined" && window.location?.protocol === "https:") {
    return `wss://${window.location.host}`;
  }
  return `ws://${httpBase.replace(/^[a-z]+:\/\//, "")}`;
}

function buildWsUrl(path: string, filters?: AuditStreamFilter): string {
  const base = httpToWsBase(apiClient.getBaseUrl());
  const url = new URL(
    path.startsWith("/") ? path : `/${path}`,
    base.endsWith("/") ? base : base + "/"
  );
  const token = apiClient.getAccessToken();
  if (token) url.searchParams.set("access_token", token);
  if (filters?.actions?.length) {
    url.searchParams.set("actions", filters.actions.join(","));
  }
  if (filters?.severities?.length) {
    url.searchParams.set("severities", filters.severities.join(","));
  }
  if (filters?.actor_id != null) {
    url.searchParams.set("actor_id", String(filters.actor_id));
  }
  if (filters?.resource_type) {
    url.searchParams.set("resource_type", filters.resource_type);
  }
  return url.toString();
}

function isAuditEvent(payload: unknown): payload is AuditEvent {
  return normalizeAuditEvent(payload) != null;
}

function createAuditStream(
  options: AuditStreamOptions = {}
): AuditStreamSubscription {
  if (typeof WebSocket === "undefined") {
    throw new ApiError("WebSocket is not available in this environment.");
  }

  const path = options.path ?? "/api/v1/audit/ws";
  const maxRetries = options.maxRetries ?? Number.POSITIVE_INFINITY;
  const reconnectBaseMs = options.reconnectBaseMs ?? AUDIT_WS_RECONNECT_BASE_MS;
  const reconnectMaxMs = options.reconnectMaxMs ?? AUDIT_WS_RECONNECT_MAX_MS;
  const heartbeatMs = options.heartbeatMs ?? AUDIT_WS_HEARTBEAT_MS;

  let filters: AuditStreamFilter = {
    actions: options.actions,
    severities: options.severities,
    actor_id: options.actor_id,
    resource_type: options.resource_type,
  };

  let ws: WebSocket | null = null;
  let status: AuditSocketStatus = "idle";
  let closedByUser = false;
  let retryCount = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  const setStatus = (next: AuditSocketStatus) => {
    status = next;
    options.onStatus?.(next);
  };

  const clearHeartbeat = () => {
    if (heartbeatTimer != null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const clearReconnect = () => {
    if (reconnectTimer != null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const startHeartbeat = () => {
    clearHeartbeat();
    if (heartbeatMs <= 0) return;
    heartbeatTimer = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: "ping", ts: Date.now() }));
        } catch {
          /* ignore */
        }
      }
    }, heartbeatMs);
  };

  const scheduleReconnect = () => {
    if (closedByUser) return;
    if (retryCount >= maxRetries) {
      setStatus("error");
      options.onError?.(
        new ApiError("Audit WebSocket: max reconnect attempts reached.", {
          code: "ws_max_retries",
        })
      );
      return;
    }
    const exp = Math.min(
      reconnectMaxMs,
      reconnectBaseMs * 2 ** Math.min(retryCount, 8)
    );
    const jitter = Math.floor(Math.random() * exp * 0.3);
    const delay = exp + jitter;
    retryCount += 1;
    setStatus("reconnecting");
    clearReconnect();
    reconnectTimer = setTimeout(() => connect(), delay);
  };

  const handleMessage = (raw: MessageEvent) => {
    let data: unknown = raw.data;
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
      } catch {
        return;
      }
    }
    if (!data || typeof data !== "object") return;
    const msg = data as Record<string, unknown>;
    const type = typeof msg.type === "string" ? msg.type : undefined;

    if (type === "ping" || type === "pong" || type === "heartbeat") {
      options.onPing?.();
      if (type === "ping" && ws?.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
        } catch {
          /* ignore */
        }
      }
      return;
    }

    if (type === "error") {
      const message =
        (typeof msg.message === "string" && msg.message) ||
        "Audit stream error";
      options.onError?.(new ApiError(message, { code: "ws_server_error" }));
      return;
    }

    const payload =
      type === "audit.event" || type === "event"
        ? (msg.payload ?? msg.data ?? msg.event)
        : msg;

    const event = normalizeAuditEvent(payload);
    if (event) {
      if (
        filters.severities?.length &&
        !filters.severities.includes(event.severity)
      ) {
        return;
      }
      if (
        filters.actions?.length &&
        !filters.actions.includes(event.action)
      ) {
        return;
      }
      options.onEvent?.(event);
      summaryCache.clear();
    }
  };

  const connect = () => {
    clearReconnect();
    clearHeartbeat();

    if (ws) {
      try {
        ws.onopen = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.onmessage = null;
        ws.close();
      } catch {
        /* ignore */
      }
      ws = null;
    }

    setStatus(retryCount > 0 ? "reconnecting" : "connecting");

    let url: string;
    try {
      url = buildWsUrl(path, filters);
    } catch (err) {
      setStatus("error");
      options.onError?.(
        err instanceof Error
          ? err
          : new ApiError("Failed to build WebSocket URL.")
      );
      scheduleReconnect();
      return;
    }

    try {
      ws = new WebSocket(url);
    } catch (err) {
      setStatus("error");
      options.onError?.(
        err instanceof Error
          ? err
          : new ApiError("Failed to open audit WebSocket.")
      );
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      retryCount = 0;
      setStatus("open");
      startHeartbeat();
      try {
        ws?.send(
          JSON.stringify({
            type: "subscribe",
            filters: {
              actions: filters.actions,
              severities: filters.severities,
              actor_id: filters.actor_id,
              resource_type: filters.resource_type,
            },
          })
        );
      } catch {
        /* ignore */
      }
    };

    ws.onmessage = handleMessage;

    ws.onerror = () => {
      options.onError?.(
        new ApiError("Audit WebSocket error.", { code: "ws_error" })
      );
    };

    ws.onclose = () => {
      clearHeartbeat();
      ws = null;
      if (closedByUser) {
        setStatus("closed");
        return;
      }
      scheduleReconnect();
    };
  };

  closedByUser = false;
  connect();

  return {
    getStatus: () => status,
    updateFilters: (next) => {
      filters = { ...filters, ...next };
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(
            JSON.stringify({
              type: "subscribe",
              filters: {
                actions: filters.actions,
                severities: filters.severities,
                actor_id: filters.actor_id,
                resource_type: filters.resource_type,
              },
            })
          );
          return;
        } catch {
          /* fall through */
        }
      }
      retryCount = 0;
      connect();
    },
    reconnect: () => {
      closedByUser = false;
      retryCount = 0;
      connect();
    },
    close: () => {
      closedByUser = true;
      clearReconnect();
      clearHeartbeat();
      if (ws) {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        ws = null;
      }
      setStatus("closed");
    },
  };
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

const AuditService = {
  /**
   * Search / list audit events.
   * GET /api/v1/audit/events
   */
  async list(
    query?: AuditQuery,
    options?: AuditRequestOptions
  ): Promise<AuditListResponse> {
    const raw = await apiClient.get<unknown>("/api/v1/audit/events", {
      params: toParams(query),
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
      noRetry: options?.noRetry,
      skipAuth: options?.skipAuth,
    });
    return normalizeAuditListResponse(raw);
  },

  /**
   * Single event by id.
   * GET /api/v1/audit/events/:id
   */
  async getById(
    id: string,
    options?: AuditRequestOptions
  ): Promise<AuditEvent> {
    const raw = await apiClient.get<unknown>(
      `/api/v1/audit/events/${encodeURIComponent(id)}`,
      {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
        noRetry: options?.noRetry,
        skipAuth: options?.skipAuth,
      }
    );
    const event = normalizeAuditEvent(raw);
    if (!event) {
      throw new ApiError("Invalid audit event payload.", {
        code: "invalid_audit_event",
      });
    }
    return event;
  },

  /**
   * Best-effort client-side audit trail for sensitive UI actions.
   * POST /api/v1/audit/events — failures swallowed (never block UX).
   */
  async recordEvent(
    input: RecordAuditEventInput,
    options?: AuditRequestOptions
  ): Promise<AuditEvent | null> {
    try {
      const body = {
        action: input.action,
        severity: input.severity ?? "info",
        resource: input.resource,
        message: input.message,
        metadata: input.metadata,
        success: input.success ?? true,
        ts: new Date().toISOString(),
      };
      const raw = await apiClient.post<unknown>("/api/v1/audit/events", body, {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs ?? 8_000,
        noRetry: options?.noRetry ?? true,
        skipAuth: options?.skipAuth,
      });
      summaryCache.clear();
      return normalizeAuditEvent(raw);
    } catch {
      return null;
    }
  },

  /**
   * Aggregated summary for dashboards.
   * GET /api/v1/audit/summary
   */
  async getSummary(
    query?: Pick<AuditQuery, "from" | "to" | "window" | "actor_id" | "action">,
    options?: AuditRequestOptions & { skipCache?: boolean }
  ): Promise<AuditSummary> {
    const params = toParams(query as AuditQuery);
    const key = `summary:${JSON.stringify(params)}`;
    if (!options?.skipCache) {
      const cached = cacheGet<AuditSummary>(key);
      if (cached) return cached;
    }
    const data = await apiClient.get<AuditSummary>("/api/v1/audit/summary", {
      params,
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
      noRetry: options?.noRetry,
      skipAuth: options?.skipAuth,
    });
    if (!options?.skipCache) cacheSet(key, data);
    return data;
  },

  async getRecentAlerts(
    limit = 20,
    options?: AuditRequestOptions
  ): Promise<AuditListResponse> {
    return this.list(
      {
        severity: ["high", "critical"],
        page_size: limit,
        sort: "ts_desc",
        window: "24h",
      },
      options
    );
  },

  async getFailedLogins(
    query?: Pick<
      AuditQuery,
      "from" | "to" | "window" | "page" | "page_size" | "cursor"
    >,
    options?: AuditRequestOptions
  ): Promise<AuditListResponse> {
    return this.list(
      {
        ...query,
        action: ["login_failed", "mfa_failed"],
        sort: "ts_desc",
      },
      options
    );
  },

  async getActorActivity(
    actorId: string | number,
    query?: Omit<AuditQuery, "actor_id">,
    options?: AuditRequestOptions
  ): Promise<AuditListResponse> {
    return this.list({ ...query, actor_id: actorId }, options);
  },

  async getResourceActivity(
    resourceType: string,
    resourceId: string,
    query?: Omit<AuditQuery, "resource_type" | "resource_id">,
    options?: AuditRequestOptions
  ): Promise<AuditListResponse> {
    return this.list(
      { ...query, resource_type: resourceType, resource_id: resourceId },
      options
    );
  },

  async getQuarantineActivity(
    documentId: string,
    query?: Omit<AuditQuery, "resource_type" | "resource_id" | "action">,
    options?: AuditRequestOptions
  ): Promise<AuditListResponse> {
    return this.list(
      {
        ...query,
        resource_type: "document",
        resource_id: documentId,
        action: [
          "quarantine.release",
          "quarantine.delete",
          "quarantine.purge",
          "quarantine.hold",
        ],
        sort: "ts_desc",
      },
      options
    );
  },

  async listAll(
    query?: AuditQuery,
    options?: AuditRequestOptions & { maxItems?: number }
  ): Promise<AuditEvent[]> {
    const maxItems = options?.maxItems ?? 5_000;
    const pageSize = query?.page_size ?? AUDIT_DEFAULT_PAGE_SIZE;
    const out: AuditEvent[] = [];
    let page = query?.page ?? 1;
    let cursor = query?.cursor;

    while (out.length < maxItems) {
      const res = await this.list(
        {
          ...query,
          page: cursor ? undefined : page,
          cursor,
          page_size: pageSize,
        },
        options
      );
      out.push(...res.items);
      if (out.length >= maxItems) break;
      if (res.next_cursor) {
        cursor = res.next_cursor;
        continue;
      }
      if (res.has_more === false) break;
      if (!res.items.length || res.items.length < pageSize) break;
      page += 1;
      if (page > 200) break;
    }

    return out.slice(0, maxItems);
  },

  async export(
    request: AuditExportRequest = {},
    options?: AuditRequestOptions
  ): Promise<AuditExportResult> {
    const { format = "csv", ...filters } = request;
    return apiClient.post<AuditExportResult>(
      "/api/v1/audit/export",
      { format, ...filters },
      {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs ?? 60_000,
        noRetry: options?.noRetry,
        skipAuth: options?.skipAuth,
      }
    );
  },

  async getExportStatus(
    jobId: string,
    options?: AuditRequestOptions
  ): Promise<AuditExportResult> {
    return apiClient.get<AuditExportResult>(
      `/api/v1/audit/export/${encodeURIComponent(jobId)}`,
      {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
        noRetry: options?.noRetry,
        skipAuth: options?.skipAuth,
      }
    );
  },

  async downloadExport(
    resultOrJob: AuditExportResult | string,
    options?: AuditRequestOptions & { filename?: string; pollMs?: number }
  ): Promise<void> {
    if (typeof window === "undefined" || typeof document === "undefined") {
      throw new ApiError("downloadExport requires a browser environment.");
    }

    let result: AuditExportResult =
      typeof resultOrJob === "string"
        ? { job_id: resultOrJob, status: "processing" }
        : resultOrJob;

    const pollMs = options?.pollMs ?? AUDIT_EXPORT_POLL_MS;
    const deadline = Date.now() + AUDIT_EXPORT_TIMEOUT_MS;

    while (
      result.status === "processing" &&
      result.job_id &&
      Date.now() < deadline
    ) {
      await sleep(pollMs, options?.signal);
      result = await this.getExportStatus(result.job_id, options);
    }

    if (result.status === "failed") {
      throw new ApiError(result.error || "Audit export failed.", {
        code: "export_failed",
      });
    }
    if (result.status === "expired") {
      throw new ApiError("Audit export link expired.", {
        code: "export_expired",
      });
    }
    if (result.status === "processing") {
      throw new ApiError("Audit export timed out.", {
        code: "export_timeout",
      });
    }

    const filename =
      options?.filename ||
      result.filename ||
      `audit-export-${new Date().toISOString().slice(0, 10)}.csv`;

    if (result.download_url) {
      const a = document.createElement("a");
      a.href = result.download_url;
      a.download = filename;
      a.rel = "noopener";
      if (
        result.download_url.startsWith("http") &&
        !result.download_url.startsWith(window.location.origin)
      ) {
        a.target = "_blank";
      }
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    if (result.job_id) {
      const token = apiClient.getAccessToken();
      const base = apiClient.getBaseUrl();
      const res = await fetch(
        `${base}/api/v1/audit/export/${encodeURIComponent(result.job_id)}/file`,
        {
          credentials: "include",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: options?.signal,
        }
      );
      if (!res.ok) {
        throw new ApiError(`Failed to download audit export (${res.status}).`, {
          status: res.status,
        });
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      try {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
      return;
    }

    throw new ApiError("Export result has no download_url or job_id.");
  },

  subscribe(options?: AuditStreamOptions): AuditStreamSubscription {
    return createAuditStream(options ?? {});
  },

  clearCache: clearAuditCache,
};

export default AuditService;