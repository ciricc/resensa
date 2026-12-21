import { useCallback, useEffect, useRef, useState } from "react";
import { LogOut } from "lucide-react";
import { ChatView } from "./ChatView";
import { ChatInput, type ChatInputHandle } from "./ChatInput";
import { ChatHeader } from "./ChatHeader";
import { useChat } from "../hooks/useChat";
import { emitConversationsChanged, useConversations } from "../hooks/useConversations";
import { usePresets } from "../hooks/usePresets";
import { t, useI18n } from "@shared/i18n";

const css = `
html.resensa-focus-open {
  color-scheme: dark;
}
html.resensa-focus-open .resensa-tbl-modal-overlay,
html.resensa-focus-open .resensa-summary-menu {
  color-scheme: dark !important;
}
.resensa-focus-root {
  position: fixed;
  inset: 0;
  z-index: 2147483640;
  display: flex;
  align-items: stretch;
  background: #000;
  box-sizing: border-box;
  overscroll-behavior: contain;
}
.resensa-focus-video,
.resensa-focus-frame,
.resensa-focus-stage,
.resensa-focus-actions,
.resensa-focus-side,
.resensa-focus-exit,
.resensa-focus-widget,
.resensa-focus-header,
.resensa-focus-input {
  box-sizing: border-box;
}
.resensa-focus-video {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: #000;
  box-sizing: border-box;
}
.resensa-focus-stage {
  width: 100%;
  max-width: calc((100vh - 106px) * 16 / 9);
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.resensa-focus-frame {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: calc(100vh - 106px);
  border-radius: 10px;
  overflow: hidden;
  background: #000;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.55);
}
.resensa-focus-actions {
  display: flex;
  justify-content: flex-end;
}
.resensa-focus-video:fullscreen {
  padding: 0;
  width: 100vw;
  height: 100vh;
  background: #000;
}
.resensa-focus-video:fullscreen .resensa-focus-stage {
  width: 100%;
  max-width: none;
  height: 100%;
  gap: 0;
}
.resensa-focus-video:fullscreen .resensa-focus-frame {
  width: 100%;
  height: 100%;
  max-height: none;
  aspect-ratio: auto;
  border-radius: 0;
  box-shadow: none;
}
.resensa-focus-video:fullscreen .resensa-focus-actions {
  display: none;
}
.resensa-focus-video::backdrop {
  background: #000;
}
.resensa-focus-frame > #movie_player {
  position: absolute !important;
  inset: 0 !important;
  width: 100% !important;
  height: 100% !important;
}
.resensa-focus-frame #movie_player .ytp-size-button {
  display: none !important;
}
.resensa-focus-exit {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid #2a2a2a;
  background: transparent;
  color: #f1f1f1;
  font-family: "Roboto", "Arial", sans-serif;
  font-size: 16px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background 0.15s, border-color 0.15s;
}
.resensa-focus-exit svg {
  display: block;
}
.resensa-focus-exit:hover {
  background: rgba(255, 255, 255, 0.04);
  border-color: #3f3f46;
}
.resensa-focus-side {
  width: clamp(360px, 34vw, 500px);
  flex-shrink: 0;
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px 16px;
  background: transparent;
  color: #f1f1f1;
  font-family: "Roboto", "Arial", sans-serif;
  font-size: 14px;
  color-scheme: dark;
}
.resensa-focus-widget {
  width: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: #121212;
  border: 1px solid #303030;
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.45);
  color-scheme: dark;
}
.resensa-focus-header {
  padding: 0 10px;
  flex-shrink: 0;
}
.resensa-focus-widget .resensa-chat-messages-wrapper {
  flex: 1;
  min-height: 0;
  background: transparent;
}
.resensa-focus-widget .resensa-chat-messages {
  max-height: none !important;
  flex: 1;
  min-height: 0;
}
.resensa-focus-widget .resensa-chat-stream-fade {
  background: linear-gradient(to top, #121212 0%, rgba(18, 18, 18, 0) 100%);
}
.resensa-focus-input {
  padding: 0;
  flex-shrink: 0;
}
.resensa-focus-input.is-attached {
  border-top: 1px solid #303030;
}
.resensa-focus-widget .resensa-input-box {
  border: none !important;
  border-radius: 0 !important;
  background: transparent !important;
}
.resensa-focus-widget .resensa-input-box:focus-within {
  border: none !important;
}
@media (max-width: 900px) {
  .resensa-focus-root {
    flex-direction: column;
  }
  .resensa-focus-video {
    flex: 0 0 auto;
    padding: 12px;
    gap: 10px;
  }
  .resensa-focus-stage {
    max-width: 100%;
  }
  .resensa-focus-frame {
    max-height: 45vh;
  }
  .resensa-focus-side {
    width: 100%;
    height: auto;
    flex: 1;
    min-height: 0;
    padding: 12px;
  }
}
`;

function injectFocusStyles() {
  const existing = document.getElementById("resensa-focus-styles");
  if (existing) {
    existing.textContent = css;
    return;
  }
  const el = document.createElement("style");
  el.id = "resensa-focus-styles";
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

interface FocusModeProps {
  videoId: string;
  initialConversationId?: string | null;
  onClose: () => void;
}

export function FocusMode({ videoId, initialConversationId, onClose }: FocusModeProps) {
  useI18n();
  injectFocusStyles();

  const convs = useConversations(videoId);
  const { presets, defaultPresetId } = usePresets(videoId);
  const [input, setInput] = useState("");
  const chatInputRef = useRef<ChatInputHandle>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const widgetRef = useRef<HTMLDivElement>(null);
  const [expandedHeight, setExpandedHeight] = useState(0);
  const [compactHeight, setCompactHeight] = useState<number | null>(null);

  useEffect(() => {
    const frame = frameRef.current;
    const player = document.querySelector<HTMLElement>("#movie_player");
    if (!frame || !player) return;
    const parent = player.parentElement;
    const nextSibling = player.nextSibling;
    const prevWidth = player.style.width;
    const prevHeight = player.style.height;
    frame.appendChild(player);
    player.style.width = "100%";
    player.style.height = "100%";

    // Moving the player changes its size; YouTube caches the controls width
    // from the original player layout and only recomputes it on window resize.
    const notifyResize = () => window.dispatchEvent(new Event("resize"));
    notifyResize();
    const resizeFrame = window.requestAnimationFrame(notifyResize);
    const resizeObserver = new ResizeObserver(notifyResize);
    resizeObserver.observe(frame);

    // YouTube's own autohide manager does not react to pointer movement once
    // the player is reparented, so drive the autohide class from the overlay.
    const video = player.querySelector<HTMLVideoElement>("video.html5-main-video");
    let hideTimer: number | undefined;
    const scheduleHide = () => {
      window.clearTimeout(hideTimer);
      if (!video || video.paused) return;
      hideTimer = window.setTimeout(() => {
        const menu = player.querySelector<HTMLElement>(".ytp-settings-menu");
        if (menu && getComputedStyle(menu).display !== "none") return;
        player.classList.add("ytp-autohide");
      }, 2800);
    };
    const showControls = () => {
      player.classList.remove("ytp-autohide");
      scheduleHide();
    };
    const videoArea = frame.closest(".resensa-focus-video") as HTMLElement | null;
    const toggleFullscreen = () => {
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      } else if (videoArea) {
        void videoArea.requestFullscreen().catch(() => {});
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const key = e.key.toLowerCase();
      if (key === "t") {
        e.preventDefault();
        e.stopPropagation();
      } else if (key === "f") {
        e.preventDefault();
        e.stopPropagation();
        toggleFullscreen();
      }
    };
    const onFrameClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".ytp-fullscreen-button")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleFullscreen();
      }
    };
    const onFrameDblClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleFullscreen();
    };
    window.addEventListener("keydown", onKeyDown, true);
    frame.addEventListener("click", onFrameClick, true);
    frame.addEventListener("dblclick", onFrameDblClick, true);
    frame.addEventListener("pointermove", showControls);
    frame.addEventListener("pointerdown", showControls);
    frame.addEventListener("mouseenter", showControls);
    showControls();

    return () => {
      window.cancelAnimationFrame(resizeFrame);
      resizeObserver.disconnect();

      window.clearTimeout(hideTimer);
      window.removeEventListener("keydown", onKeyDown, true);
      frame.removeEventListener("click", onFrameClick, true);
      frame.removeEventListener("dblclick", onFrameDblClick, true);
      if (document.fullscreenElement && videoArea?.contains(document.fullscreenElement)) {
        void document.exitFullscreen().catch(() => {});
      }

      frame.removeEventListener("pointermove", showControls);
      frame.removeEventListener("pointerdown", showControls);
      frame.removeEventListener("mouseenter", showControls);
      player.style.width = prevWidth;
      player.style.height = prevHeight;
      if (parent && parent.isConnected) {
        if (nextSibling && nextSibling.parentNode === parent) parent.insertBefore(player, nextSibling);
        else parent.appendChild(player);
      }
      // Recompute YouTube's player and controls sizes for the restored layout.
      window.dispatchEvent(new Event("resize"));
      window.requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    };
  }, []);

  const chat = useChat(videoId);



  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    if (
      initialConversationId &&
      !chat.conversationId &&
      chat.messages.length === 0 &&
      !chat.isStreaming
    ) {
      void chat.loadConversation(initialConversationId);
    }
  }, [initialConversationId, chat.conversationId, chat.messages.length, chat.isStreaming, chat.loadConversation]);

  const hasChat =
    chat.messages.length > 0 || !!chat.streamingTokens || chat.isStreaming;
  const expanded = hasChat || !!chat.error;

  useEffect(() => {
    const side = sideRef.current;
    if (!side) return;
    const update = () => {
      const cs = getComputedStyle(side);
      const padding = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      setExpandedHeight(Math.max(0, side.clientHeight - padding));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(side);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (expanded || compactHeight !== null) return;
    const h = widgetRef.current?.offsetHeight ?? 0;
    if (h > 0) setCompactHeight(h);
  }, [expanded, compactHeight]);

  const seekTo = useCallback((seconds: number) => {
    const video = document.querySelector<HTMLVideoElement>("video.html5-main-video");
    if (!video) return;
    video.currentTime = seconds;
    void video.play();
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
    setTimeout(() => chatInputRef.current?.focus(), 0);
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
      emitConversationsChanged(videoId);
      if (chat.conversationId === id) {
        chat.reset();
      }
    },
    [convs, chat, videoId]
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

  const widgetHeight = expanded
    ? expandedHeight > 0
      ? `${expandedHeight}px`
      : "auto"
    : compactHeight !== null
      ? `${compactHeight}px`
      : "auto";

  return (
    <div
      className="resensa-focus-root"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !document.fullscreenElement) onClose();
      }}
    >
      <div className="resensa-focus-video">
        <div className="resensa-focus-stage">
          <div className="resensa-focus-frame" ref={frameRef} />
          <div className="resensa-focus-actions">
            <button
              type="button"
              className="resensa-focus-exit"
              onClick={onClose}
              title={t("focus.exit")}
              aria-label={t("focus.exit")}
            >
              <LogOut size={18} strokeWidth={2} />
            </button>
          </div>
        </div>
      </div>

      <aside className="resensa-focus-side" ref={sideRef}>
        <div
          ref={widgetRef}
          className={`resensa-focus-widget${expanded ? " is-expanded" : ""}`}
          style={{ height: widgetHeight }}
        >
          <div className="resensa-focus-header">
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
          </div>

          {expanded && (
            <ChatView
              fill
              scrollOwner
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
          )}

          <div className={`resensa-focus-input${expanded ? " is-attached" : ""}`}>
            {!hasChat ? (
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
            ) : (
              <ChatInput
                ref={chatInputRef}
                value={input}
                onChange={setInput}
                onSubmit={handleSubmit}
                onCancel={chat.cancel}
                isStreaming={chat.isStreaming}
                placeholder={t("input.placeholderFollowUp")}
              />
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
