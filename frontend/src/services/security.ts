/**
 * Enterprise security service.
 * Path: frontend/src/services/security.ts
 *
 * Backend (prefix /api/v1/security):
 *   GET    /health
 *   GET    /status
 *   GET    /telemetry/summary
 *   POST   /scan/text
 *   POST   /scan/phishing
 *   GET    /quarantine
 *   GET    /quarantine/stats
 *   GET    /quarantine/{document_id}
 *   POST   /quarantine/{document_id}/release
 *   POST   /quarantine/release-batch
 *   DELETE /quarantine/{document_id}
 *   DELETE /quarantine          (batch body: { document_ids })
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

export type SecuritySeverity =
  | "info"
  | "low"
  | "medium"
  | "high"
  | "critical";

export interface SecurityEvent {
  id: string;
  timestamp: string;
  threat_type: string;
  severity: SecuritySeverity | string;
  document_id?: string;
  detail?: string;
  source_ip?: string;
  detector?: string;
  confidence_score?: number;
  filename?: string;
  status?: string;
}

export interface SecurityEventList {
  events: SecurityEvent[];
  total: number;
  buffer_capacity?: number;
}

export interface SecurityStats {
  buffered?: number;
  buffer_capacity?: number;
  subscribers?: number;
  critical_events?: number;
  high_events?: number;
  medium_events?: number;
  quarantined_documents?: number;
  prompt_injections?: number;
  secret_exposures?: number;
  dlp_detections?: number;
  rag_queries?: number;
  total_caught?: number;
  active_threats?: number;
  events?: unknown[];
  quarantine?: Record<string, unknown>;
  vector_store?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface QuarantineItem {
  /** Canonical id used by release/delete APIs */
  document_id: string;
  id?: string;
  filename?: string;
  file_name?: string;
  reason?: string;
  threat_detected?: string;
  severity?: string;
  risk_tier?: string;
  quarantined_at?: string | number;
  expires_at?: string | number;
  status?: string;
  reviewer_id?: string;
  reviewed_at?: string | number;
  notes?: string;
  metadata?: Record<string, unknown>;
  risk_score?: number;
  findings?: string[];
  tenant_id?: string;
  released_at?: string | number;
  [key: string]: unknown;
}

export interface QuarantineListResponse {
  items: QuarantineItem[];
  total: number;
  count?: number;
  skip?: number;
  offset?: number;
  limit?: number;
}

export interface QuarantineQuery {
  q?: string;
  severity?: string;
  status?: string;
  risk_tier?: string;
  tenant_id?: string;
  min_risk_score?: number;
  from?: string;
  to?: string;
  skip?: number;
  offset?: number;
  limit?: number;
}

export interface QuarantineStats {
  total_quarantined: number;
  average_risk_score?: number;
  tenants_affected?: number;
  risk_tier_breakdown?: Record<string, number>;
  by_severity?: Record<string, number>;
  by_threat?: Record<string, number>;
  expired?: number;
  pending_review?: number;
  [key: string]: unknown;
}

export interface QuarantineActionResult {
  ok: boolean;
  document_id: string;
  status?: string;
  message?: string;
  detail?: string;
  item?: QuarantineItem | Record<string, unknown>;
}

export interface BulkQuarantineResult {
  succeeded: string[];
  failed: Array<{ document_id: string; reason: string }>;
  total: number;
  items?: QuarantineItem[];
}

export interface ScanFinding {
  type?: string;
  label?: string;
  category?: string;
  severity?: string;
  excerpt?: string;
  [key: string]: unknown;
}

export interface ScanResponse {
  flagged: boolean;
  severity: SecuritySeverity | string;
  risk_score: number;
  findings: Array<string | ScanFinding>;
  categories?: string[];
  message?: string;
  detail?: string;
  status?: string;
  threats_detected?: string[];
  is_flagged?: boolean;
  passed?: boolean;
  details?: Record<string, unknown>;
  scan?: Record<string, unknown>;
}

export interface HeaderVerifyResponse {
  passed: boolean;
  risk_score: number;
  threats_detected: string[];
  details?: {
    spf_status?: string;
    dkim_status?: string;
    dmarc_status?: string;
    [key: string]: unknown;
  };
}

export type SecurityRequestOptions = Pick<
  ApiRequestOptions,
  "signal" | "timeoutMs" | "noRetry" | "skipAuth" | "headers"
>;

export { getApiErrorMessage, ApiError };

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function toParams(
  query?: Record<string, string | number | boolean | undefined | null>
): QueryParams {
  if (!query) return {};
  const p: QueryParams = {};
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") p[k] = v;
  }
  return p;
}

function assertId(id: string, label = "document id"): string {
  const v = String(id ?? "").trim();
  if (!v) {
    throw new ApiError(`Missing ${label}.`, { code: "validation" });
  }
  return v;
}

function isMissingRoute(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 404 || err.status === 405 || err.status === 501)
  );
}

function normalizeEvent(raw: Record<string, unknown>): SecurityEvent {
  return {
    id: String(raw.id ?? raw.event_id ?? `${Date.now()}`),
    timestamp: String(
      raw.timestamp ?? raw.ts ?? raw.created_at ?? new Date().toISOString()
    ),
    threat_type: String(
      raw.threat_type ?? raw.action ?? raw.event_type ?? "event"
    ),
    severity: String(raw.severity ?? "info"),
    document_id:
      raw.document_id != null ? String(raw.document_id) : undefined,
    detail:
      raw.detail != null
        ? String(raw.detail)
        : raw.message != null
          ? String(raw.message)
          : undefined,
    source_ip: raw.source_ip != null ? String(raw.source_ip) : undefined,
    detector: raw.detector != null ? String(raw.detector) : undefined,
    confidence_score:
      typeof raw.confidence_score === "number"
        ? raw.confidence_score
        : undefined,
    filename:
      raw.filename != null
        ? String(raw.filename)
        : raw.file_name != null
          ? String(raw.file_name)
          : undefined,
    status: raw.status != null ? String(raw.status) : undefined,
  };
}

function normalizeEventList(raw: unknown): SecurityEventList {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list =
    (Array.isArray(obj.events) && obj.events) ||
    (Array.isArray(obj.items) && obj.items) ||
    (Array.isArray(raw) ? raw : []);
  const events = (list as Record<string, unknown>[]).map(normalizeEvent);
  return {
    events,
    total: typeof obj.total === "number" ? obj.total : events.length,
    buffer_capacity:
      typeof obj.buffer_capacity === "number"
        ? obj.buffer_capacity
        : undefined,
  };
}

function normalizeQuarantineItem(raw: Record<string, unknown>): QuarantineItem {
  const documentId = String(
    raw.document_id ?? raw.id ?? raw.quarantine_id ?? raw.uuid ?? ""
  );
  const filename =
    raw.filename != null
      ? String(raw.filename)
      : raw.file_name != null
        ? String(raw.file_name)
        : raw.title != null
          ? String(raw.title)
          : undefined;

  return {
    document_id: documentId,
    id: documentId || undefined,
    filename,
    file_name: filename,
    reason:
      raw.reason != null
        ? String(raw.reason)
        : raw.threat_detected != null
          ? String(raw.threat_detected)
          : raw.detail != null
            ? String(raw.detail)
            : undefined,
    threat_detected:
      raw.threat_detected != null ? String(raw.threat_detected) : undefined,
    severity:
      raw.severity != null
        ? String(raw.severity)
        : raw.risk_tier != null
          ? String(raw.risk_tier)
          : undefined,
    risk_tier: raw.risk_tier != null ? String(raw.risk_tier) : undefined,
    quarantined_at: (raw.quarantined_at ??
      raw.created_at ??
      raw.date ??
      raw.ts) as string | number | undefined,
    expires_at: raw.expires_at as string | number | undefined,
    status: raw.status != null ? String(raw.status) : "quarantined",
    reviewer_id:
      raw.reviewer_id != null
        ? String(raw.reviewer_id)
        : raw.released_by != null
          ? String(raw.released_by)
          : undefined,
    reviewed_at: (raw.reviewed_at ?? raw.released_at) as
      | string
      | number
      | undefined,
    notes: raw.notes != null ? String(raw.notes) : undefined,
    metadata:
      raw.metadata && typeof raw.metadata === "object"
        ? (raw.metadata as Record<string, unknown>)
        : undefined,
    risk_score:
      typeof raw.risk_score === "number" ? raw.risk_score : undefined,
    findings: Array.isArray(raw.findings)
      ? raw.findings.map(String)
      : undefined,
    tenant_id: raw.tenant_id != null ? String(raw.tenant_id) : undefined,
    released_at: raw.released_at as string | number | undefined,
  };
}

function normalizeQuarantineList(raw: unknown): QuarantineListResponse {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list =
    (Array.isArray(obj.items) && obj.items) ||
    (Array.isArray(obj.documents) && obj.documents) ||
    (Array.isArray(obj.results) && obj.results) ||
    (Array.isArray(raw) ? raw : []);
  const items = (list as Record<string, unknown>[])
    .map(normalizeQuarantineItem)
    .filter((i) => Boolean(i.document_id));

  const total =
    typeof obj.total === "number"
      ? obj.total
      : typeof obj.count === "number"
        ? obj.count
        : items.length;

  return {
    items,
    total,
    count: typeof obj.count === "number" ? obj.count : total,
    skip: typeof obj.skip === "number" ? obj.skip : undefined,
    offset:
      typeof obj.offset === "number"
        ? obj.offset
        : typeof obj.skip === "number"
          ? obj.skip
          : undefined,
    limit: typeof obj.limit === "number" ? obj.limit : undefined,
  };
}

function normalizeActionResult(
  documentId: string,
  raw: unknown,
  fallbackStatus: string
): QuarantineActionResult {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const itemRaw =
    obj.item && typeof obj.item === "object"
      ? (obj.item as Record<string, unknown>)
      : undefined;

  return {
    ok: true,
    document_id: String(obj.document_id ?? documentId),
    status: String(obj.status ?? fallbackStatus),
    message:
      obj.message != null
        ? String(obj.message)
        : obj.detail != null
          ? String(obj.detail)
          : undefined,
    detail: obj.detail != null ? String(obj.detail) : undefined,
    item: itemRaw ? normalizeQuarantineItem(itemRaw) : undefined,
  };
}

async function tryGet<T>(
  paths: string[],
  options?: SecurityRequestOptions
): Promise<T> {
  let lastErr: unknown;
  for (const path of paths) {
    try {
      return await apiClient.get<T>(path, options);
    } catch (err) {
      lastErr = err;
      if (!isMissingRoute(err)) throw err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new ApiError("Endpoint unavailable.");
}

async function tryPost<T>(
  paths: string[],
  body?: unknown,
  options?: SecurityRequestOptions
): Promise<T> {
  let lastErr: unknown;
  for (const path of paths) {
    try {
      return await apiClient.post<T>(path, body ?? {}, options);
    } catch (err) {
      lastErr = err;
      if (!isMissingRoute(err)) throw err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new ApiError("Endpoint unavailable.");
}

async function tryDelete<T>(
  paths: string[],
  body?: unknown,
  options?: SecurityRequestOptions
): Promise<T> {
  let lastErr: unknown;
  for (const path of paths) {
    try {
      // Prefer body-aware delete when client supports it
      const client = apiClient as {
        delete: (
          url: string,
          opts?: SecurityRequestOptions & { body?: unknown; data?: unknown }
        ) => Promise<T>;
      };
      return await client.delete(path, {
        ...options,
        body,
        data: body,
      });
    } catch (err) {
      lastErr = err;
      if (!isMissingRoute(err)) throw err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new ApiError("Endpoint unavailable.");
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids.map((x) => String(x).trim()).filter(Boolean))];
}

function quarantineQueryParams(query?: QuarantineQuery): QueryParams {
  if (!query) return {};
  const skip =
    query.skip ??
    (typeof query.offset === "number" ? query.offset : undefined);
  return toParams({
    q: query.q,
    severity: query.severity,
    status: query.status,
    risk_tier: query.risk_tier,
    tenant_id: query.tenant_id,
    min_risk_score: query.min_risk_score,
    from: query.from,
    to: query.to,
    skip,
    limit: query.limit,
  });
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

const SecurityService = {
  // ---- Events / telemetry -------------------------------------------------

  async listEvents(
    query?: { limit?: number; severity?: string; threat_type?: string },
    options?: SecurityRequestOptions
  ): Promise<SecurityEventList> {
    try {
      const raw = await apiClient.get<unknown>("/api/v1/security/events", {
        params: toParams(query),
        ...options,
      });
      return normalizeEventList(raw);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        const st = await this.getStats(options);
        const embedded = Array.isArray(st.events) ? st.events : [];
        return normalizeEventList({
          events: embedded,
          total: embedded.length,
        });
      }
      throw err;
    }
  },

  async getStats(options?: SecurityRequestOptions): Promise<SecurityStats> {
    return tryGet<SecurityStats>(
      [
        "/api/v1/security/telemetry/summary",
        "/api/v1/security/events/stats",
        "/api/v1/security/summary",
        "/api/v1/security/status",
      ],
      options
    );
  },

  async health(
    options?: SecurityRequestOptions
  ): Promise<{ status: string; [key: string]: unknown }> {
    return apiClient.get("/api/v1/security/health", options);
  },

  async getStatus(
    options?: SecurityRequestOptions
  ): Promise<Record<string, unknown>> {
    return apiClient.get("/api/v1/security/status", options);
  },

  subscribeEvents(
    handlers: {
      onEvent?: (event: SecurityEvent) => void;
      onError?: (err: Error) => void;
      onOpen?: () => void;
    },
    query?: { severity?: string }
  ): { close: () => void } {
    if (typeof EventSource === "undefined") {
      throw new ApiError("EventSource is not available in this environment.", {
        code: "environment",
      });
    }

    const base = apiClient.getBaseUrl();
    const token = apiClient.getAccessToken?.() ?? null;
    const url = new URL(`${base}/api/v1/security/events/stream`);
    if (token) url.searchParams.set("access_token", token);
    if (query?.severity) url.searchParams.set("severity", query.severity);

    const es = new EventSource(url.toString(), {
      withCredentials: true,
    } as EventSourceInit);

    es.onopen = () => {
      handlers.onOpen?.();
    };
    es.onmessage = (ev: MessageEvent<string>) => {
      try {
        const data = JSON.parse(ev.data) as Record<string, unknown>;
        handlers.onEvent?.(normalizeEvent(data));
      } catch (err) {
        handlers.onError?.(
          err instanceof Error ? err : new Error("Bad SSE payload")
        );
      }
    };
    es.onerror = () => {
      handlers.onError?.(new ApiError("Security event stream error."));
    };

    return {
      close: () => {
        es.close();
      },
    };
  },

  // ---- Quarantine ---------------------------------------------------------

  async listQuarantine(
    query?: QuarantineQuery,
    options?: SecurityRequestOptions
  ): Promise<QuarantineListResponse> {
    const params = quarantineQueryParams(query);
    try {
      const raw = await apiClient.get<unknown>("/api/v1/security/quarantine", {
        params,
        ...options,
      });
      return normalizeQuarantineList(raw);
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      const raw = await apiClient.get<unknown>("/api/v1/documents/quarantine", {
        params,
        ...options,
      });
      return normalizeQuarantineList(raw);
    }
  },

  async getQuarantineItem(
    documentId: string,
    options?: SecurityRequestOptions
  ): Promise<QuarantineItem> {
    const id = assertId(documentId);
    const raw = await tryGet<Record<string, unknown>>(
      [
        `/api/v1/security/quarantine/${encodeURIComponent(id)}`,
        `/api/v1/documents/quarantine/${encodeURIComponent(id)}`,
      ],
      options
    );
    return normalizeQuarantineItem(raw);
  },

  async releaseFromQuarantine(
    documentId: string,
    body?: { notes?: string; reviewer_id?: string },
    options?: SecurityRequestOptions
  ): Promise<QuarantineActionResult> {
    const id = assertId(documentId);
    try {
      const raw = await apiClient.post<unknown>(
        `/api/v1/security/quarantine/${encodeURIComponent(id)}/release`,
        body ?? {},
        options
      );
      return normalizeActionResult(id, raw, "released");
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      const raw = await apiClient.post<unknown>(
        `/api/v1/documents/quarantine/${encodeURIComponent(id)}/release`,
        body ?? {},
        options
      );
      return normalizeActionResult(id, raw, "released");
    }
  },

  /** Alias used by some UI handlers */
  async releaseQuarantine(
    documentId: string,
    body?: { notes?: string; reviewer_id?: string },
    options?: SecurityRequestOptions
  ): Promise<QuarantineActionResult> {
    return this.releaseFromQuarantine(documentId, body, options);
  },

  async approveQuarantine(
    documentId: string,
    body?: { notes?: string; reviewer_id?: string },
    options?: SecurityRequestOptions
  ): Promise<QuarantineActionResult> {
    // Prefer explicit approve routes; fall back to release (enterprise path).
    const id = assertId(documentId);
    try {
      await tryPost(
        [
          `/api/v1/security/quarantine/${encodeURIComponent(id)}/approve`,
          `/api/v1/security/quarantine/${encodeURIComponent(id)}/review`,
        ],
        body ?? {},
        options
      );
      return { ok: true, document_id: id, status: "approved" };
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      return this.releaseFromQuarantine(id, body, options);
    }
  },

  async deleteQuarantine(
    documentId: string,
    options?: SecurityRequestOptions
  ): Promise<QuarantineActionResult> {
    const id = assertId(documentId);
    const raw = await tryDelete<unknown>(
      [
        `/api/v1/security/quarantine/${encodeURIComponent(id)}`,
        `/api/v1/documents/quarantine/${encodeURIComponent(id)}`,
      ],
      undefined,
      options
    );
    return normalizeActionResult(id, raw, "deleted");
  },

  async bulkReleaseQuarantine(
    documentIds: string[],
    options?: SecurityRequestOptions & { notes?: string }
  ): Promise<BulkQuarantineResult> {
    const ids = uniqueIds(documentIds);
    if (!ids.length) {
      throw new ApiError("No document ids provided.", { code: "validation" });
    }

    // Primary: backend release-batch
    try {
      const res = await apiClient.post<{
        status?: string;
        requested?: number;
        succeeded?: number;
        items?: Record<string, unknown>[];
        failed_ids?: string[];
      }>("/api/v1/security/quarantine/release-batch", {
        document_ids: ids,
        notes: options?.notes,
      }, options);

      const items = Array.isArray(res?.items)
        ? res.items.map((r) => normalizeQuarantineItem(r))
        : [];
      const succeeded = items
        .map((i) => i.document_id)
        .filter(Boolean);
      const failedIds = Array.isArray(res?.failed_ids) ? res.failed_ids : [];
      const failed = failedIds.map((document_id) => ({
        document_id,
        reason: "not in quarantine",
      }));

      // If backend only returned counts, derive succeeded from requested − failed
      if (!succeeded.length && typeof res?.succeeded === "number") {
        const failedSet = new Set(failedIds);
        for (const id of ids) {
          if (!failedSet.has(id)) succeeded.push(id);
        }
      }

      return {
        succeeded,
        failed,
        total: res?.requested ?? ids.length,
        items,
      };
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
    }

    // Legacy bulk path
    try {
      const res = await apiClient.post<Partial<BulkQuarantineResult>>(
        "/api/v1/security/quarantine/bulk-release",
        { document_ids: ids, notes: options?.notes },
        options
      );
      if (res && Array.isArray(res.succeeded)) {
        return {
          succeeded: res.succeeded,
          failed: res.failed ?? [],
          total: res.total ?? ids.length,
        };
      }
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
    }

    // Sequential fallback
    const succeeded: string[] = [];
    const failed: Array<{ document_id: string; reason: string }> = [];
    for (const id of ids) {
      try {
        await this.releaseFromQuarantine(
          id,
          { notes: options?.notes },
          options
        );
        succeeded.push(id);
      } catch (e) {
        failed.push({ document_id: id, reason: getApiErrorMessage(e) });
      }
    }
    return { succeeded, failed, total: ids.length };
  },

  async bulkDeleteQuarantine(
    documentIds: string[],
    options?: SecurityRequestOptions
  ): Promise<BulkQuarantineResult> {
    const ids = uniqueIds(documentIds);
    if (!ids.length) {
      throw new ApiError("No document ids provided.", { code: "validation" });
    }

    // Primary: DELETE /quarantine with body
    try {
      const res = await tryDelete<{
        status?: string;
        requested?: number;
        succeeded?: number;
        failed_ids?: string[];
      }>(
        ["/api/v1/security/quarantine"],
        { document_ids: ids },
        options
      );
      const failedIds = Array.isArray(res?.failed_ids) ? res.failed_ids : [];
      const failedSet = new Set(failedIds);
      const succeeded =
        typeof res?.succeeded === "number"
          ? ids.filter((id) => !failedSet.has(id)).slice(0, res.succeeded)
          : ids.filter((id) => !failedSet.has(id));
      return {
        succeeded,
        failed: failedIds.map((document_id) => ({
          document_id,
          reason: "delete failed",
        })),
        total: res?.requested ?? ids.length,
      };
    } catch (err) {
      if (!isMissingRoute(err)) {
        // fall through to sequential if body-delete unsupported
        if (!(err instanceof ApiError && err.status === 405)) throw err;
      }
    }

    try {
      const res = await apiClient.post<Partial<BulkQuarantineResult>>(
        "/api/v1/security/quarantine/bulk-delete",
        { document_ids: ids },
        options
      );
      if (res && Array.isArray(res.succeeded)) {
        return {
          succeeded: res.succeeded,
          failed: res.failed ?? [],
          total: res.total ?? ids.length,
        };
      }
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
    }

    const succeeded: string[] = [];
    const failed: Array<{ document_id: string; reason: string }> = [];
    for (const id of ids) {
      try {
        await this.deleteQuarantine(id, options);
        succeeded.push(id);
      } catch (e) {
        failed.push({ document_id: id, reason: getApiErrorMessage(e) });
      }
    }
    return { succeeded, failed, total: ids.length };
  },

  async getQuarantineStats(
    options?: SecurityRequestOptions & { tenant_id?: string }
  ): Promise<QuarantineStats> {
    try {
      const raw = await apiClient.get<QuarantineStats>(
        "/api/v1/security/quarantine/stats",
        {
          params: toParams({ tenant_id: options?.tenant_id }),
          ...options,
        }
      );
      return {
        total_quarantined: Number(raw.total_quarantined ?? 0),
        average_risk_score:
          typeof raw.average_risk_score === "number"
            ? raw.average_risk_score
            : undefined,
        tenants_affected:
          typeof raw.tenants_affected === "number"
            ? raw.tenants_affected
            : undefined,
        risk_tier_breakdown: raw.risk_tier_breakdown,
        by_severity: raw.by_severity,
        by_threat: raw.by_threat,
        ...raw,
      };
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 404) throw err;
      const list = await this.listQuarantine({ limit: 200 }, options);
      const by_severity: Record<string, number> = {};
      const risk_tier_breakdown: Record<string, number> = {};
      for (const item of list.items) {
        const s = String(item.severity ?? "unknown").toLowerCase();
        by_severity[s] = (by_severity[s] ?? 0) + 1;
        const tier = String(item.risk_tier ?? "unknown");
        risk_tier_breakdown[tier] = (risk_tier_breakdown[tier] ?? 0) + 1;
      }
      return {
        total_quarantined: list.total,
        by_severity,
        risk_tier_breakdown,
      };
    }
  },

  async exportQuarantine(
    options?: SecurityRequestOptions
  ): Promise<{ data: string | QuarantineItem[]; count?: number }> {
    try {
      return await apiClient.get("/api/v1/security/quarantine/export", options);
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      const list = await this.listQuarantine({ limit: 500 }, options);
      return { data: list.items, count: list.total };
    }
  },

  async importQuarantine(
    payload: string | QuarantineItem[],
    options?: SecurityRequestOptions
  ): Promise<{ imported: number }> {
    const body =
      typeof payload === "string" ? { data: payload } : { items: payload };
    return apiClient.post("/api/v1/security/quarantine/import", body, options);
  },

  async clearQuarantine(
    options?: SecurityRequestOptions
  ): Promise<{ ok: boolean; cleared?: number }> {
    // Prefer explicit clear if backend adds it later; otherwise no-op safe path.
    try {
      return await apiClient.delete("/api/v1/security/quarantine/clear", options);
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      return { ok: false, cleared: 0 };
    }
  },

  // ---- Scans --------------------------------------------------------------

  async scanDocument(
    documentId: string,
    options?: SecurityRequestOptions
  ): Promise<ScanResponse> {
    const id = assertId(documentId);
    return tryPost<ScanResponse>(
      [
        `/api/v1/security/scan/${encodeURIComponent(id)}`,
        `/api/v1/security/scan-document/${encodeURIComponent(id)}`,
      ],
      {},
      options
    );
  },

  async scanUpload(
    file: File | Blob,
    options?: SecurityRequestOptions & {
      filename?: string;
      headersJson?: Record<string, unknown>;
    }
  ): Promise<ScanResponse> {
    const form = new FormData();
    const name =
      options?.filename ||
      (typeof File !== "undefined" && file instanceof File
        ? file.name
        : "upload.bin");
    form.append("file", file, name);
    if (options?.headersJson) {
      form.append("headers_json", JSON.stringify(options.headersJson));
    }
    return apiClient.upload<ScanResponse>(
      "/api/v1/security/scan-document",
      form,
      {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs ?? 60_000,
        noRetry: options?.noRetry ?? true,
        skipAuth: options?.skipAuth,
        headers: options?.headers,
      }
    );
  },

  async scanText(
    text: string,
    options?: SecurityRequestOptions
  ): Promise<ScanResponse> {
    const payload = String(text ?? "");
    if (!payload.trim()) {
      throw new ApiError("Text is required for scan.", { code: "validation" });
    }
    return apiClient.post<ScanResponse>(
      "/api/v1/security/scan/text",
      { text: payload },
      options
    );
  },

  async scanPrompt(
    text: string,
    options?: SecurityRequestOptions
  ): Promise<ScanResponse> {
    const payload = String(text ?? "");
    if (!payload.trim()) {
      throw new ApiError("Text is required for scan.", { code: "validation" });
    }
    try {
      return await apiClient.post<ScanResponse>(
        "/api/v1/security/scan-prompt",
        { text: payload },
        options
      );
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      return this.scanText(payload, options);
    }
  },

  async scanPhishing(
    payload: string,
    options?: SecurityRequestOptions & {
      scan_type?: "url" | "email" | "text";
    }
  ): Promise<ScanResponse> {
    return apiClient.post<ScanResponse>(
      "/api/v1/security/scan/phishing",
      {
        payload,
        scan_type: options?.scan_type ?? "text",
      },
      options
    );
  },

  async verifyHeaders(
    headers: Record<string, unknown>,
    options?: SecurityRequestOptions
  ): Promise<HeaderVerifyResponse> {
    return apiClient.post<HeaderVerifyResponse>(
      "/api/v1/security/verify-headers",
      { headers },
      options
    );
  },

  async publishEvent(
    body: {
      threat_type: string;
      severity?: string;
      document_id?: string;
      detail?: string;
      detector?: string;
    },
    options?: SecurityRequestOptions
  ): Promise<SecurityEvent> {
    const raw = await apiClient.post<Record<string, unknown>>(
      "/api/v1/security/events/publish",
      body,
      options
    );
    return normalizeEvent(raw);
  },
};

export default SecurityService;