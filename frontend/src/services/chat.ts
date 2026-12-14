/**
 * Enterprise chat service (sessions + messages on top of RAG).
 * Path: frontend/src/components/services/chat.ts
 *
 * Prefer /api/v1/chat/* when present; otherwise falls back to RagService.
 */
import {
  apiClient,
  ApiError,
  getApiErrorMessage,
  type ApiRequestOptions,
} from "./api";
import RagService, {
  type RagCitation,
  type RagQueryResponse,
} from "./rag";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ChatRole = "user" | "assistant" | "system";

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  created_at?: string;
  citations?: RagCitation[];
  sources?: RagCitation[];
  pending?: boolean;
  error?: string;
  latency_ms?: number;
  confidence?: number;
}

export interface ChatSession {
  id: string;
  title?: string;
  created_at?: string;
  updated_at?: string;
  document_ids?: string[];
  message_count?: number;
}

export interface ChatListResponse {
  items: ChatSession[];
  total?: number;
}

export type ChatRequestOptions = Pick<
  ApiRequestOptions,
  "signal" | "timeoutMs" | "noRetry" | "skipAuth" | "headers"
>;

export interface SendMessageOptions extends ChatRequestOptions {
  document_ids?: string[];
  top_k?: number;
  temperature?: number;
  system_prompt?: string;
}

export { getApiErrorMessage, ApiError };

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function uuid(prefix = "msg"): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeSession(raw: Record<string, unknown>): ChatSession {
  return {
    id: String(raw.id ?? raw.session_id ?? ""),
    title: raw.title != null ? String(raw.title) : undefined,
    created_at: raw.created_at != null ? String(raw.created_at) : undefined,
    updated_at: raw.updated_at != null ? String(raw.updated_at) : undefined,
    document_ids: Array.isArray(raw.document_ids)
      ? (raw.document_ids as string[]).map(String)
      : undefined,
    message_count:
      typeof raw.message_count === "number" ? raw.message_count : undefined,
  };
}

function normalizeMessage(raw: Record<string, unknown>): ChatMessage {
  const citations = Array.isArray(raw.citations)
    ? (raw.citations as RagCitation[])
    : Array.isArray(raw.sources)
      ? (raw.sources as RagCitation[])
      : undefined;
  return {
    id: String(raw.id ?? uuid()),
    role: String(raw.role ?? "assistant") as ChatRole,
    content: String(raw.content ?? raw.text ?? raw.answer ?? ""),
    created_at: raw.created_at != null ? String(raw.created_at) : undefined,
    citations,
    sources: citations,
    latency_ms:
      typeof raw.latency_ms === "number" ? raw.latency_ms : undefined,
    confidence:
      typeof raw.confidence === "number" ? raw.confidence : undefined,
    pending: raw.pending === true,
    error: raw.error != null ? String(raw.error) : undefined,
  };
}

function isMissingRoute(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 404 || err.status === 405 || err.status === 501)
  );
}

function assertContent(content: string): string {
  const text = String(content || "").trim();
  if (!text) {
    throw new ApiError("Message content is required.", { code: "validation" });
  }
  if (text.length > 16_000) {
    throw new ApiError("Message exceeds 16000 characters.", {
      code: "validation",
    });
  }
  return text;
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

const ChatService = {
  async listSessions(
    options?: ChatRequestOptions
  ): Promise<ChatListResponse> {
    try {
      const raw = await apiClient.get<unknown>(
        "/api/v1/chat/sessions",
        options
      );
      const obj =
        raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const list =
        (Array.isArray(obj.items) && obj.items) ||
        (Array.isArray(obj.sessions) && obj.sessions) ||
        (Array.isArray(raw) ? raw : []);
      const items = (list as Record<string, unknown>[]).map(normalizeSession);
      return {
        items,
        total: typeof obj.total === "number" ? obj.total : items.length,
      };
    } catch (err) {
      if (isMissingRoute(err)) return { items: [], total: 0 };
      throw err;
    }
  },

  async createSession(
    body?: { title?: string; document_ids?: string[] },
    options?: ChatRequestOptions
  ): Promise<ChatSession> {
    try {
      const raw = await apiClient.post<Record<string, unknown>>(
        "/api/v1/chat/sessions",
        body ?? {},
        options
      );
      return normalizeSession(raw);
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      return {
        id: uuid("sess"),
        title: body?.title ?? "Local chat",
        created_at: new Date().toISOString(),
        document_ids: body?.document_ids,
        message_count: 0,
      };
    }
  },

  async getSession(
    sessionId: string,
    options?: ChatRequestOptions
  ): Promise<ChatSession & { messages?: ChatMessage[] }> {
    const id = String(sessionId || "").trim();
    if (!id) throw new ApiError("Missing session id.", { code: "validation" });

    const raw = await apiClient.get<Record<string, unknown>>(
      `/api/v1/chat/sessions/${encodeURIComponent(id)}`,
      options
    );
    const session = normalizeSession(raw);
    const messages = Array.isArray(raw.messages)
      ? (raw.messages as Record<string, unknown>[]).map(normalizeMessage)
      : undefined;
    return { ...session, messages };
  },

  async updateSession(
    sessionId: string,
    body: { title?: string; document_ids?: string[] },
    options?: ChatRequestOptions
  ): Promise<ChatSession> {
    const id = String(sessionId || "").trim();
    if (!id) throw new ApiError("Missing session id.", { code: "validation" });

    try {
      const raw = await apiClient.patch<Record<string, unknown>>(
        `/api/v1/chat/sessions/${encodeURIComponent(id)}`,
        body,
        options
      );
      return normalizeSession(raw);
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      const raw = await apiClient.put<Record<string, unknown>>(
        `/api/v1/chat/sessions/${encodeURIComponent(id)}`,
        body,
        options
      );
      return normalizeSession(raw);
    }
  },

  async renameSession(
    sessionId: string,
    title: string,
    options?: ChatRequestOptions
  ): Promise<ChatSession> {
    return this.updateSession(sessionId, { title }, options);
  },

  async deleteSession(
    sessionId: string,
    options?: ChatRequestOptions
  ): Promise<{ ok: boolean }> {
    const id = String(sessionId || "").trim();
    if (!id) throw new ApiError("Missing session id.", { code: "validation" });

    try {
      await apiClient.delete(
        `/api/v1/chat/sessions/${encodeURIComponent(id)}`,
        options
      );
      return { ok: true };
    } catch (err) {
      if (isMissingRoute(err)) return { ok: true };
      throw err;
    }
  },

  async listMessages(
    sessionId: string,
    options?: ChatRequestOptions & { limit?: number; before?: string }
  ): Promise<{ items: ChatMessage[] }> {
    const id = String(sessionId || "").trim();
    if (!id) throw new ApiError("Missing session id.", { code: "validation" });

    try {
      const raw = await apiClient.get<unknown>(
        `/api/v1/chat/sessions/${encodeURIComponent(id)}/messages`,
        {
          ...options,
          params: {
            limit: options?.limit,
            before: options?.before,
          },
        }
      );
      const obj =
        raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const list =
        (Array.isArray(obj.items) && obj.items) ||
        (Array.isArray(obj.messages) && obj.messages) ||
        (Array.isArray(raw) ? raw : []);
      return {
        items: (list as Record<string, unknown>[]).map(normalizeMessage),
      };
    } catch (err) {
      if (isMissingRoute(err)) return { items: [] };
      throw err;
    }
  },

  async sendMessage(
    sessionId: string,
    content: string,
    options?: SendMessageOptions
  ): Promise<{
    user: ChatMessage;
    assistant: ChatMessage;
    raw?: RagQueryResponse;
  }> {
    const text = assertContent(content);
    const id = String(sessionId || "").trim() || uuid("sess");

    try {
      const res = await apiClient.post<Record<string, unknown>>(
        `/api/v1/chat/sessions/${encodeURIComponent(id)}/messages`,
        {
          content: text,
          document_ids: options?.document_ids,
          top_k: options?.top_k,
          temperature: options?.temperature,
          system_prompt: options?.system_prompt,
        },
        {
          signal: options?.signal,
          timeoutMs: options?.timeoutMs ?? 60_000,
          noRetry: options?.noRetry,
          skipAuth: options?.skipAuth,
          headers: options?.headers,
        }
      );

      if (res.user && res.assistant) {
        return {
          user: normalizeMessage(res.user as Record<string, unknown>),
          assistant: normalizeMessage(res.assistant as Record<string, unknown>),
        };
      }

      const assistant = normalizeMessage(
        (res.message as Record<string, unknown>) || res
      );
      const user: ChatMessage = {
        id: uuid("user"),
        role: "user",
        content: text,
        created_at: new Date().toISOString(),
      };
      return { user, assistant };
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
    }

    const rag = await RagService.query(
      {
        query: text,
        session_id: id,
        top_k: options?.top_k,
        temperature: options?.temperature,
        filters: options?.document_ids
          ? { document_ids: options.document_ids }
          : undefined,
        document_ids: options?.document_ids,
      },
      options
    );

    const user: ChatMessage = {
      id: uuid("user"),
      role: "user",
      content: text,
      created_at: new Date().toISOString(),
    };
    const assistant: ChatMessage = {
      id: uuid("asst"),
      role: "assistant",
      content: rag.answer,
      citations: rag.citations,
      sources: rag.citations,
      created_at: new Date().toISOString(),
      latency_ms: rag.latency_ms,
      confidence: rag.confidence,
    };
    return { user, assistant, raw: rag };
  },

  async sendMessageStream(
    sessionId: string,
    content: string,
    handlers: {
      onUserMessage?: (m: ChatMessage) => void;
      onToken?: (text: string) => void;
      onCitation?: (c: RagCitation) => void;
      onAssistantMessage?: (m: ChatMessage) => void;
      onError?: (err: Error) => void;
    },
    options?: SendMessageOptions
  ): Promise<ChatMessage> {
    const text = assertContent(content);
    const id = String(sessionId || "").trim() || uuid("sess");

    const user: ChatMessage = {
      id: uuid("user"),
      role: "user",
      content: text,
      created_at: new Date().toISOString(),
    };
    handlers.onUserMessage?.(user);

    let answer = "";
    const citations: RagCitation[] = [];

    try {
      const full = await RagService.queryStream(
        {
          query: text,
          session_id: id,
          top_k: options?.top_k,
          temperature: options?.temperature,
          stream: true,
          filters: options?.document_ids
            ? { document_ids: options.document_ids }
            : undefined,
          document_ids: options?.document_ids,
        },
        {
          onToken: (t) => {
            answer += t;
            handlers.onToken?.(t);
          },
          onCitation: (c) => {
            citations.push(c);
            handlers.onCitation?.(c);
          },
          onError: handlers.onError,
        },
        options
      );

      const assistant: ChatMessage = {
        id: uuid("asst"),
        role: "assistant",
        content: full.answer || answer,
        citations: full.citations?.length ? full.citations : citations,
        sources: full.citations?.length ? full.citations : citations,
        created_at: new Date().toISOString(),
        latency_ms: full.latency_ms,
        confidence: full.confidence,
      };
      handlers.onAssistantMessage?.(assistant);
      return assistant;
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      handlers.onError?.(e);
      throw e;
    }
  },

  async startChat(
    content: string,
    options?: SendMessageOptions & {
      title?: string;
      stream?: boolean;
      onToken?: (text: string) => void;
      onCitation?: (c: RagCitation) => void;
    }
  ): Promise<{
    session: ChatSession;
    user: ChatMessage;
    assistant: ChatMessage;
  }> {
    const session = await this.createSession(
      {
        title: options?.title,
        document_ids: options?.document_ids,
      },
      options
    );

    if (options?.stream) {
      let user!: ChatMessage;
      const assistant = await this.sendMessageStream(
        session.id,
        content,
        {
          onUserMessage: (m) => {
            user = m;
          },
          onToken: options.onToken,
          onCitation: options.onCitation,
        },
        options
      );
      return { session, user, assistant };
    }

    const { user, assistant } = await this.sendMessage(
      session.id,
      content,
      options
    );
    return { session, user, assistant };
  },

  createPendingAssistant(): ChatMessage {
    return {
      id: uuid("asst"),
      role: "assistant",
      content: "",
      pending: true,
      created_at: new Date().toISOString(),
    };
  },

  createUserMessage(content: string): ChatMessage {
    return {
      id: uuid("user"),
      role: "user",
      content: String(content ?? ""),
      created_at: new Date().toISOString(),
    };
  },
};

export default ChatService;