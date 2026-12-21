import { useState, useRef, useEffect, type CSSProperties, useMemo } from "react";
import { ChevronDown, Plus, Check, Loader, Search, Trash2, ClipboardCopy, Link2, Maximize2 } from "lucide-react";
import type { ChatMessage, ConversationInfo } from "@shared/api/types";
import { useI18n } from "@shared/i18n";

function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return h > 0
    ? `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
    : `${m}:${s.toString().padStart(2, "0")}`;
}

function stripTimecodes(content: string): string {
  return content.replace(/\{\{ts:\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*\}\}/g, "$1");
}

function timecodeSeconds(value: string): number {
  const parts = value.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return parts[0] * 60 + (parts[1] ?? 0);
}

function linkTimecodes(content: string, videoId?: string | null): string {
  return content.replace(/\{\{ts:\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*\}\}/g, (_m, ts: string) => {
    if (!videoId) return ts;
    return `[${ts}](https://youtu.be/${videoId}?t=${Math.floor(timecodeSeconds(ts))})`;
  });
}

// Only styles that require pseudo-classes/elements/scrollbar
const headerCss = `
.resensa-header-title-btn:hover {
  opacity: 0.7;
}
.resensa-header-menu-item {
  background: transparent;
}
.resensa-header-menu-item:hover {
  background: light-dark(rgba(0,0,0,0.04), rgba(255,255,255,0.05));
}
.resensa-header-menu-item.active {
  background: light-dark(rgba(0,0,0,0.06), rgba(255,255,255,0.08));
}
.resensa-header-icon-btn {
  background: transparent;
}
.resensa-header-icon-btn:hover {
  background: light-dark(rgba(0,0,0,0.06), rgba(255,255,255,0.07));
}
.resensa-export-group {
  display: inline-flex;
  align-items: stretch;
  background: light-dark(#f8f8f8, #121212);
  border: 1px solid light-dark(#d4d4d4, #303030);
  border-radius: 8px;
  overflow: hidden;
}
.resensa-export-group button {
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: 0;
  cursor: pointer;
  color: light-dark(#606060, #aaa);
  transition: background 0.15s, color 0.2s;
}
.resensa-export-group button:hover {
  background: light-dark(rgba(0,0,0,0.05), rgba(255,255,255,0.07));
}
.resensa-export-group .resensa-export-divider {
  width: 1px;
  align-self: stretch;
  background: light-dark(#d4d4d4, #303030);
}
.resensa-copy-dropdown-item:hover {
  background: light-dark(rgba(0,0,0,0.04), rgba(255,255,255,0.06)) !important;
}
.resensa-header-search-input::placeholder {
  color: light-dark(#909090, #888);
}
.resensa-header-menu-scroll {
  scrollbar-width: thin;
  scrollbar-color: rgba(255,255,255,0.15) transparent;
}
`;

function injectHeaderStyles() {
  const existing = document.getElementById("resensa-header-styles");
  if (existing) { existing.textContent = headerCss; return; }
  const el = document.createElement("style");
  el.id = "resensa-header-styles";
  el.textContent = headerCss;
  document.head.appendChild(el);
}

const s = {
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "12px 2px",
    gap: 8,
    minWidth: 0,
    position: "relative",
    zIndex: 50,
  } as CSSProperties,
  titleBtn: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    background: "transparent",
    border: "none",
    padding: 0,
    cursor: "pointer",
    color: "light-dark(#0f0f0f, #f1f1f1)",
    fontSize: 15,
    fontWeight: 700,
    fontFamily: '"Roboto", "Arial", sans-serif',
    width: "max-content",
    maxWidth: "100%",
    minWidth: 0,
    transition: "opacity 0.15s",

    // opacity managed by :hover in CSS
  } as CSSProperties,
  titleText: {
    maxWidth: "100%",
    minWidth: 0,
    flex: "0 1 auto",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } as CSSProperties,
  dropdown: {
    position: "relative",
    display: "inline-flex",
    minWidth: 0,
    maxWidth: "100%",
  } as CSSProperties,
  dropdownMenu: {
    position: "fixed",
    background: "light-dark(#f8f8f8, #121212)",
    border: "1px solid light-dark(#e5e5e5, #303030)",
    borderRadius: 12,
    width: 280,
    zIndex: 99999,
    overflow: "hidden",
    boxShadow: "0 4px 24px light-dark(rgba(0,0,0,0.12), rgba(0,0,0,0.5))",

  } as CSSProperties,
  searchWrapper: {
    borderBottom: "1px solid light-dark(#e5e5e5, #303030)",
    position: "relative",
  } as CSSProperties,
  searchInput: {
    width: "100%",
    background: "transparent",
    border: "none",
    padding: "12px 12px 12px 32px",
    fontSize: 14,
    color: "light-dark(#0f0f0f, #e4e4e7)",
    fontFamily: "inherit",
    outline: "none",
    boxSizing: "border-box",

  } as CSSProperties,
  searchIcon: {
    position: "absolute",
    left: 12,
    top: "50%",
    transform: "translateY(-50%)",
    color: "light-dark(#909090, rgba(255,255,255,0.35))",
    pointerEvents: "none",
  } as CSSProperties,
  menuScroll: {
    maxHeight: 280,
    overflowY: "auto",
    padding: 0,
  } as CSSProperties,
  menuItem: {
    display: "flex",
    alignItems: "center",
    width: "100%",
    padding: "8px 12px",
    border: "none",
    textAlign: "left",
    cursor: "pointer",
    fontSize: 14,
    color: "light-dark(#0f0f0f, #e4e4e7)",
    fontFamily: "inherit",
    gap: 8,
    transition: "background 0.1s",
    boxSizing: "border-box",
    height: 38,
    minHeight: 38,

  } as CSSProperties,
  menuItemTitle: {
    flex: 1,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    textAlign: "left",
    minWidth: 0,
  } as CSSProperties,
  iconBtn: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    border: "none",
    borderRadius: "50%",
    width: 28,
    height: 28,
    padding: 0,
    cursor: "pointer",
    color: "light-dark(#404040, #ccc)",
    transition: "background 0.15s",

  } as CSSProperties,
  empty: {
    padding: "12px 14px",
    fontSize: 13,
    color: "light-dark(#909090, rgba(255,255,255,0.35))",
    textAlign: "center",

  } as CSSProperties,
  menuItemActions: {
    display: "flex",
    alignItems: "center",
    gap: 2,
    flexShrink: 0,
  } as CSSProperties,
  actionBtn: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "transparent",
    border: "none",
    borderRadius: 4,
    width: 22,
    height: 22,
    padding: 0,
    cursor: "pointer",
    color: "light-dark(#909090, #777)",
  } as CSSProperties,
};

const chevronStyle = (open: boolean): CSSProperties => ({
  flexShrink: 0,
  opacity: 0.7,
  transform: open ? "rotate(180deg)" : "rotate(0deg)",
  transition: "transform 0.2s ease",
});

interface ChatHeaderProps {
  onNewChat: () => void;
  chatMessages?: ChatMessage[];
  conversations: ConversationInfo[];
  conversationsLoading: boolean;
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  showNewChatButton?: boolean;
  currentVideoId?: string | null;
  onFocusMode?: () => void;
}

export function ChatHeader({
  onNewChat,
  chatMessages = [],
  conversations,
  conversationsLoading,
  activeConversationId,
  onSelectConversation,
  onDeleteConversation,
  showNewChatButton = false,
  currentVideoId,
  onFocusMode,
}: ChatHeaderProps) {
  injectHeaderStyles();
  const { t, locale } = useI18n();

  const [open, setOpen] = useState(false);
  const [exportCopied, setExportCopied] = useState(false);
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) =>
      (c.title ?? t("header.untitled")).toLowerCase().includes(q)
    );
  }, [conversations, searchQuery, t, locale]);

  const activeConversation = conversations.find((c) => c.id === activeConversationId);
  const dropdownLabel =
    activeConversation?.title ?? (chatMessages.length > 0 ? t("header.currentChat") : t("header.history"));

  const handleExport = async (mode: "plain" | "links" = "plain") => {
    const markdown = chatMessages
      .filter((msg) => msg.content.trim().length > 0)
      .map((msg) => {
        if (msg.role === "user") return `**${t("export.you")}:** ${stripTimecodes(msg.content)}`;
        const content =
          mode === "links"
            ? linkTimecodes(msg.content, currentVideoId)
            : stripTimecodes(msg.content);
        return `**${t("export.assistant")}:** ${content}`;
      })
      .join("\n\n---\n\n");
    try {
      await navigator.clipboard.writeText(markdown);
      setExportCopied(true);
      setCopyMenuOpen(false);
      setTimeout(() => setExportCopied(false), 2000);
    } catch {
      // clipboard may be unavailable
    }
  };

  useEffect(() => {
    if (!copyMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (copyRef.current && !copyRef.current.contains(e.target as Node)) {
        setCopyMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [copyMenuOpen]);

  useEffect(() => {
    if (!open) {
      setSearchQuery("");
      return;
    }
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (ref.current && ref.current.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    window.addEventListener("scroll", onScroll, true);
    setTimeout(() => searchInputRef.current?.focus(), 50);
    return () => {
      document.removeEventListener("mousedown", handler);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  const hasHistory = conversations.length > 0;
  const hasAssistantMessage = chatMessages.some((m) => m.role === "assistant");

  return (
    <div style={s.header}>
      {hasHistory ? (
        <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, flex: 1 }}>
          <div style={s.dropdown} ref={ref}>
            <button
              ref={btnRef}
              className="resensa-header-title-btn"
              style={s.titleBtn}
              onClick={() => {
                setOpen((v) => {
                  if (!v && btnRef.current) {
                    const rect = btnRef.current.getBoundingClientRect();
                    setDropdownPos({ top: rect.bottom + 8, left: rect.left });
                  }
                  return !v;
                });
              }}
            >
              <span style={s.titleText}>{dropdownLabel}</span>
              <ChevronDown size={12} strokeWidth={2.5} style={chevronStyle(open)} />
            </button>
            {open && dropdownPos && (
              <div style={{ ...s.dropdownMenu, top: dropdownPos.top, left: dropdownPos.left }}>
                <div style={s.searchWrapper}>
                  <Search size={12} style={s.searchIcon} />
                  <input
                    ref={searchInputRef}
                    className="resensa-header-search-input"
                    style={s.searchInput}
                    placeholder={t("header.searchChats")}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
                <div className="resensa-header-menu-scroll" style={s.menuScroll}>
                  {conversationsLoading ? (
                    <div style={{ ...s.empty, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                      <Loader size={12} strokeWidth={2} style={{ animation: "spin 1s linear infinite" }} />
                      {t("header.loading")}
                    </div>
                  ) : filteredConversations.length === 0 ? (
                    <div style={s.empty}>{t("header.noConversations")}</div>
                  ) : (
                    filteredConversations.map((chat) => {
                      const isActive = chat.id === activeConversationId;
                      return (
                        <div
                          key={chat.id}
                          className={`resensa-header-menu-item${isActive ? " active" : ""}`}
                          style={s.menuItem}
                          onClick={() => {
                            onSelectConversation(chat.id);
                            setOpen(false);
                          }}
                        >
                          <span style={s.menuItemTitle}>{chat.title ?? t("header.untitled")}</span>
                          <span style={s.menuItemActions}>
                            <button
                              style={s.actionBtn}
                              title={t("header.deleteChat")}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteConversation(chat.id);
                              }}
                            >
                              <Trash2 size={13} strokeWidth={1.8} />
                            </button>
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <span style={{ fontSize: 15, fontWeight: 700, color: "light-dark(#0f0f0f, #f1f1f1)", fontFamily: '"Roboto", "Arial", sans-serif' }}>
          Resensa
        </span>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
        {onFocusMode && (
          <div className="resensa-export-group">
            <button style={{ padding: 5 }} onClick={onFocusMode} title={t("header.focusMode")}>
              <Maximize2 size={14} strokeWidth={2} />
            </button>
          </div>
        )}
        {showNewChatButton && (
          <div className="resensa-export-group">
            <button style={{ padding: 5 }} onClick={onNewChat} title={t("header.newChat")}>
              <Plus size={14} strokeWidth={2} />
            </button>
          </div>
        )}
        {hasAssistantMessage && (
          <div ref={copyRef} style={{ position: "relative", display: "inline-flex" }}>
            <div className="resensa-export-group">
              <button
                style={{ padding: "5px 8px", gap: 5, color: exportCopied ? "#22c55e" : undefined }}
                onClick={() => handleExport("plain")}
                title={t("header.copyChat")}
              >
                {exportCopied ? (
                  <Check size={14} strokeWidth={2} />
                ) : (
                  <ClipboardCopy size={14} strokeWidth={1.8} />
                )}
                <span style={{ fontSize: 12, fontWeight: 500, fontFamily: '"Roboto", "Arial", sans-serif' }}>
                  {exportCopied ? t("header.copied") : t("header.copy")}
                </span>
              </button>
              <div className="resensa-export-divider" />
              <button
                style={{ padding: 5 }}
                onClick={() => setCopyMenuOpen((v) => !v)}
                title={t("header.copyOptions")}
              >
                <ChevronDown
                  size={10}
                  strokeWidth={2.5}
                  style={{
                    transform: copyMenuOpen ? "rotate(180deg)" : "rotate(0deg)",
                    transition: "transform 0.2s ease",
                  }}
                />
              </button>
            </div>
            {copyMenuOpen && (
              <div
                style={{
                  position: "absolute",
                  top: "calc(100% + 4px)",
                  right: 0,
                  background: "light-dark(#f8f8f8, #121212)",
                  border: "1px solid light-dark(#e5e5e5, #303030)",
                  borderRadius: 12,
                  width: 250,
                  zIndex: 99999,
                  boxShadow: "0 4px 16px light-dark(rgba(0,0,0,0.12), rgba(0,0,0,0.5))",
                  overflow: "hidden",
                }}
              >
                <button
                  className="resensa-copy-dropdown-item"
                  style={{
                    display: "flex", alignItems: "center", gap: 10, width: "100%",
                    padding: "10px 12px", background: "transparent", border: "none",
                    cursor: "pointer", color: "light-dark(#0f0f0f, #e4e4e7)",
                    fontSize: 13, fontFamily: "inherit", textAlign: "left",
                  }}
                  onClick={() => handleExport("plain")}
                >
                  <ClipboardCopy size={16} strokeWidth={1.6} style={{ flexShrink: 0, color: "light-dark(#606060, #aaa)" }} />
                  <div>
                    <div style={{ fontWeight: 500 }}>{t("header.copyChat")}</div>
                    <div style={{ fontSize: 11, color: "light-dark(#909090, #777)", marginTop: 1 }}>{t("header.plainText")}</div>
                  </div>
                </button>
                <div style={{ height: 1, background: "light-dark(#e5e5e5, #303030)" }} />
                <button
                  className="resensa-copy-dropdown-item"
                  style={{
                    display: "flex", alignItems: "center", gap: 10, width: "100%",
                    padding: "10px 12px", background: "transparent", border: "none",
                    cursor: "pointer", color: "light-dark(#0f0f0f, #e4e4e7)",
                    fontSize: 13, fontFamily: "inherit", textAlign: "left",
                  }}
                  onClick={() => handleExport("links")}
                >
                  <Link2 size={16} strokeWidth={1.6} style={{ flexShrink: 0, color: "light-dark(#606060, #aaa)" }} />
                  <div>
                    <div style={{ fontWeight: 500 }}>{t("header.copyWithTimestamps")}</div>
                    <div style={{ fontSize: 11, color: "light-dark(#909090, #777)", marginTop: 1 }}>{t("header.markdownLinks")}</div>
                  </div>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
