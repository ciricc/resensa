import { useState, useRef, useEffect, useCallback } from "react";
import { ChatView } from "./ChatView";
import { ChatInput, type ChatInputHandle } from "./ChatInput";
import { ChatHeader } from "./ChatHeader";
import { useYouTubeNavigation } from "../hooks/useYouTubeNavigation";
import { useYouTubePlayer } from "../hooks/useYouTubePlayer";
import { useChat } from "../hooks/useChat";
import { useConversations } from "../hooks/useConversations";
import { api } from "@shared/api/client";
import type { Preset } from "@shared/api/types";
import { t, useI18n } from "@shared/i18n";

const css = `
.resensa-panel {
  width: 100%;
  background: transparent;
  padding: 0;
  font-family: "Roboto", "Arial", sans-serif;
  color: light-dark(#0f0f0f, #f1f1f1);
  font-size: 14px;
  margin-bottom: 24px;
  box-sizing: border-box;
}
.resensa-chat-card {
  background: light-dark(#f8f8f8, #121212);
  border: 1px solid light-dark(#d4d4d4, #303030);
  border-radius: 8px;
  overflow: hidden;
}
.resensa-chat-area {
  overflow: hidden;
  max-height: 0;
  transition: max-height 0.35s ease;
}
.resensa-chat-area.open {
  max-height: 700px;
}
.resensa-chat-card .resensa-input-box {
  border: none;
  border-radius: 0;
  transition: none;
}
.resensa-chat-card .resensa-input-box:focus-within {
  border: none;
}
.resensa-chat-card .resensa-input-attached .resensa-input-box,
.resensa-chat-card .resensa-input-attached .resensa-input-box:focus-within {
  border-top: 1px solid light-dark(#d4d4d4, #303030);
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
`;

function injectPanelStyles() {
  const existing = document.getElementById("resensa-panel-styles");
  if (existing) {
    existing.textContent = css;
    return;
  }
  const el = document.createElement("style");
  el.id = "resensa-panel-styles";
  el.textContent = css;
  document.head.appendChild(el);
}

function buildMermaidPrompt(topics: string[]): string {
  if (topics.length === 0) return "";
  const quoted = topics.map((topic) => `"${topic}"`).join(", ");
  return topics.length === 1
    ? t("mermaid.explainOne", { topics: quoted })
    : t("mermaid.explainMany", { topics: quoted });
}

export function ExtensionPanel() {
  useI18n();
  injectPanelStyles();

  const videoId = useYouTubeNavigation();
  const { seekTo } = useYouTubePlayer();
  const convs = useConversations(videoId);

  const [presets, setPresets] = useState<Preset[]>([]);
  const [defaultPresetId, setDefaultPresetId] = useState<string>("");
  const [input, setInput] = useState("");
  const chatInputRef = useRef<ChatInputHandle>(null);

  const chat = useChat(videoId, convs.refetch);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | undefined;
    let inFlight = false;

    const load = () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      api
        .getPresets()
        .then((res) => {
          if (cancelled) return;
          setPresets(res.presets ?? []);
          setDefaultPresetId(res.defaultPresetId ?? "");
        })
        .catch(() => {
          if (cancelled) return;
          // Program may not be running yet: keep the last known presets and retry.
          retryTimer = window.setTimeout(load, 2500);
        })
        .finally(() => {
          inFlight = false;
        });
    };

    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(retryTimer);
      load();
    };

    load();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [videoId]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "i") {
        e.preventDefault();
        chatInputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  const handleSubmit = useCallback(() => {
    const text = input.trim();
    if (!text || chat.isStreaming) return;
    setInput("");
    chat.ask(text);
  }, [input, chat]);

  const handleSummary = useCallback(
    (presetId?: string) => {
      if (chat.isStreaming) return;
      chat.summarize(presetId ?? (defaultPresetId || undefined));
    },
    [chat, defaultPresetId]
  );

  const handleNewChat = useCallback(() => {
    chat.reset();
    setInput("");
  }, [chat]);

  const handleSelectConversation = useCallback(
    (id: string) => {
      chat.loadConversation(id);
    },
    [chat]
  );

  const handleDeleteConversation = useCallback(
    (id: string) => {
      convs.remove(id);
      if (chat.conversationId === id) {
        chat.reset();
      }
    },
    [convs, chat]
  );

  const handleMermaidSubmit = useCallback(
    (topics: string[]) => {
      const prompt = buildMermaidPrompt(topics);
      if (prompt) chat.ask(prompt);
    },
    [chat]
  );

  const handleMermaidCarryOver = useCallback((topics: string[]) => {
    const prompt = buildMermaidPrompt(topics);
    if (prompt) {
      setInput(prompt);
      setTimeout(() => chatInputRef.current?.focus(), 0);
    }
  }, []);

  if (!videoId) return null;

  const hasChat =
    chat.messages.length > 0 ||
    !!chat.streamingTokens ||
    chat.isStreaming;
  const showChatArea = hasChat || !!chat.error;

  return (
    <div className="resensa-panel" style={{ position: "relative", zIndex: 100 }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <ChatHeader
          onNewChat={handleNewChat}
          chatMessages={chat.messages}
          conversations={convs.conversations}
          conversationsLoading={convs.loading}
          activeConversationId={chat.conversationId}
          onSelectConversation={handleSelectConversation}
          onDeleteConversation={handleDeleteConversation}
          showNewChatButton={chat.messages.length > 0}
          currentVideoId={videoId}
        />
        <div className="resensa-chat-card">
          <div className={`resensa-chat-area${showChatArea ? " open" : ""}`}>
            <ChatView
              messages={chat.messages}
              streamingTokens={chat.streamingTokens}
              streamingTools={chat.streamingTools}
              isStreaming={chat.isStreaming}
              error={chat.error}
              onTimestampClick={seekTo}
              onMermaidSubmit={handleMermaidSubmit}
              onMermaidCarryOver={handleMermaidCarryOver}
              buildMermaidPreview={buildMermaidPrompt}
              isMermaidBusy={chat.isStreaming}
            />
          </div>

          {!hasChat ? (
            <div className={showChatArea ? "resensa-input-attached" : undefined} style={{ position: "relative", zIndex: 3 }}>
              <ChatInput
                ref={chatInputRef}
                value={input}
                onChange={setInput}
                onSubmit={handleSubmit}
                onCancel={chat.cancel}
                onSummary={handleSummary}
                presets={presets}
                defaultPresetId={defaultPresetId}
                isStreaming={chat.isStreaming}
                placeholder={t("input.placeholderAsk")}
              />
            </div>
          ) : (
            <div className="resensa-input-attached" style={{ position: "relative", zIndex: 3 }}>
              <ChatInput
                ref={chatInputRef}
                value={input}
                onChange={setInput}
                onSubmit={handleSubmit}
                onCancel={chat.cancel}
                isStreaming={chat.isStreaming}
                placeholder={t("input.placeholderFollowUp")}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
