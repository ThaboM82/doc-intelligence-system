/**
 * Enterprise RAG service.
 * Path: frontend/src/components/services/rag.ts
 *
 * Aligns with backend/routers/rag.py:
 *   POST /api/v1/rag/query
 *   POST /api/v1/rag/search  (or equivalent)
 *   GET  /api/v1/rag/...
 */
import {
  apiClient,
  ApiError,
  getApiErrorMessage,
  type ApiRequestOptions,
} from "./api";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RagCitation {
  document_id: string;
  chunk_id?: string;
  title?: string;
  filename?: string;
  file_name?: string;
  source_file?: string;
  page?: number;
  score?: number;
  similarity?: number;
  excerpt?: string;
  text?: string;
  n?: number;
}

export interface RagQueryRequest {
  query: string;
  question?: string;
  top_k?: number;
  filters?: {
    document_ids?: string[];
    tags?: string[];
    tenant_id?: string;
  };
  document_ids?: string[];
  temperature?: number;
  stream?: boolean;
  session_id?: string;
  include_citations?: boolean;
}

export interface RagQueryResponse {
  answer: string;
  citations: RagCitation[];
  sources?: RagCitation[];
  session_id?: string;
  model?: string;
  latency_ms?: number;
  retrieved?: number;
  confidence?: number;
}

export interface RagSearchHit {
  document_id: string;
  chunk_id: string;
  score: number;
  text: string;
  metadata?: Record<string, unknown>;
}

export interface RagSearchResponse {
  hits: RagSearchHit[];
  total?: number;
}

export type RagRequestOptions = Pick<
  ApiRequestOptions,
  "signal" | "timeoutMs" | "noRetry" | "skipAuth" | "headers"
>;

export { getApiErrorMessage, ApiError };

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function assertQuery(body: RagQueryRequest): string {
  const q = String(body.query ?? body.question ?? "").trim();
  if (!q) {
    throw new ApiError("Query text is required.", { code: "validation" });
  }
  if (q.length > 8000) {
    throw new ApiError("Query exceeds 8000 characters.", { code: "validation" });
  }
  return q;
}

function normalizeCitations(raw: unknown): RagCitation[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c, i) => {
    const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
    return {
      n: typeof o.n === "number" ? o.n : i + 1,
      document_id: String(
        o.document_id ?? o.doc_id ?? o.id ?? ""
      ),
      chunk_id: o.chunk_id != null ? String(o.chunk_id) : undefined,
      title: o.title != null ? String(o.title) : undefined,
      filename: String(
        o.filename ?? o.file_name ?? o.source_file ?? ""
      ),
      file_name: o.file_name != null ? String(o.file_name) : undefined,
      source_file:
        o.source_file != null ? String(o.source_file) : undefined,
      page: typeof o.page === "number" ? o.page : undefined,
      score:
        typeof o.score === "number"
          ? o.score
          : typeof o.similarity === "number"
            ? o.similarity
            : undefined,
      similarity:
        typeof o.similarity === "number" ? o.similarity : undefined,
      excerpt:
        o.excerpt != null
          ? String(o.excerpt)
          : o.text != null
            ? String(o.text)
            : undefined,
      text: o.text != null ? String(o.text) : undefined,
    };
  });
}

function normalizeQueryResponse(raw: unknown): RagQueryResponse {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const citations = normalizeCitations(
    obj.citations ?? obj.sources ?? obj.references
  );
  return {
    answer: String(obj.answer ?? obj.response ?? obj.text ?? ""),
    citations,
    sources: citations,
    session_id:
      obj.session_id != null ? String(obj.session_id) : undefined,
    model: obj.model != null ? String(obj.model) : undefined,
    latency_ms:
      typeof obj.latency_ms === "number" ? obj.latency_ms : undefined,
    retrieved:
      typeof obj.retrieved === "number" ? obj.retrieved : citations.length,
    confidence:
      typeof obj.confidence === "number" ? obj.confidence : undefined,
  };
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

const RagService = {
  /**
   * Retrieval-augmented answer.
   * POST /api/v1/rag/query
   */
  async query(
    body: RagQueryRequest,
    options?: RagRequestOptions
  ): Promise<RagQueryResponse> {
    const query = assertQuery(body);
    const payload = {
      ...body,
      query,
      question: body.question ?? query,
      top_k: body.top_k ?? 5,
      include_citations: body.include_citations ?? true,
    };
    const raw = await apiClient.post<unknown>("/api/v1/rag/query", payload, {
      timeoutMs: options?.timeoutMs ?? 60_000,
      signal: options?.signal,
      noRetry: options?.noRetry,
      skipAuth: options?.skipAuth,
      headers: options?.headers,
    });
    return normalizeQueryResponse(raw);
  },

  /**
   * Vector / hybrid search without generation.
   * POST /api/v1/rag/search
   */
  async search(
    body: Omit<RagQueryRequest, "temperature" | "stream">,
    options?: RagRequestOptions
  ): Promise<RagSearchResponse> {
    const query = assertQuery(body as RagQueryRequest);
    const raw = await apiClient.post<unknown>(
      "/api/v1/rag/search",
      { ...body, query, top_k: body.top_k ?? 8 },
      {
        timeoutMs: options?.timeoutMs ?? 30_000,
        signal: options?.signal,
        noRetry: options?.noRetry,
        skipAuth: options?.skipAuth,
        headers: options?.headers,
      }
    );
    const obj = (raw && typeof raw === "object" ? raw : {}) as Record<
      string,
      unknown
    >;
    const hitsRaw = (Array.isArray(obj.hits) && obj.hits) ||
      (Array.isArray(obj.results) && obj.results) ||
      [];
    const hits: RagSearchHit[] = (hitsRaw as Record<string, unknown>[]).map(
      (h) => ({
        document_id: String(h.document_id ?? h.doc_id ?? ""),
        chunk_id: String(h.chunk_id ?? h.id ?? ""),
        score: typeof h.score === "number" ? h.score : 0,
        text: String(h.text ?? h.content ?? ""),
        metadata:
          h.metadata && typeof h.metadata === "object"
            ? (h.metadata as Record<string, unknown>)
            : undefined,
      })
    );
    return {
      hits,
      total: typeof obj.total === "number" ? obj.total : hits.length,
    };
  },

  /**
   * Streaming answer via fetch + ReadableStream (SSE or NDJSON).
   * POST /api/v1/rag/query/stream  (falls back to non-stream query)
   */
  async queryStream(
    body: RagQueryRequest,
    handlers: {
      onToken?: (text: string) => void;
      onCitation?: (c: RagCitation) => void;
      onDone?: (full: RagQueryResponse) => void;
      onError?: (err: Error) => void;
    },
    options?: RagRequestOptions
  ): Promise<RagQueryResponse> {
    const query = assertQuery(body);
    const base = apiClient.getBaseUrl();
    const token = apiClient.getAccessToken();
    const headers: Record<string, string> = {
      Accept: "text/event-stream, application/x-ndjson, application/json",
      "Content-Type": "application/json",
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options?.headers) {
      for (const [k, v] of Object.entries(options.headers)) {
        if (v != null) headers[k] = String(v);
      }
    }

    let response: Response;
    try {
      response = await fetch(`${base}/api/v1/rag/query/stream`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          ...body,
          query,
          stream: true,
          top_k: body.top_k ?? 5,
        }),
        signal: options?.signal,
      });
    } catch (err) {
      // Fallback: non-streaming query
      try {
        const full = await this.query(body, options);
        for (const c of full.citations) handlers.onCitation?.(c);
        handlers.onToken?.(full.answer);
        handlers.onDone?.(full);
        return full;
      } catch (err2) {
        const e = err2 instanceof Error ? err2 : new Error(String(err2));
        handlers.onError?.(e);
        throw e;
      }
    }

    if (!response.ok) {
      // Endpoint missing → fallback
      if (response.status === 404 || response.status === 405) {
        const full = await this.query(body, options);
        for (const c of full.citations) handlers.onCitation?.(c);
        handlers.onToken?.(full.answer);
        handlers.onDone?.(full);
        return full;
      }
      const err = new ApiError(`RAG stream failed (${response.status}).`, {
        status: response.status,
      });
      handlers.onError?.(err);
      throw err;
    }

    const reader = response.body?.getReader();
    if (!reader) {
      const err = new ApiError("No response body for RAG stream.");
      handlers.onError?.(err);
      throw err;
    }

    const decoder = new TextDecoder();
    let buffer = "";
    let answer = "";
    const citations: RagCitation[] = [];
    let final: RagQueryResponse | null = null;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n");
        buffer = parts.pop() || "";
        for (const line of parts) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith(":")) continue;
          let jsonStr = trimmed;
          if (trimmed.startsWith("data:")) {
            jsonStr = trimmed.slice(5).trim();
          }
          if (jsonStr === "[DONE]") continue;
          try {
            const msg = JSON.parse(jsonStr) as Record<string, unknown>;
            if (typeof msg.token === "string") {
              answer += msg.token;
              handlers.onToken?.(msg.token);
            } else if (typeof msg.delta === "string") {
              answer += msg.delta;
              handlers.onToken?.(msg.delta);
            } else if (typeof msg.answer === "string" && msg.type !== "done") {
              // some servers send partial answer fields
            }
            if (msg.citation && typeof msg.citation === "object") {
              const c = normalizeCitations([msg.citation])[0];
              citations.push(c);
              handlers.onCitation?.(c);
            }
            if (Array.isArray(msg.citations)) {
              for (const c of normalizeCitations(msg.citations)) {
                citations.push(c);
                handlers.onCitation?.(c);
              }
            }
            if (msg.type === "done" || msg.done === true) {
              final = normalizeQueryResponse({
                ...msg,
                answer: msg.answer ?? answer,
                citations: msg.citations ?? citations,
              });
              handlers.onDone?.(final);
            }
          } catch {
            /* ignore partial JSON */
          }
        }
      }
      if (!final) {
        final = { answer, citations, sources: citations };
        handlers.onDone?.(final);
      }
      return final;
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      handlers.onError?.(e);
      throw e;
    }
  },
};

export default RagService;