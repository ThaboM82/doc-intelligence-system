/**
 * ChatPanel — RAG chat with streaming + citations + downloads.
 * Path: frontend/src/components/Chat/ChatPanel.tsx
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  MessageSquare,
  Send,
  Plus,
  Loader2,
  Download,
  FileDown,
} from "lucide-react";
import ChatService, {
  type ChatMessage,
  type ChatSession,
  getApiErrorMessage,
} from "../services/chat";
import DocumentsService from "../services/documents";
import {
  normalizeCitations,
  type NormalizedCitation,
} from "../utils/citations";
import { describeConfidence, formatConfidence } from "../utils/confidence";
import { validateMessage } from "../utils/validation";
import { ErrorBanner } from "../Common/ErrorBanner";
import { EmptyState } from "../Common/EmptyState";
import {
  getLastChatSessionId,
  setLastChatSessionId,
  pushRecentQuery,
} from "../utils/storage";

/** Shared blue download button styles */
const BTN_BLUE =
  "inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-sky-500 disabled:opacity-50";
const BTN_BLUE_SM =
  "inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white shadow-sm hover:bg-sky-500 disabled:opacity-50";
const BTN_BLUE_LG =
  "inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white shadow hover:bg-sky-500 disabled:opacity-50";

export function ChatPanel() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [citations, setCitations] = useState<NormalizedCitation[]>([]);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await ChatService.listSessions();
        setSessions(res.items);
        const last = getLastChatSessionId();
        if (last && res.items.some((s) => s.id === last)) {
          setSessionId(last);
          const msgs = await ChatService.listMessages(last);
          setMessages(msgs.items);
        }
      } catch (err) {
        setError(getApiErrorMessage(err));
      }
    })();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  /** Latest completed assistant message (current answer) */
  const currentAnswer = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === "assistant" && m.content && !m.pending) {
        return { message: m, index: i };
      }
    }
    return null;
  }, [messages]);

  const ensureSession = async (): Promise<string> => {
    if (sessionId) return sessionId;
    const s = await ChatService.createSession({ title: "New chat" });
    setSessionId(s.id);
    setLastChatSessionId(s.id);
    setSessions((prev) => [s, ...prev]);
    return s.id;
  };

  const send = async () => {
    const v = validateMessage(input);
    if (!v.ok) {
      setError(v.message ?? "Invalid message");
      return;
    }
    const text = input.trim();
    setInput("");
    setError(null);
    setStreaming(true);
    pushRecentQuery(text);

    const pending = ChatService.createPendingAssistant();
    const userMsg = ChatService.createUserMessage(text);
    setMessages((prev) => [...prev, userMsg, pending]);

    try {
      const sid = await ensureSession();
      const assistant = await ChatService.sendMessageStream(
        sid,
        text,
        {
          onToken: (token) => {
            setMessages((prev) => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last?.role === "assistant") {
                copy[copy.length - 1] = {
                  ...last,
                  content: (last.content || "") + token,
                  pending: true,
                };
              }
              return copy;
            });
          },
        }
      );
      setMessages((prev) => {
        const copy = [...prev];
        copy[copy.length - 1] = { ...assistant, pending: false };
        return copy;
      });
      if (assistant.citations?.length) {
        setCitations(normalizeCitations(assistant.citations));
      } else if (assistant.sources?.length) {
        setCitations(normalizeCitations(assistant.sources as never));
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
      setMessages((prev) => prev.filter((m) => !m.pending));
    } finally {
      setStreaming(false);
    }
  };

  const newChat = async () => {
    setError(null);
    setCitations([]);
    setMessages([]);
    try {
      const s = await ChatService.createSession({ title: "New chat" });
      setSessionId(s.id);
      setLastChatSessionId(s.id);
      setSessions((prev) => [s, ...prev]);
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const downloadCitationFile = async (c: NormalizedCitation) => {
    if (!c.documentId) return;
    setDownloadingId(`file:${c.documentId}`);
    setError(null);
    try {
      await DocumentsService.download(c.documentId, {
        filename: c.filename || undefined,
      });
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const downloadCitationText = async (c: NormalizedCitation) => {
    if (!c.documentId) return;
    setDownloadingId(`text:${c.documentId}`);
    setError(null);
    try {
      const base = (c.filename || c.title || c.documentId).replace(
        /\.[^.]+$/,
        ""
      );
      await DocumentsService.downloadRawText(c.documentId, {
        filename: `${base || c.documentId}.txt`,
      });
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const downloadAnswer = (m: ChatMessage, index: number) => {
    const text = (m.content || "").trim();
    if (!text || typeof document === "undefined") return;
    setDownloadingId(`answer:${index}`);
    setError(null);
    try {
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `chat-answer-${index + 1}.txt`;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const downloadCurrentAnswer = () => {
    if (!currentAnswer) {
      setError("No completed answer to download yet.");
      return;
    }
    downloadAnswer(currentAnswer.message, currentAnswer.index);
  };

  const downloadMessageSources = async (m: ChatMessage, index: number) => {
    const raw = m.citations?.length ? m.citations : m.sources;
    const normalized = normalizeCitations(raw as never);
    const ids = [
      ...new Set(normalized.map((c) => c.documentId).filter(Boolean)),
    ];
    if (!ids.length) {
      setError("No source documents on this reply.");
      return;
    }
    setDownloadingId(`msg-sources:${index}`);
    setError(null);
    try {
      for (const id of ids) {
        const meta = normalized.find((c) => c.documentId === id);
        const base = (meta?.filename || id).replace(/\.[^.]+$/, "");
        await DocumentsService.downloadRawText(id, {
          filename: `${base || id}.txt`,
        });
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const downloadAllSourcesFiles = async () => {
    const ids = [
      ...new Set(citations.map((c) => c.documentId).filter(Boolean)),
    ];
    if (!ids.length) return;
    setDownloadingId("all-files");
    setError(null);
    try {
      for (const id of ids) {
        const meta = citations.find((c) => c.documentId === id);
        await DocumentsService.download(id, {
          filename: meta?.filename || undefined,
        });
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const downloadAllSourcesText = async () => {
    const ids = [
      ...new Set(citations.map((c) => c.documentId).filter(Boolean)),
    ];
    if (!ids.length) return;
    setDownloadingId("all-sources");
    setError(null);
    try {
      for (const id of ids) {
        await DocumentsService.downloadRawText(id, {
          filename: `${id}.txt`,
        });
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <section className="flex h-[min(720px,80vh)] flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
            <MessageSquare className="h-5 w-5 text-emerald-400" />
            RAG chat
          </h2>
          <p className="text-sm text-slate-400">
            Grounded answers with source citations
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {currentAnswer ? (
            <button
              type="button"
              title="Download the latest assistant answer"
              disabled={Boolean(downloadingId) || streaming}
              onClick={downloadCurrentAnswer}
              className={BTN_BLUE_LG}
            >
              {downloadingId === `answer:${currentAnswer.index}` ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Download current answer
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void newChat()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-700"
          >
            <Plus className="h-4 w-4" />
            New chat
          </button>
        </div>
      </header>

      {error ? (
        <ErrorBanner message={error} onDismiss={() => setError(null)} />
      ) : null}

      <div className="flex-1 space-y-3 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/40 p-3">
        {!messages.length ? (
          <EmptyState
            title="Start a conversation"
            description="Ask a question about your indexed documents."
          />
        ) : (
          messages.map((m, msgIndex) => (
            <div
              key={m.id || `${m.role}-${msgIndex}`}
              className={`flex ${
                m.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "bg-sky-600 text-white"
                    : "border border-slate-800 bg-slate-900 text-slate-100"
                }`}
              >
                <div className="whitespace-pre-wrap">
                  {m.content || (m.pending ? "…" : "")}
                </div>
                {m.role === "assistant" && m.confidence != null ? (
                  <div className="mt-1 text-[11px] text-slate-400">
                    {describeConfidence(m.confidence).label} (
                    {formatConfidence(m.confidence)})
                  </div>
                ) : null}
                {m.role === "assistant" && m.content && !m.pending ? (
                  <div className="mt-2 space-y-2 border-t border-slate-800/80 pt-2">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        title="Download this answer as a text file"
                        disabled={Boolean(downloadingId)}
                        onClick={() => downloadAnswer(m, msgIndex)}
                        className={BTN_BLUE_LG}
                      >
                        {downloadingId === `answer:${msgIndex}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        Download answer
                      </button>
                      {m.citations?.length || m.sources?.length ? (
                        <button
                          type="button"
                          title="Download all source documents as text"
                          disabled={Boolean(downloadingId)}
                          onClick={() =>
                            void downloadMessageSources(m, msgIndex)
                          }
                          className={BTN_BLUE_LG}
                        >
                          {downloadingId === `msg-sources:${msgIndex}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileDown className="h-3.5 w-3.5" />
                          )}
                          Download sources
                        </button>
                      ) : null}
                    </div>
                    {m.citations?.length || m.sources?.length ? (
                      <ul className="space-y-1.5">
                        {normalizeCitations(
                          (m.citations?.length
                            ? m.citations
                            : m.sources) as never
                        ).map((c) => {
                          const key =
                            c.documentId || c.chunkId || String(c.n);
                          const busyFile =
                            downloadingId === `file:${c.documentId}`;
                          const busyText =
                            downloadingId === `text:${c.documentId}`;
                          return (
                            <li
                              key={`msg-${msgIndex}-${c.n}-${key}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-950/50 px-2 py-1.5"
                            >
                              <span className="min-w-0 flex-1 truncate text-xs text-slate-400">
                                <span className="font-medium text-sky-300">
                                  [{c.n}]
                                </span>{" "}
                                {c.label}
                              </span>
                              {c.documentId ? (
                                <span className="flex shrink-0 gap-1">
                                  <button
                                    type="button"
                                    title={`Download file: ${c.filename || c.documentId}`}
                                    disabled={Boolean(downloadingId)}
                                    onClick={() =>
                                      void downloadCitationFile(c)
                                    }
                                    className={BTN_BLUE_SM}
                                  >
                                    {busyFile ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Download className="h-3 w-3" />
                                    )}
                                    File
                                  </button>
                                  <button
                                    type="button"
                                    title={`Download text: ${c.filename || c.documentId}`}
                                    disabled={Boolean(downloadingId)}
                                    onClick={() =>
                                      void downloadCitationText(c)
                                    }
                                    className={BTN_BLUE_SM}
                                  >
                                    {busyText ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <FileDown className="h-3 w-3" />
                                    )}
                                    Text
                                  </button>
                                </span>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {citations.length > 0 ? (
        <div className="rounded-xl border border-sky-500/25 bg-slate-900/60 p-3 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-sky-400/90">
              Sources · {citations.length}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(downloadingId)}
                onClick={() => void downloadAllSourcesFiles()}
                className={BTN_BLUE}
              >
                {downloadingId === "all-files" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Download all files
              </button>
              <button
                type="button"
                disabled={Boolean(downloadingId)}
                onClick={() => void downloadAllSourcesText()}
                className={BTN_BLUE}
              >
                {downloadingId === "all-sources" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileDown className="h-3.5 w-3.5" />
                )}
                Download all text
              </button>
            </div>
          </div>
          <ul className="space-y-2 text-sm text-slate-300">
            {citations.map((c) => {
              const busyFile = downloadingId === `file:${c.documentId}`;
              const busyText = downloadingId === `text:${c.documentId}`;
              const canDownload = Boolean(c.documentId);
              return (
                <li
                  key={`${c.n}-${c.documentId}-${c.chunkId ?? ""}`}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-sky-300">[{c.n}]</span>{" "}
                    <span className="font-medium text-slate-100">{c.label}</span>
                    {c.excerpt ? (
                      <span className="mt-0.5 block text-xs text-slate-500 line-clamp-2">
                        {c.excerpt}
                      </span>
                    ) : null}
                  </div>
                  {canDownload ? (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        title="Download original file"
                        disabled={Boolean(downloadingId)}
                        onClick={() => void downloadCitationFile(c)}
                        className={BTN_BLUE}
                      >
                        {busyFile ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        Download file
                      </button>
                      <button
                        type="button"
                        title="Download raw text"
                        disabled={Boolean(downloadingId)}
                        onClick={() => void downloadCitationText(c)}
                        className={BTN_BLUE}
                      >
                        {busyText ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FileDown className="h-3.5 w-3.5" />
                        )}
                        Download text
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!streaming) void send();
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about your documents…"
          disabled={streaming}
          className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
        >
          {streaming ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
          Send
        </button>
      </form>
    </section>
  );
}

export default ChatPanel;