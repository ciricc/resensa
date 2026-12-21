import { useEffect, useSyncExternalStore } from "react";
import { api, streamCreateConversation, streamPostMessage } from "@shared/api/client";
import type { ChatMessage, ToolCallInfo } from "@shared/api/types";
import { localizeError, t } from "@shared/i18n";
import type { SSEHandlers, StreamHandle } from "@shared/api/sse";
import { fetchTranscript } from "../transcript";
import { emitConversationsChanged } from "./useConversations";
import { resetScrollAnchor } from "../chatScroll";

export interface ChatState {
  videoId: string | null;
  messages: ChatMessage[];
  streamingTokens: string;
  streamingTools: ToolCallInfo[];
  isStreaming: boolean;
  error: string | null;
  conversationId: string | null;
  title: string;
}

const EMPTY_STATE: ChatState = {
  videoId: null,
  messages: [],
  streamingTokens: "",
  streamingTools: [],
  isStreaming: false,
  error: null,
  conversationId: null,
  title: "",
};

// Single shared chat store: the widget and focus mode render the same state,
// so new chats, streaming tokens and tool calls are visible in both views.
let state: ChatState = EMPTY_STATE;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function setState(patch: Partial<ChatState>) {
  state = { ...state, ...patch };
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let streamRef: StreamHandle | null = null;
let runId = 0;
let streamingTokensRef = "";
let streamingToolsRef: ToolCallInfo[] = [];
let conversationIdRef: string | null = null;

function stopActive() {
  runId += 1;
  streamRef?.abort();
  streamRef = null;
}

function clearRunState() {
  streamingTokensRef = "";
  streamingToolsRef = [];
  setState({ streamingTokens: "", streamingTools: [], isStreaming: false, error: null });
}

function appendAssistantMessage(content: string, tools: ToolCallInfo[]): ChatMessage[] {
  if (!content && tools.length === 0) return state.messages;
  const message: ChatMessage =
    tools.length > 0
      ? { role: "assistant", content, tools: [...tools] }
      : { role: "assistant", content };
  return [...state.messages, message];
}

function finishRun() {
  const text = streamingTokensRef;
  const tools = streamingToolsRef;
  streamingTokensRef = "";
  streamingToolsRef = [];
  streamRef = null;
  state = {
    ...state,
    messages: appendAssistantMessage(text, tools),
    streamingTokens: "",
    streamingTools: [],
    isStreaming: false,
  };
  emit();
  if (state.videoId) emitConversationsChanged(state.videoId);
}

function startRun(currentRunId: number, start: (handlers: SSEHandlers) => Promise<StreamHandle>) {
  start({
    onEvent: (type, data) => {
      if (runId !== currentRunId) return;
      if (type === "conversation") {
        const id = (data as { id?: string })?.id;
        if (typeof id === "string" && id) {
          conversationIdRef = id;
          setState({ conversationId: id });
        }
      } else if (type === "token") {
        const chunk = (data as { text?: string })?.text;
        if (typeof chunk === "string" && chunk) {
          streamingTokensRef += chunk;
          setState({ streamingTokens: streamingTokensRef });
        }
      } else if (type === "tool") {
        const ev = data as {
          id?: string;
          name?: string;
          phase?: string;
          args?: string;
          isError?: boolean;
          durationMs?: number;
          result?: string;
        };
        if (!ev?.id || !ev?.name) return;
        const prev = streamingToolsRef;
        const idx = prev.findIndex((tool) => tool.id === ev.id);
        let next: ToolCallInfo;
        if (ev.phase === "start") {
          next = {
            id: ev.id,
            name: ev.name,
            args: ev.args,
          };
        } else {
          next = {
            ...(idx >= 0 ? prev[idx] : { id: ev.id, name: ev.name }),
            name: ev.name,
            isError: ev.isError ?? false,
            durationMs: ev.durationMs,
            result: ev.result,
          };
        }
        const updated = idx >= 0 ? prev.map((tool, i) => (i === idx ? next : tool)) : [...prev, next];
        streamingToolsRef = updated;
        setState({ streamingTools: updated });
      } else if (type === "error") {
        const raw = (data as { message?: string })?.message;
        setState({ error: raw ? localizeError(raw) : t("errors.requestFailed") });
      }
    },
    onError: (message) => {
      if (runId !== currentRunId) return;
      setState({ error: message || t("errors.requestFailed") });
    },
    onDone: () => {
      if (runId !== currentRunId) return;
      finishRun();
    },
  })
    .then((handle) => {
      if (runId !== currentRunId) {
        handle.abort();
        return;
      }
      streamRef = handle;
    })
    .catch((err) => {
      if (runId !== currentRunId) return;
      setState({ error: err instanceof Error ? err.message : t("errors.requestFailed") });
      finishRun();
    });
}

function resetChat() {
  stopActive();
  resetScrollAnchor();
  streamingTokensRef = "";
  streamingToolsRef = [];
  conversationIdRef = null;
  state = {
    ...state,
    messages: [],
    streamingTokens: "",
    streamingTools: [],
    isStreaming: false,
    error: null,
    conversationId: null,
    title: "",
  };
  emit();
}

function ensureVideo(videoId: string | null) {
  if (state.videoId === videoId) return;
  stopActive();
  resetScrollAnchor();
  streamingTokensRef = "";
  streamingToolsRef = [];
  conversationIdRef = null;
  state = { ...EMPTY_STATE, videoId };
  emit();
}

function cancel() {
  stopActive();
  const partial = streamingTokensRef;
  const tools = streamingToolsRef;
  streamingTokensRef = "";
  streamingToolsRef = [];
  state = {
    ...state,
    messages: appendAssistantMessage(partial, tools),
    streamingTokens: "",
    streamingTools: [],
    isStreaming: false,
  };
  emit();
}

async function loadConversation(id: string) {
  const videoId = state.videoId;
  if (!videoId) return;
  stopActive();
  const currentRunId = runId;
  clearRunState();
  resetScrollAnchor();
  try {
    const conv = await api.getConversation(videoId, id);
    if (runId !== currentRunId || state.videoId !== videoId) return;
    conversationIdRef = conv.id;
    state = {
      ...state,
      conversationId: conv.id,
      title: conv.title,
      messages: conv.messages.map((m) => ({
        role: m.role,
        content: m.content,
        ...(m.tools && m.tools.length > 0 ? { tools: m.tools } : {}),
      })),
    };
    emit();
  } catch (err) {
    if (runId !== currentRunId || state.videoId !== videoId) return;
    setState({ error: err instanceof Error ? err.message : t("errors.loadConversation") });
  }
}

async function summarize(presetId?: string) {
  const videoId = state.videoId;
  if (!videoId || state.isStreaming) return;
  stopActive();
  const currentRunId = runId;
  clearRunState();
  resetScrollAnchor();
  conversationIdRef = null;
  state = {
    ...state,
    messages: [],
    conversationId: null,
    title: "",
    isStreaming: true,
  };
  emit();

  try {
    const transcript = await fetchTranscript(videoId);
    if (runId !== currentRunId || state.videoId !== videoId) return;
    setState({ title: transcript.title });
    startRun(currentRunId, (handlers) =>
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
    if (runId !== currentRunId || state.videoId !== videoId) return;
    setState({
      error: err instanceof Error ? err.message : t("errors.loadTranscript"),
      isStreaming: false,
    });
  }
}

async function ask(question: string) {
  const videoId = state.videoId;
  const text = question.trim();
  if (!videoId || !text || state.isStreaming) return;

  const activeId = conversationIdRef;
  stopActive();
  const currentRunId = runId;
  clearRunState();
  setState({ isStreaming: true });

  if (activeId) {
    setState({ messages: [...state.messages, { role: "user", content: text }] });
    startRun(currentRunId, (handlers) => streamPostMessage(videoId, activeId, text, handlers));
    return;
  }

  // First message of a new conversation: transcript + question.
  resetScrollAnchor();
  setState({ messages: [{ role: "user", content: text }] });
  try {
    const transcript = await fetchTranscript(videoId);
    if (runId !== currentRunId || state.videoId !== videoId) return;
    setState({ title: transcript.title });
    startRun(currentRunId, (handlers) =>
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
    if (runId !== currentRunId || state.videoId !== videoId) return;
    setState({
      error: err instanceof Error ? err.message : t("errors.loadTranscript"),
      isStreaming: false,
    });
  }
}

export function useChat(videoId: string | null) {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => (state.videoId === videoId ? state : EMPTY_STATE),
    () => EMPTY_STATE
  );

  useEffect(() => {
    ensureVideo(videoId);
  }, [videoId]);

  return {
    ...snapshot,
    summarize,
    ask,
    cancel,
    reset: resetChat,
    loadConversation,
  };
}
