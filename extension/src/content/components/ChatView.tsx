import { useRef, useEffect, useLayoutEffect, useState, useCallback, type CSSProperties } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { ToolCalls } from "./ToolCalls";
import type { ToolCallInfo } from "@shared/api/types";
import { useI18n } from "@shared/i18n";
import { StreamingIndicator } from "./StreamingIndicator";
import type { ChatMessage } from "@shared/api/types";

const scrollbarCss = `
.resensa-chat-messages {
  scrollbar-width: thin;
  scrollbar-color: light-dark(rgba(0,0,0,0.15), rgba(255,255,255,0.15)) transparent;
}
.resensa-chat-messages::-webkit-scrollbar {
  width: 4px;
}
.resensa-chat-messages::-webkit-scrollbar-track {
  background: transparent;
}
.resensa-chat-messages::-webkit-scrollbar-thumb {
  background: light-dark(rgba(0,0,0,0.15), rgba(255,255,255,0.15));
  border-radius: 9999px;
}
.resensa-chat-messages::-webkit-scrollbar-thumb:hover {
  background: light-dark(rgba(0,0,0,0.3), rgba(255,255,255,0.3));
}
.resensa-chat-messages-wrapper {
  position: relative;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: light-dark(#f8f8f8, #121212);
}
.resensa-chat-stream-fade {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 64px;
  background: linear-gradient(to top, light-dark(#f8f8f8, #121212) 0%, light-dark(rgba(248,248,248,0), rgba(18,18,18,0)) 100%);
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.25s ease;
  z-index: 5;
}
.resensa-chat-stream-fade.is-visible {
  opacity: 1;
}
`;

function injectScrollbarStyles() {
  const existing = document.getElementById("resensa-chat-scrollbar-styles");
  if (existing) {
    existing.textContent = scrollbarCss;
    return;
  }
  const el = document.createElement("style");
  el.id = "resensa-chat-scrollbar-styles";
  el.textContent = scrollbarCss;
  document.head.appendChild(el);
}

interface ChatViewProps {
  messages: ChatMessage[];
  streamingTokens: string;
  streamingTools?: ToolCallInfo[];
  isStreaming: boolean;
  error: string | null;
  onTimestampClick: (seconds: number) => void;
  onMermaidSubmit?: (topics: string[]) => void;
  onMermaidCarryOver?: (topics: string[]) => void;
  buildMermaidPreview?: (topics: string[]) => string;
  isMermaidBusy?: boolean;
}

const s = {
  messages: {
    overflowY: "auto",
    overflowX: "hidden",
    maxHeight: 580,
    padding: "0",
    display: "flex",
    flexDirection: "column",
    gap: 0,
  } as CSSProperties,
  msgBlock: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    padding: "12px 10px",
    borderBottom: "1px solid light-dark(#e5e5e5, rgba(255,255,255,0.07))",
  } as CSSProperties,
  msgBlockLast: {
    borderBottom: "none",
  } as CSSProperties,
  msgLabel: {
    fontSize: 11,
    color: "light-dark(rgba(0,0,0,0.35), rgba(255,255,255,0.35))",
    fontWeight: 500,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    paddingLeft: 2,
  } as CSSProperties,
  userMsg: {
    fontSize: 14,
    color: "light-dark(#18181b, #e4e4e7)",
    lineHeight: 1.6,
    paddingLeft: 2,
  } as CSSProperties,
  assistantMsg: {
    fontSize: 14,
    color: "light-dark(#27272a, #d4d4d8)",
    lineHeight: 1.6,
    paddingLeft: 2,
  } as CSSProperties,
  errorMsg: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    padding: "12px 10px",
  } as CSSProperties,
  errorTitle: {
    fontSize: 14,
    fontWeight: 600,
    color: "light-dark(#b91c1c, #f87171)",
    margin: 0,
    paddingLeft: 2,
  } as CSSProperties,
  errorText: {
    fontSize: 13,
    color: "light-dark(#606060, #aaa)",
    margin: 0,
    lineHeight: 1.5,
    paddingLeft: 2,
  } as CSSProperties,
};

export function ChatView({
  messages,
  streamingTokens,
  streamingTools = [],
  isStreaming,
  error,
  onTimestampClick,
  onMermaidSubmit,
  onMermaidCarryOver,
  buildMermaidPreview,
  isMermaidBusy,
}: ChatViewProps) {
  injectScrollbarStyles();
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [atTop, setAtTop] = useState(true);
  const isAtBottomRef = useRef(true);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const isScrollable = el.scrollHeight > el.clientHeight;
    const bottom = !isScrollable || el.scrollHeight - el.scrollTop - el.clientHeight < 30;
    const top = !isScrollable || el.scrollTop < 30;
    isAtBottomRef.current = bottom;
    setAtBottom(bottom);
    setAtTop(top);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", updateScrollState, { passive: true });
    return () => el.removeEventListener("scroll", updateScrollState);
  }, [updateScrollState]);

  // Follow the stream while the reader stays near the bottom.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (isStreaming && isAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
    updateScrollState();
  }, [streamingTokens, streamingTools.length, isStreaming, messages.length, updateScrollState]);

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setTimeout(updateScrollState, 400);
  };

  const scrollToTop = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(updateScrollState, 400);
  };

  const showStreamingFade = (isStreaming || !!streamingTokens || streamingTools.length > 0) && !atBottom;

  return (
    <div className="resensa-chat-messages-wrapper">
      <div className={`resensa-chat-stream-fade${showStreamingFade ? " is-visible" : ""}`} />
      <div ref={scrollRef} style={s.messages} className="resensa-chat-messages">
        {messages.map((msg, i) => (
          <div
            key={i}
            style={{
              ...s.msgBlock,
              ...(i === messages.length - 1 && !isStreaming && !streamingTokens && streamingTools.length === 0 ? s.msgBlockLast : {}),
            }}
          >
            <span style={s.msgLabel}>{msg.role === "user" ? t("chat.you") : t("chat.ai")}</span>
            <div style={msg.role === "user" ? s.userMsg : s.assistantMsg}>
              {msg.role === "user" ? (
                <p style={{ margin: 0 }}>{msg.content}</p>
              ) : (
                <>
                  <ToolCalls tools={msg.tools} />
                  {msg.content && (
                    <MarkdownRenderer
                      markdown={msg.content}
                      onTimestampClick={onTimestampClick}
                      onMermaidSubmit={onMermaidSubmit}
                      onMermaidCarryOver={onMermaidCarryOver}
                      buildMermaidPreview={buildMermaidPreview}
                      isMermaidBusy={isMermaidBusy}
                    />
                  )}
                </>
              )}
            </div>
          </div>
        ))}

        {(isStreaming || streamingTokens || streamingTools.length > 0) && (
          <div style={{ ...s.msgBlock, ...s.msgBlockLast, minHeight: "100%" }}>
            <span style={s.msgLabel}>{t("chat.ai")}</span>
            <div style={s.assistantMsg}>
              <ToolCalls tools={streamingTools} />
              {streamingTokens && (
                <MarkdownRenderer
                  markdown={streamingTokens}
                  onTimestampClick={onTimestampClick}
                  isStreaming
                />
              )}
              <StreamingIndicator
                isStreaming={isStreaming}
                hasTokens={!!streamingTokens || streamingTools.length > 0}
              />
            </div>
          </div>
        )}

        {error && (
          <div style={s.errorMsg}>
            <p style={s.errorTitle}>{t("chat.requestFailed")}</p>
            <p style={s.errorText}>{error}</p>
          </div>
        )}
      </div>

      {(!atBottom || !atTop) && (
        <div
          style={{
            position: "absolute",
            bottom: 8,
            right: 8,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-end",
            gap: 4,
            zIndex: 10,
            pointerEvents: "none",
          }}
        >
          {!atTop && (
            <button
              onClick={scrollToTop}
              style={{
                width: 29,
                height: 29,
                borderRadius: "50%",
                border: "1px solid light-dark(#d4d4d4, #303030)",
                background: "light-dark(#ffffff, #1a1a1a)",
                color: "light-dark(#606060, #aaa)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
                pointerEvents: "auto",
                padding: 0,
                lineHeight: 0,
              }}
            >
              <ChevronUp size={14} strokeWidth={2} />
            </button>
          )}
          {!atBottom && (
            <button
              onClick={scrollToBottom}
              style={{
                width: 29,
                height: 29,
                borderRadius: "50%",
                border: "1px solid light-dark(#d4d4d4, #303030)",
                background: "light-dark(#ffffff, #1a1a1a)",
                color: "light-dark(#606060, #aaa)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
                pointerEvents: "auto",
                padding: 0,
                lineHeight: 0,
              }}
            >
              <ChevronDown size={14} strokeWidth={2} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
