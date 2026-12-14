/**
 * Chat / RAG conversation types — enterprise production-ready.
 * Path: frontend/src/components/types/chat.ts
 *
 * Aligns with frontend/src/components/services/chat.ts and rag.ts.
 */

import type {
  ApiRequestOptions,
  EntityId,
  ISODateTime,
  Paginated,
  PaginationParams,
  SortParams,
} from "./api";

// ---------------------------------------------------------------------------
// Roles & status
// ---------------------------------------------------------------------------

export type ChatRole = "user" | "assistant" | "system" | "tool";

export type ChatMessageStatus =
  | "pending"
  | "streaming"
  | "complete"
  | "error"
  | "cancelled"
  | "aborted";

export type ChatSessionStatus = "active" | "archived" | "deleted" | "locked";

export type ChatFeedbackRating = "up" | "down" | "neutral" | 1 | -1 | 0;

// ---------------------------------------------------------------------------
// Citations & grounding
// ---------------------------------------------------------------------------

/** Citation / source chunk returned with assistant answers. */
export interface ChatCitation {
  id?: string;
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
  snippet?: string;
  n?: number;
  url?: string;
  collection_id?: string;
  metadata?: Record<string, unknown>;
}

export interface ChatToolCall {
  id: string;
  name: string;
  arguments?: Record<string, unknown>;
  result?: unknown;
  status?: "pending" | "running" | "done" | "error";
  error?: string;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export interface ChatMessage {
  id: string;
  session_id?: string;
  conversation_id?: string;
  role: ChatRole;
  content: string;
  status?: ChatMessageStatus;
  created_at?: ISODateTime;
  updated_at?: ISODateTime;
  /** Preferred citation field. */
  citations?: ChatCitation[];
  /** Legacy alias for citations. */
  sources?: ChatCitation[];
  tool_calls?: ChatToolCall[];
  /** Optimistic UI: message not yet confirmed by server. */
  pending?: boolean;
  error?: string;
  latency_ms?: number;
  confidence?: number;
  token_count?: number;
  model?: string;
  /** Tool / function call metadata when role === "tool". */
  tool_name?: string;
  tool_call_id?: string;
  feedback?: ChatFeedbackRating | null;
  /** Client-only optimistic id before server ack. */
  client_id?: string;
  metadata?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Sessions / conversations
// ---------------------------------------------------------------------------

export interface ChatSession {
  id: string;
  title?: string;
  created_at?: ISODateTime;
  updated_at?: ISODateTime;
  /** Optional document scope for retrieval. */
  document_ids?: string[];
  collection_ids?: string[];
  message_count?: number;
  status?: ChatSessionStatus;
  user_id?: EntityId;
  last_message_preview?: string;
  last_message_at?: ISODateTime;
  model?: string;
  system_prompt?: string;
  pinned?: boolean;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

/** Alias used by some panels. */
export type Conversation = ChatSession;

export interface ChatSessionDetail extends ChatSession {
  messages: ChatMessage[];
}

export interface ChatListResponse extends Partial<Paginated<ChatSession>> {
  items: ChatSession[];
  total?: number;
  page?: number;
  page_size?: number;
  has_more?: boolean;
}

export interface ChatMessagesResponse extends Partial<Paginated<ChatMessage>> {
  items: ChatMessage[];
  total?: number;
  session_id?: string;
}

export interface ListSessionsQuery extends PaginationParams, SortParams {
  q?: string;
  status?: ChatSessionStatus;
  user_id?: EntityId;
  pinned?: boolean;
  from?: ISODateTime;
  to?: ISODateTime;
}

export interface CreateSessionRequest {
  title?: string;
  document_ids?: string[];
  collection_ids?: string[];
  system_prompt?: string;
  model?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export interface UpdateSessionRequest {
  title?: string;
  document_ids?: string[];
  collection_ids?: string[];
  status?: ChatSessionStatus;
  system_prompt?: string;
  model?: string;
  pinned?: boolean;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Send / stream
// ---------------------------------------------------------------------------

export type ChatRequestOptions = Pick<
  ApiRequestOptions,
  "signal" | "timeoutMs" | "noRetry" | "skipAuth" | "headers"
>;

export interface ChatRetrievalFilters {
  collection_ids?: string[];
  document_ids?: string[];
  tags?: string[];
  mime_types?: string[];
  date_from?: ISODateTime;
  date_to?: ISODateTime;
}

export interface SendMessageOptions extends ChatRequestOptions {
  document_ids?: string[];
  collection_ids?: string[];
  top_k?: number;
  temperature?: number;
  max_tokens?: number;
  system_prompt?: string;
  stream?: boolean;
  /** Model override when the backend supports multiple. */
  model?: string;
  filters?: ChatRetrievalFilters;
  metadata?: Record<string, unknown>;
}

export interface ChatSendRequest {
  session_id?: string;
  conversation_id?: string;
  message: string;
  model?: string;
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  top_k?: number;
  filters?: ChatRetrievalFilters;
  system_prompt?: string;
  document_ids?: string[];
  collection_ids?: string[];
  metadata?: Record<string, unknown>;
}

export interface SendMessageResult {
  user?: ChatMessage;
  assistant?: ChatMessage;
  session_id?: string;
  latency_ms?: number;
  citations?: ChatCitation[];
}

export interface ChatSendResponse {
  session_id?: string;
  conversation_id?: string;
  message: ChatMessage;
  citations?: ChatCitation[];
  latency_ms?: number;
}

// ---------------------------------------------------------------------------
// Streaming
// ---------------------------------------------------------------------------

export type ChatStreamEventType =
  | "token"
  | "message_start"
  | "message_end"
  | "citation"
  | "tool_call"
  | "status"
  | "error"
  | "done";

export interface ChatStreamEvent {
  type: ChatStreamEventType;
  /** Incremental text for type === "token". */
  text?: string;
  delta?: string;
  content?: string;
  message?: Partial<ChatMessage>;
  message_id?: string;
  citation?: ChatCitation;
  tool_call?: ChatToolCall;
  status?: ChatMessageStatus;
  error?: string;
  session_id?: string;
  conversation_id?: string;
  model?: string;
  finish_reason?: string;
}

export interface ChatStreamHandlers {
  onToken?: (text: string) => void;
  onEvent?: (event: ChatStreamEvent) => void;
  onCitation?: (citation: ChatCitation) => void;
  onToolCall?: (toolCall: ChatToolCall) => void;
  onError?: (message: string) => void;
  onDone?: (message?: ChatMessage) => void;
  onStatus?: (status: ChatMessageStatus) => void;
}

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

export interface ChatModelInfo {
  id: string;
  label?: string;
  provider?: string;
  context_window?: number;
  supports_streaming?: boolean;
  supports_tools?: boolean;
  default?: boolean;
  description?: string;
}

// ---------------------------------------------------------------------------
// Feedback / ratings
// ---------------------------------------------------------------------------

export interface ChatFeedback {
  message_id: string;
  session_id?: string;
  rating: ChatFeedbackRating;
  comment?: string;
  created_at?: ISODateTime;
}

export interface ChatFeedbackRequest {
  message_id: string;
  session_id?: string;
  rating: ChatFeedbackRating;
  comment?: string;
}

// ---------------------------------------------------------------------------
// UI state helpers
// ---------------------------------------------------------------------------

export interface ChatComposerState {
  text: string;
  sending: boolean;
  model?: string;
  stream: boolean;
  error?: string | null;
}

export interface ChatThreadState {
  sessionId: string | null;
  messages: ChatMessage[];
  loading: boolean;
  streaming: boolean;
  error?: string | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function isAssistantMessage(m: ChatMessage): boolean {
  return m.role === "assistant";
}

export function isUserMessage(m: ChatMessage): boolean {
  return m.role === "user";
}

export function isSystemMessage(m: ChatMessage): boolean {
  return m.role === "system";
}

export function resolveCitations(m: ChatMessage): ChatCitation[] {
  return m.citations?.length ? m.citations : m.sources ?? [];
}

export function sortMessagesByTime(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort((a, b) => {
    const ta = a.created_at ? Date.parse(a.created_at) : 0;
    const tb = b.created_at ? Date.parse(b.created_at) : 0;
    return ta - tb;
  });
}

export function sessionDisplayTitle(
  session: ChatSession | null | undefined
): string {
  if (!session) return "New chat";
  if (session.title?.trim()) return session.title.trim();
  if (session.last_message_preview?.trim()) {
    const p = session.last_message_preview.trim();
    return p.length > 48 ? `${p.slice(0, 48)}…` : p;
  }
  return "Untitled session";
}

export function normalizeChatMessage(
  raw: Partial<ChatMessage> & { id?: string; role?: ChatRole; content?: string }
): ChatMessage {
  return {
    id: raw.id || raw.client_id || `local-${Date.now()}`,
    session_id: raw.session_id,
    conversation_id: raw.conversation_id,
    role: raw.role || "assistant",
    content: raw.content ?? "",
    status: raw.status,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    citations: raw.citations ?? raw.sources,
    sources: raw.sources ?? raw.citations,
    tool_calls: raw.tool_calls,
    pending: raw.pending,
    error: raw.error,
    latency_ms: raw.latency_ms,
    confidence: raw.confidence,
    token_count: raw.token_count,
    model: raw.model,
    tool_name: raw.tool_name,
    tool_call_id: raw.tool_call_id,
    feedback: raw.feedback,
    client_id: raw.client_id,
    metadata: raw.metadata,
  };
}