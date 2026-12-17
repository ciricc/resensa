import { useCallback, useEffect, useRef, useState } from "react";
import { api, streamCreateConversation, streamPostMessage } from "@shared/api/client";
import type { ChatMessage } from "@shared/api/types";
import { localizeError, t } from "@shared/i18n";
import type { SSEHandlers, StreamHandle } from "@shared/api/sse";
import { fetchTranscript } from "../transcript";

export function useChat(videoId: string | null, onConversationChanged?: () => void) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streamingTokens, setStreamingTokens] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [title, setTitle] = useState("");

  const streamRef = useRef<StreamHandle | null>(null);
  const runIdRef = useRef(0);
  const streamingTokensRef = useRef("");
  const conversationIdRef = useRef<string | null>(null);
  const onChangedRef = useRef(onConversationChanged);
  onChangedRef.current = onConversationChanged;

  const stopActive = useCallback(() => {
    runIdRef.current += 1;
    streamRef.current?.abort();
    streamRef.current = null;
  }, []);

  const clearRunState = useCallback(() => {
    streamingTokensRef.current = "";
    setStreamingTokens("");
    setIsStreaming(false);
    setError(null);
  }, []);

  const finishRun = useCallback(() => {
    const text = streamingTokensRef.current;
    if (text) {
      setMessages((prev) => [...prev, { role: "assistant", content: text }]);
    }
    streamingTokensRef.current = "";
    setStreamingTokens("");
    setIsStreaming(false);
    streamRef.current = null;
    onChangedRef.current?.();
  }, []);

  const startRun = useCallback(
    (runId: number, start: (handlers: SSEHandlers) => Promise<StreamHandle>) => {
      start({
        onEvent: (type, data) => {
          if (runIdRef.current !== runId) return;
          if (type === "conversation") {
            const id = (data as { id?: string })?.id;
            if (typeof id === "string" && id) {
              conversationIdRef.current = id;
              setConversationId(id);
            }
          } else if (type === "token") {
            const chunk = (data as { text?: string })?.text;
            if (typeof chunk === "string" && chunk) {
              streamingTokensRef.current += chunk;
              setStreamingTokens(streamingTokensRef.current);
            }
          } else if (type === "error") {
            const raw = (data as { message?: string })?.message;
            setError(raw ? localizeError(raw) : t("errors.requestFailed"));
          }
        },
        onError: (message) => {
          if (runIdRef.current !== runId) return;
          setError(message || t("errors.requestFailed"));
        },
        onDone: () => {
          if (runIdRef.current !== runId) return;
          finishRun();
        },
      })
        .then((handle) => {
          if (runIdRef.current !== runId) {
            handle.abort();
            return;
          }
          streamRef.current = handle;
        })
        .catch((err) => {
          if (runIdRef.current !== runId) return;
          setError(err instanceof Error ? err.message : t("errors.requestFailed"));
          finishRun();
        });
    },
    [finishRun]
  );

  const reset = useCallback(() => {
    stopActive();
    clearRunState();
    conversationIdRef.current = null;
    setConversationId(null);
    setMessages([]);
    setTitle("");
  }, [stopActive, clearRunState]);

  // Reset when navigating to another video.
  const prevVideoRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevVideoRef.current === videoId) return;
    prevVideoRef.current = videoId;
    reset();
  }, [videoId, reset]);

  useEffect(() => () => stopActive(), [stopActive]);

  const cancel = useCallback(() => {
    stopActive();
    const partial = streamingTokensRef.current;
    if (partial) {
      setMessages((prev) => [...prev, { role: "assistant", content: partial }]);
    }
    streamingTokensRef.current = "";
    setStreamingTokens("");
    setIsStreaming(false);
  }, [stopActive]);

  const loadConversation = useCallback(
    async (id: string) => {
      if (!videoId) return;
      stopActive();
      clearRunState();
      try {
        const conv = await api.getConversation(videoId, id);
        conversationIdRef.current = conv.id;
        setConversationId(conv.id);
        setTitle(conv.title);
        setMessages(conv.messages.map((m) => ({ role: m.role, content: m.content })));
      } catch (err) {
        setError(err instanceof Error ? err.message : t("errors.loadConversation"));
      }
    },
    [videoId, stopActive, clearRunState]
  );

  const summarize = useCallback(
    async (presetId?: string) => {
      if (!videoId || isStreaming) return;
      stopActive();
      const runId = runIdRef.current;
      clearRunState();
      setMessages([]);
      conversationIdRef.current = null;
      setConversationId(null);
      setTitle("");
      setIsStreaming(true);

      try {
        const transcript = await fetchTranscript(videoId);
        if (runIdRef.current !== runId) return;
        setTitle(transcript.title);
        startRun(runId, (handlers) =>
          streamCreateConversation(
            videoId,
            {
              title: transcript.title,
              presetId: presetId || undefined,
              transcript: transcript.segments,
            },
            handlers
          )
        );
      } catch (err) {
        if (runIdRef.current !== runId) return;
        setError(err instanceof Error ? err.message : t("errors.loadTranscript"));
        setIsStreaming(false);
      }
    },
    [videoId, isStreaming, stopActive, clearRunState, startRun]
  );

  const ask = useCallback(
    async (question: string) => {
      const text = question.trim();
      if (!videoId || !text || isStreaming) return;

      const activeId = conversationIdRef.current;
      stopActive();
      const runId = runIdRef.current;
      clearRunState();
      setIsStreaming(true);

      if (activeId) {
        setMessages((prev) => [...prev, { role: "user", content: text }]);
        startRun(runId, (handlers) => streamPostMessage(videoId, activeId, text, handlers));
        return;
      }

      // First message of a new conversation: transcript + question.
      setMessages([{ role: "user", content: text }]);
      try {
        const transcript = await fetchTranscript(videoId);
        if (runIdRef.current !== runId) return;
        setTitle(transcript.title);
        startRun(runId, (handlers) =>
          streamCreateConversation(
            videoId,
            {
              title: transcript.title,
              question: text,
              transcript: transcript.segments,
            },
            handlers
          )
        );
      } catch (err) {
        if (runIdRef.current !== runId) return;
        setError(err instanceof Error ? err.message : t("errors.loadTranscript"));
        setIsStreaming(false);
      }
    },
    [videoId, isStreaming, stopActive, clearRunState, startRun]
  );

  return {
    messages,
    streamingTokens,
    isStreaming,
    error,
    conversationId,
    title,
    summarize,
    ask,
    cancel,
    reset,
    loadConversation,
  };
}
