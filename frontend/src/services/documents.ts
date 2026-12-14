/**
 * Enterprise documents service.
 * Path: frontend/src/components/services/documents.ts
 *
 * Aligns with backend/routers/documents.py:
 *   GET    /api/v1/documents
 *   POST   /api/v1/documents/upload
 *   GET    /api/v1/documents/{document_id}
 *   DELETE /api/v1/documents/{document_id}
 */
import {
  apiClient,
  ApiError,
  getApiErrorMessage,
  type ApiRequestOptions,
  type QueryParams,
} from "./api";

export type DocumentStatus =
  | "pending"
  | "scanning"
  | "processing"
  | "indexed"
  | "failed"
  | "quarantined"
  | "deleted"
  | "unknown";

export interface DocumentRecord {
  id: string;
  document_id?: string;
  title?: string;
  filename: string;
  content_type?: string;
  size_bytes?: number;
  status: DocumentStatus | string;
  tenant_id?: string;
  uploaded_by?: string;
  created_at?: string;
  updated_at?: string;
  uploaded_at?: string | number;
  tags?: string[];
  metadata?: Record<string, unknown>;
  page_count?: number;
  chunk_count?: number;
  chunks?: number;
  chunks_upserted?: number;
  checksum?: string;
  error_message?: string;
  text_snippet?: string;
  security_scan_passed?: boolean;
  collection?: string;
}

export interface DocumentListResponse {
  documents?: DocumentRecord[];
  items: DocumentRecord[];
  total: number;
  offset?: number;
  limit?: number;
  page?: number;
  page_size?: number;
  next_cursor?: string;
  has_more?: boolean;
  collection?: string;
}

export interface DocumentQuery {
  q?: string;
  status?: DocumentStatus | DocumentStatus[] | string;
  security_passed?: boolean;
  tag?: string | string[];
  uploaded_by?: string;
  from?: string;
  to?: string;
  offset?: number;
  limit?: number;
  page?: number;
  page_size?: number;
  cursor?: string;
  sort?: "created_desc" | "created_asc" | "name_asc" | "name_desc";
}

export interface DocumentUpdateBody {
  title?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export interface BulkDeleteResult {
  deleted: number;
  failed?: Array<{ id: string; reason: string }>;
}

export interface DownloadUrlResponse {
  url: string;
  expires_at?: string;
  filename?: string;
  content_type?: string;
}

export type DocRequestOptions = Pick<
  ApiRequestOptions,
  "signal" | "timeoutMs" | "noRetry" | "skipAuth" | "headers"
>;

export { getApiErrorMessage, ApiError };

function assertId(id: string, label = "document id"): string {
  const v = String(id ?? "").trim();
  if (!v) throw new ApiError(`Missing ${label}.`, { code: "validation" });
  return v;
}

function normalizeRecord(raw: Record<string, unknown>): DocumentRecord {
  const id = String(raw.id ?? raw.document_id ?? raw.documentId ?? "");
  return {
    id,
    document_id: String(raw.document_id ?? id),
    title: raw.title != null ? String(raw.title) : undefined,
    filename: String(raw.filename ?? raw.file_name ?? raw.name ?? id),
    content_type:
      raw.content_type != null ? String(raw.content_type) : undefined,
    size_bytes:
      typeof raw.size_bytes === "number"
        ? raw.size_bytes
        : typeof raw.size === "number"
          ? raw.size
          : undefined,
    status: String(raw.status ?? "unknown") as DocumentStatus,
    tenant_id: raw.tenant_id != null ? String(raw.tenant_id) : undefined,
    uploaded_by:
      raw.uploaded_by != null ? String(raw.uploaded_by) : undefined,
    created_at:
      raw.created_at != null
        ? String(raw.created_at)
        : raw.uploaded_at != null
          ? String(raw.uploaded_at)
          : undefined,
    updated_at: raw.updated_at != null ? String(raw.updated_at) : undefined,
    uploaded_at: raw.uploaded_at as string | number | undefined,
    tags: Array.isArray(raw.tags) ? (raw.tags as string[]) : undefined,
    metadata:
      raw.metadata && typeof raw.metadata === "object"
        ? (raw.metadata as Record<string, unknown>)
        : undefined,
    page_count:
      typeof raw.page_count === "number" ? raw.page_count : undefined,
    chunk_count:
      typeof raw.chunk_count === "number"
        ? raw.chunk_count
        : typeof raw.chunks === "number"
          ? raw.chunks
          : typeof raw.chunks_upserted === "number"
            ? raw.chunks_upserted
            : undefined,
    chunks: typeof raw.chunks === "number" ? raw.chunks : undefined,
    chunks_upserted:
      typeof raw.chunks_upserted === "number"
        ? raw.chunks_upserted
        : undefined,
    checksum: raw.checksum != null ? String(raw.checksum) : undefined,
    error_message:
      raw.error_message != null
        ? String(raw.error_message)
        : raw.error != null
          ? String(raw.error)
          : undefined,
    text_snippet:
      raw.text_snippet != null ? String(raw.text_snippet) : undefined,
    security_scan_passed:
      typeof raw.security_scan_passed === "boolean"
        ? raw.security_scan_passed
        : undefined,
    collection:
      raw.collection != null ? String(raw.collection) : undefined,
  };
}

function normalizeList(data: unknown): DocumentListResponse {
  const obj = (data && typeof data === "object" ? data : {}) as Record<
    string,
    unknown
  >;
  const rawList =
    (Array.isArray(obj.documents) && obj.documents) ||
    (Array.isArray(obj.items) && obj.items) ||
    (Array.isArray(obj.results) && obj.results) ||
    (Array.isArray(data) ? data : []);

  const items = (rawList as Record<string, unknown>[]).map(normalizeRecord);
  const total = typeof obj.total === "number" ? obj.total : items.length;
  const limit =
    typeof obj.limit === "number"
      ? obj.limit
      : typeof obj.page_size === "number"
        ? obj.page_size
        : undefined;
  const offset =
    typeof obj.offset === "number"
      ? obj.offset
      : typeof obj.page === "number" && limit
        ? (obj.page - 1) * limit
        : undefined;

  return {
    documents: items,
    items,
    total,
    offset,
    limit,
    page: typeof obj.page === "number" ? obj.page : undefined,
    page_size: limit,
    next_cursor:
      obj.next_cursor != null ? String(obj.next_cursor) : undefined,
    has_more:
      typeof obj.has_more === "boolean"
        ? obj.has_more
        : offset != null && limit != null
          ? offset + items.length < total
          : undefined,
    collection:
      obj.collection != null ? String(obj.collection) : undefined,
  };
}

function toParams(query?: DocumentQuery): QueryParams {
  if (!query) return {};
  const p: QueryParams = {};
  if (query.q) p.q = query.q;
  if (query.status != null) {
    p.status = Array.isArray(query.status)
      ? query.status.join(",")
      : query.status;
  }
  if (query.security_passed != null) p.security_passed = query.security_passed;
  if (query.tag != null) {
    p.tag = Array.isArray(query.tag) ? query.tag.join(",") : query.tag;
  }
  if (query.uploaded_by) p.uploaded_by = query.uploaded_by;
  if (query.from) p.from = query.from;
  if (query.to) p.to = query.to;
  if (query.offset != null) p.offset = query.offset;
  if (query.limit != null) p.limit = query.limit;
  if (query.offset == null && query.page != null) {
    const size = query.page_size ?? query.limit ?? 50;
    p.offset = Math.max(0, (query.page - 1) * size);
    p.limit = size;
  } else if (query.page_size != null && query.limit == null) {
    p.limit = query.page_size;
  }
  if (query.cursor) p.cursor = query.cursor;
  if (query.sort) p.sort = query.sort;
  return p;
}

const DocumentsService = {
  async list(
    query?: DocumentQuery,
    options?: DocRequestOptions
  ): Promise<DocumentListResponse> {
    const raw = await apiClient.get<unknown>("/api/v1/documents", {
      params: toParams(query),
      ...options,
    });
    return normalizeList(raw);
  },

  async listAll(
    query?: Omit<DocumentQuery, "offset" | "page" | "cursor">,
    options?: DocRequestOptions & { maxPages?: number; pageSize?: number }
  ): Promise<DocumentRecord[]> {
    const pageSize = options?.pageSize ?? query?.limit ?? 50;
    const maxPages = options?.maxPages ?? 50;
    const out: DocumentRecord[] = [];
    let offset = 0;
    for (let i = 0; i < maxPages; i++) {
      const page = await this.list(
        { ...query, offset, limit: pageSize },
        options
      );
      out.push(...page.items);
      if (page.items.length < pageSize) break;
      if (page.total != null && out.length >= page.total) break;
      offset += pageSize;
    }
    return out;
  },

  async getById(
    id: string,
    options?: DocRequestOptions
  ): Promise<DocumentRecord> {
    const docId = assertId(id);
    const raw = await apiClient.get<Record<string, unknown>>(
      `/api/v1/documents/${encodeURIComponent(docId)}`,
      options
    );
    return normalizeRecord(raw);
  },

  async update(
    id: string,
    body: DocumentUpdateBody,
    options?: DocRequestOptions
  ): Promise<DocumentRecord> {
    const docId = assertId(id);
    const raw = await apiClient.patch<Record<string, unknown>>(
      `/api/v1/documents/${encodeURIComponent(docId)}`,
      body,
      options
    );
    return normalizeRecord(raw);
  },

  async remove(
    id: string,
    options?: DocRequestOptions
  ): Promise<{ ok: boolean; id: string }> {
    const docId = assertId(id);
    await apiClient.delete(
      `/api/v1/documents/${encodeURIComponent(docId)}`,
      options
    );
    return { ok: true, id: docId };
  },

  async bulkDelete(
    ids: string[],
    options?: DocRequestOptions
  ): Promise<BulkDeleteResult> {
    const unique = [
      ...new Set(ids.map((x) => String(x).trim()).filter(Boolean)),
    ];
    if (!unique.length) {
      throw new ApiError("No document ids provided.", { code: "validation" });
    }
    try {
      const res = await apiClient.post<BulkDeleteResult>(
        "/api/v1/documents/bulk-delete",
        { ids: unique },
        { ...options, noRetry: true }
      );
      if (res && typeof res.deleted === "number") return res;
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status &&
        err.status < 500 &&
        err.status !== 404 &&
        err.status !== 405
      ) {
        /* sequential fallback */
      }
    }
    let deleted = 0;
    const failed: Array<{ id: string; reason: string }> = [];
    for (const id of unique) {
      try {
        await this.remove(id, options);
        deleted += 1;
      } catch (err) {
        failed.push({ id, reason: getApiErrorMessage(err) });
      }
    }
    return { deleted, failed: failed.length ? failed : undefined };
  },

  async reindex(
    id: string,
    options?: DocRequestOptions
  ): Promise<DocumentRecord> {
    const docId = assertId(id);
    const raw = await apiClient.post<Record<string, unknown>>(
      `/api/v1/documents/${encodeURIComponent(docId)}/reindex`,
      {},
      options
    );
    return normalizeRecord(raw);
  },

  async getDownloadUrl(
    id: string,
    options?: DocRequestOptions
  ): Promise<DownloadUrlResponse> {
    const docId = assertId(id);
    return apiClient.get<DownloadUrlResponse>(
      `/api/v1/documents/${encodeURIComponent(docId)}/download-url`,
      options
    );
  },

  async download(
    id: string,
    options?: DocRequestOptions & { filename?: string }
  ): Promise<void> {
    if (typeof window === "undefined" || typeof document === "undefined") {
      throw new ApiError("download requires a browser environment.", {
        code: "environment",
      });
    }
    const { url, filename } = await this.getDownloadUrl(id, options);
    const a = document.createElement("a");
    a.href = url;
    a.download = options?.filename || filename || id;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  },

  async listFailed(options?: DocRequestOptions): Promise<DocumentRecord[]> {
    const [failed, quarantined] = await Promise.all([
      this.list({ status: "failed", limit: 100 }, options),
      this.list({ status: "quarantined", limit: 100 }, options),
    ]);
    const map = new Map<string, DocumentRecord>();
    for (const d of [...failed.items, ...quarantined.items]) {
      map.set(d.id, d);
    }
    return [...map.values()];
  },
};

export default DocumentsService;