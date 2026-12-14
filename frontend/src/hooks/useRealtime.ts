/**
 * useRealtime — React hook for dashboard event streaming.
 * Path: frontend/src/hooks/useRealtime.ts
 */
import { useEffect, useRef, useState, useCallback } from "react";
import {
  connectRealtime,
  type RealtimeEnvelope,
  type RealtimeOptions,
  type RealtimeErrorInfo,
  type StreamStatus,
  type StreamTransport,
  type RealtimeSubscription,
} from "../services/realtime";

export type UseRealtimeOptions = Omit<
  RealtimeOptions,
  "onEvent" | "onStatus" | "onOpen" | "onError"
> & {
  enabled?: boolean;
  onEvent?: (event: RealtimeEnvelope) => void;
  onError?: (err: RealtimeErrorInfo) => void;
};

export function useRealtime(options: UseRealtimeOptions = {}) {
  const { enabled = true, onEvent, onError, ...rest } = options;
  const [status, setStatus] = useState<StreamStatus>("idle");
  const [transport, setTransport] = useState<StreamTransport | null>(null);
  const [lastEventAt, setLastEventAt] = useState<number | null>(null);
  const [lastError, setLastError] = useState<RealtimeErrorInfo | null>(null);
  const subRef = useRef<RealtimeSubscription | null>(null);
  const onEventRef = useRef(onEvent);
  const onErrorRef = useRef(onError);
  onEventRef.current = onEvent;
  onErrorRef.current = onError;

  const reconnect = useCallback(() => {
    setLastError(null);
    subRef.current?.reconnect();
  }, []);

  useEffect(() => {
    if (!enabled) {
      subRef.current?.close();
      subRef.current = null;
      setStatus("closed");
      setTransport(null);
      return;
    }

    const sub = connectRealtime({
      ...rest,
      onEvent: (ev) => {
        setLastEventAt(Date.now());
        onEventRef.current?.(ev);
      },
      onStatus: (s, meta) => {
        setStatus(s);
        if (meta?.transport) setTransport(meta.transport);
      },
      onOpen: (t) => {
        setTransport(t);
        setStatus("open");
        setLastError(null);
      },
      onError: (err) => {
        setLastError(err);
        onErrorRef.current?.(err);
      },
    });
    subRef.current = sub;

    return () => {
      sub.close();
      subRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return {
    status,
    transport,
    lastEventAt,
    lastError,
    reconnect,
    isLive: status === "open",
  };
}

export default useRealtime;