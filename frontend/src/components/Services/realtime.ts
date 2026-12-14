/**
 * Realtime streaming client — WebSocket primary, SSE, poll fallback.
 * Path: frontend/src/services/realtime.ts
 *
 * Features:
 * - Transport preference: ws → sse → poll
 * - WS subscribe + heartbeat ping
 * - Structured error handling (close codes, parse errors, send failures)
 * - Exponential backoff reconnect with jitter
 * - Auth token query injection
 */
import { storageGet, STORAGE_KEYS } from "../components/utils/storage";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type StreamTransport = "sse" | "ws" | "poll";

export type StreamStatus =
  | "idle"
  | "connecting"
  | "open"
  | "reconnecting"
  | "closed"
  | "error";

export type RealtimeEventType =
  | "snapshot"
  | "health"
  | "document.created"
  | "document.updated"
  | "document.deleted"
  | "security.event"
  | "security.stats"
  | "metrics"
  | "ping"
  | "pong"
  | "error"
  | string;

export interface RealtimeEnvelope<T = unknown> {
  type: RealtimeEventType;
  ts?: string;
  data?: T;
  id?: string;
}

export interface RealtimeErrorInfo {
  message: string;
  transport?: StreamTransport;
  /** WebSocket close code when applicable */
  code?: number;
  /** WebSocket close reason */
  reason?: string;
  /** wasClean from CloseEvent */
  wasClean?: boolean;
  /** Recoverable → will reconnect */
  recoverable: boolean;
  at: number;
}

export type RealtimeHandlers = {
  onEvent?: (event: RealtimeEnvelope) => void;
  onStatus?: (
    status: StreamStatus,
    meta?: { transport?: StreamTransport; error?: string }
  ) => void;
  onOpen?: (transport: StreamTransport) => void;
  onError?: (err: RealtimeErrorInfo) => void;
};

export type RealtimeOptions = RealtimeHandlers & {
  ssePath?: string;
  wsPath?: string;
  prefer?: StreamTransport[];
  pollIntervalMs?: number;
  pollFn?: () => Promise<RealtimeEnvelope[] | RealtimeEnvelope | void>;
  maxRetries?: number;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  /** WS client ping interval (default 25000; 0 disables) */
  heartbeatMs?: number;
  baseUrl?: string;
};

export type RealtimeSubscription = {
  getStatus: () => StreamStatus;
  getTransport: () => StreamTransport | null;
  getLastError: () => RealtimeErrorInfo | null;
  reconnect: () => void;
  close: () => void;
};

// ---------------------------------------------------------------------------
// URL helpers
// ---------------------------------------------------------------------------

function resolveBaseUrl(override?: string): string {
  if (override) return override.replace(/\/$/, "");
  const stored = storageGet("doc_intel_api_base", "local");
  if (stored) return stored.replace(/\/$/, "");
  const env = (import.meta as { env?: { VITE_API_URL?: string } }).env
    ?.VITE_API_URL;
  if (env) return env.replace(/\/$/, "");
  return "http://localhost:8000";
}

function toWsUrl(httpBase: string, path: string): string {
  const u = new URL(path, httpBase.endsWith("/") ? httpBase : httpBase + "/");
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.toString();
}

function authQuery(): string {
  const token =
    storageGet(STORAGE_KEYS.ACCESS_TOKEN, "local") ||
    storageGet(STORAGE_KEYS.ACCESS_TOKEN, "session");
  if (!token) return "";
  return `access_token=${encodeURIComponent(token)}`;
}

function withAuth(url: string): string {
  const q = authQuery();
  if (!q) return url;
  return url.includes("?") ? `${url}&${q}` : `${url}?${q}`;
}

/** Map standard WS close codes to human-readable + recoverable */
export function describeWsClose(
  code: number,
  reason?: string
): { message: string; recoverable: boolean } {
  const map: Record<number, { message: string; recoverable: boolean }> = {
    1000: { message: "Normal closure", recoverable: false },
    1001: { message: "Endpoint going away", recoverable: true },
    1002: { message: "Protocol error", recoverable: true },
    1003: { message: "Unsupported data", recoverable: true },
    1005: { message: "No status received", recoverable: true },
    1006: { message: "Abnormal closure", recoverable: true },
    1007: { message: "Invalid frame payload", recoverable: true },
    1008: { message: "Policy violation", recoverable: false },
    1009: { message: "Message too big", recoverable: true },
    1010: { message: "Mandatory extension missing", recoverable: false },
    1011: { message: "Server error", recoverable: true },
    1012: { message: "Service restart", recoverable: true },
    1013: { message: "Try again later", recoverable: true },
    1014: { message: "Bad gateway", recoverable: true },
    1015: { message: "TLS handshake failed", recoverable: true },
    4000: { message: "Unauthorized", recoverable: false },
    4001: { message: "Forbidden", recoverable: false },
    4003: { message: "Invalid token", recoverable: false },
  };
  const known = map[code];
  if (known) {
    return {
      message: reason?.trim()
        ? `${known.message}: ${reason.trim()}`
        : known.message,
      recoverable: known.recoverable,
    };
  }
  return {
    message: reason?.trim() || `Connection closed (${code})`,
    recoverable: code >= 1001 && code !== 1008,
  };
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export function connectRealtime(
  options: RealtimeOptions = {}
): RealtimeSubscription {
  const {
    ssePath = "/api/v1/events/stream",
    wsPath = "/api/v1/events/ws",
    prefer = ["ws", "sse", "poll"],
    pollIntervalMs = 15_000,
    pollFn,
    maxRetries = Infinity,
    reconnectBaseMs = 1_000,
    reconnectMaxMs = 30_000,
    heartbeatMs = 25_000,
    baseUrl: baseOverride,
    onEvent,
    onStatus,
    onOpen,
    onError,
  } = options;

  let status: StreamStatus = "idle";
  let transport: StreamTransport | null = null;
  let lastError: RealtimeErrorInfo | null = null;
  let closed = false;
  let retries = 0;
  let es: EventSource | null = null;
  let ws: WebSocket | null = null;
  let pollTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let heartbeatTimer: number | null = null;
  let preferIdx = 0;

  const setStatus = (
    s: StreamStatus,
    meta?: { transport?: StreamTransport; error?: string }
  ) => {
    status = s;
    onStatus?.(s, meta);
  };

  const reportError = (info: RealtimeErrorInfo) => {
    lastError = info;
    onError?.(info);
    setStatus(info.recoverable ? "reconnecting" : "error", {
      transport: info.transport,
      error: info.message,
    });
  };

  const clearHeartbeat = () => {
    if (heartbeatTimer != null) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const cleanup = () => {
    clearHeartbeat();
    if (es) {
      try {
        es.close();
      } catch {
        /* ignore */
      }
      es = null;
    }
    if (ws) {
      try {
        ws.onclose = null;
        ws.onerror = null;
        ws.onmessage = null;
        if (
          ws.readyState === WebSocket.OPEN ||
          ws.readyState === WebSocket.CONNECTING
        ) {
          ws.close(1000, "client_close");
        }
      } catch {
        /* ignore */
      }
      ws = null;
    }
    if (pollTimer != null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (reconnectTimer != null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const emitData = (raw: unknown) => {
    if (raw == null) return;
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (!trimmed) return;
      try {
        raw = JSON.parse(trimmed);
      } catch {
        onEvent?.({ type: "ping", data: trimmed });
        return;
      }
    }
    if (Array.isArray(raw)) {
      for (const item of raw) emitData(item);
      return;
    }
    if (typeof raw === "object") {
      const obj = raw as Record<string, unknown>;
      const type = String(obj.type ?? obj.event ?? "snapshot");
      if (type === "pong" || type === "ping") {
        onEvent?.({ type, ts: new Date().toISOString(), data: obj });
        return;
      }
      if (type === "error") {
        reportError({
          message: String(
            (obj.message as string) ||
              (obj.data as { message?: string } | undefined)?.message ||
              "Server stream error"
          ),
          transport: transport ?? undefined,
          recoverable: true,
          at: Date.now(),
        });
        return;
      }
      onEvent?.({
        type,
        ts: obj.ts != null ? String(obj.ts) : undefined,
        id: obj.id != null ? String(obj.id) : undefined,
        data: (obj.data ?? obj.payload ?? obj) as unknown,
      });
    }
  };

  const scheduleReconnect = (forceTransportAdvance = false) => {
    if (closed) return;
    if (forceTransportAdvance || retries >= maxRetries) {
      preferIdx += 1;
      retries = 0;
      if (preferIdx >= prefer.length) {
        reportError({
          message: "All realtime transports failed",
          transport: transport ?? undefined,
          recoverable: false,
          at: Date.now(),
        });
        setStatus("error", {
          transport: transport ?? undefined,
          error: "All transports failed",
        });
        return;
      }
      connect();
      return;
    }
    const delay = Math.min(
      reconnectMaxMs,
      reconnectBaseMs * 2 ** retries + Math.random() * 250
    );
    retries += 1;
    setStatus("reconnecting", { transport: transport ?? undefined });
    reconnectTimer = window.setTimeout(() => connect(), delay);
  };

  // ---- WebSocket ----------------------------------------------------------

  const connectWs = () => {
    const base = resolveBaseUrl(baseOverride);
    let url: string;
    try {
      url = withAuth(toWsUrl(base, wsPath));
    } catch (err) {
      reportError({
        message: `Invalid WebSocket URL: ${
          err instanceof Error ? err.message : String(err)
        }`,
        transport: "ws",
        recoverable: true,
        at: Date.now(),
      });
      scheduleReconnect(true);
      return;
    }

    transport = "ws";
    setStatus("connecting", { transport: "ws" });

    try {
      ws = new WebSocket(url);
    } catch (err) {
      reportError({
        message: `WebSocket construct failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
        transport: "ws",
        recoverable: true,
        at: Date.now(),
      });
      scheduleReconnect(true);
      return;
    }

    ws.onopen = () => {
      retries = 0;
      lastError = null;
      setStatus("open", { transport: "ws" });
      onOpen?.("ws");

      try {
        ws?.send(
          JSON.stringify({
            type: "subscribe",
            channels: ["health", "metrics", "documents", "security"],
          })
        );
      } catch (err) {
        reportError({
          message: `Subscribe send failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
          transport: "ws",
          recoverable: true,
          at: Date.now(),
        });
      }

      clearHeartbeat();
      if (heartbeatMs > 0) {
        heartbeatTimer = window.setInterval(() => {
          if (!ws || ws.readyState !== WebSocket.OPEN) return;
          try {
            ws.send(JSON.stringify({ type: "ping", ts: Date.now() }));
          } catch (err) {
            reportError({
              message: `Heartbeat failed: ${
                err instanceof Error ? err.message : String(err)
              }`,
              transport: "ws",
              recoverable: true,
              at: Date.now(),
            });
          }
        }, heartbeatMs);
      }
    };

    ws.onmessage = (ev) => {
      try {
        emitData(ev.data);
      } catch (err) {
        reportError({
          message: `Message handler error: ${
            err instanceof Error ? err.message : String(err)
          }`,
          transport: "ws",
          recoverable: true,
          at: Date.now(),
        });
      }
    };

    ws.onerror = () => {
      reportError({
        message: "WebSocket error event",
        transport: "ws",
        recoverable: true,
        at: Date.now(),
      });
    };

    ws.onclose = (ev: CloseEvent) => {
      clearHeartbeat();
      const desc = describeWsClose(ev.code, ev.reason);
      reportError({
        message: desc.message,
        transport: "ws",
        code: ev.code,
        reason: ev.reason,
        wasClean: ev.wasClean,
        recoverable: desc.recoverable && !closed,
        at: Date.now(),
      });
      const sock = ws;
      ws = null;
      if (sock) {
        sock.onclose = null;
        sock.onerror = null;
        sock.onmessage = null;
      }
      if (!closed && desc.recoverable) {
        if (ev.code === 4000 || ev.code === 4001 || ev.code === 4003) {
          scheduleReconnect(true);
        } else {
          scheduleReconnect(false);
        }
      } else if (!closed && !desc.recoverable) {
        scheduleReconnect(true);
      }
    };
  };

  // ---- SSE ----------------------------------------------------------------

  const connectSse = () => {
    const base = resolveBaseUrl(baseOverride);
    let url: string;
    try {
      url = withAuth(new URL(ssePath, base + "/").toString());
    } catch (err) {
      reportError({
        message: `Invalid SSE URL: ${
          err instanceof Error ? err.message : String(err)
        }`,
        transport: "sse",
        recoverable: true,
        at: Date.now(),
      });
      scheduleReconnect(true);
      return;
    }

    transport = "sse";
    setStatus("connecting", { transport: "sse" });

    try {
      es = new EventSource(url, { withCredentials: true });
    } catch (err) {
      reportError({
        message: `EventSource construct failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
        transport: "sse",
        recoverable: true,
        at: Date.now(),
      });
      scheduleReconnect(true);
      return;
    }

    es.onopen = () => {
      retries = 0;
      lastError = null;
      setStatus("open", { transport: "sse" });
      onOpen?.("sse");
    };

    es.onmessage = (ev) => {
      try {
        emitData(ev.data);
      } catch (err) {
        reportError({
          message: `SSE message error: ${
            err instanceof Error ? err.message : String(err)
          }`,
          transport: "sse",
          recoverable: true,
          at: Date.now(),
        });
      }
    };

    for (const name of [
      "snapshot",
      "health",
      "document.created",
      "document.updated",
      "document.deleted",
      "security.event",
      "security.stats",
      "metrics",
      "ping",
      "error",
    ]) {
      es.addEventListener(name, (ev) => {
        const e = ev as MessageEvent;
        try {
          if (name === "error") {
            const data = e.data ? JSON.parse(e.data) : {};
            reportError({
              message: String(
                (data as { message?: string }).message || "SSE server error"
              ),
              transport: "sse",
              recoverable: true,
              at: Date.now(),
            });
            return;
          }
          const data = e.data ? JSON.parse(e.data) : undefined;
          onEvent?.({ type: name, data, ts: new Date().toISOString() });
        } catch {
          onEvent?.({ type: name, data: e.data });
        }
      });
    }

    es.onerror = () => {
      reportError({
        message: "SSE connection error",
        transport: "sse",
        recoverable: true,
        at: Date.now(),
      });
      try {
        es?.close();
      } catch {
        /* ignore */
      }
      es = null;
      if (!closed) scheduleReconnect(false);
    };
  };

  // ---- Poll ---------------------------------------------------------------

  const connectPoll = () => {
    if (!pollFn) {
      reportError({
        message: "No pollFn configured for poll transport",
        transport: "poll",
        recoverable: false,
        at: Date.now(),
      });
      return;
    }
    transport = "poll";
    setStatus("open", { transport: "poll" });
    onOpen?.("poll");

    const tick = async () => {
      if (closed) return;
      try {
        const result = await pollFn();
        if (result) emitData(result);
        retries = 0;
        lastError = null;
      } catch (err) {
        reportError({
          message: `Poll failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
          transport: "poll",
          recoverable: true,
          at: Date.now(),
        });
      }
    };

    void tick();
    pollTimer = window.setInterval(() => void tick(), pollIntervalMs);
  };

  const connect = () => {
    if (closed) return;
    cleanup();
    const mode = prefer[Math.min(preferIdx, prefer.length - 1)];
    if (mode === "ws" && typeof WebSocket !== "undefined") connectWs();
    else if (mode === "sse" && typeof EventSource !== "undefined") connectSse();
    else connectPoll();
  };

  connect();

  return {
    getStatus: () => status,
    getTransport: () => transport,
    getLastError: () => lastError,
    reconnect: () => {
      closed = false;
      retries = 0;
      preferIdx = 0;
      lastError = null;
      connect();
    },
    close: () => {
      closed = true;
      cleanup();
      setStatus("closed", { transport: transport ?? undefined });
    },
  };
}

export default connectRealtime;