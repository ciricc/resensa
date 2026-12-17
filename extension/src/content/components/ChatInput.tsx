import { useRef, useLayoutEffect, useState, useEffect, forwardRef, useImperativeHandle, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Square, Send, TextQuote, ChevronDown } from "lucide-react";
import { useI18n } from "@shared/i18n";
import type { Preset } from "@shared/api/types";

interface ChatInputProps {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onSummary?: (presetId?: string) => void;
  presets?: Preset[];
  defaultPresetId?: string;
  isStreaming: boolean;
  disabled?: boolean;
  placeholder?: string;
  onFocus?: () => void;
}


const css = `
.resensa-input-wrapper {
  padding: 0 0;
  position: relative;
}
.resensa-input-box {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: light-dark(#f8f8f8, #121212);
  border: 1px solid light-dark(#d4d4d4, #303030);
  border-radius: 8px;
  padding: 9px 12px 9px 12px;

  cursor: text;
}
.resensa-input-box:focus-within {
  border-color: light-dark(#909090, #454545);
}
.resensa-input-box.is-streaming {
  cursor: not-allowed;
}
.resensa-input-content {
  display: flex;
  flex-direction: column;
  transition: filter 0.25s ease, opacity 0.25s ease;
}
.resensa-input-box.is-streaming .resensa-input-content {
  opacity: 0.45;
  pointer-events: none;
}
.resensa-input-box.is-streaming .resensa-input-send {
  opacity: 1;
  pointer-events: auto;
}
.resensa-input-textarea {
  display: block;
  flex: 1;
  width: 100%;
  background: transparent;
  border: none;
  outline: none;
  resize: none;
  color: light-dark(#0f0f0f, #f1f1f1);
  caret-color: light-dark(#0f0f0f, #f1f1f1);
  font-size: 16px;
  font-family: "Roboto", "Arial", sans-serif;
  min-height: 22px;
  max-height: 100px;
  line-height: 22px;
  scrollbar-width: none;
}
.resensa-input-textarea::-webkit-scrollbar {
  display: none;
}
.resensa-input-textarea::placeholder {
  color: light-dark(#909090, #888888);
}
.resensa-input-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid light-dark(#e5e5e5, #2a2a2a);
  margin-top: 16px;
  padding-top: 8px;
}
.resensa-input-hint {
  font-size: 11px;
  color: light-dark(#606060, #aaa);
  display: flex;
  align-items: center;
}

.resensa-input-badge {
  background: light-dark(#f2f2f2, #272727);
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 11px;
  color: light-dark(#606060, #717171);
  font-weight: 500;
}
.resensa-input-send {
  flex-shrink: 0;
  background: transparent;
  border: none;
  border-radius: 50%;
  color: light-dark(#0f0f0f, #ffffff);
  cursor: pointer;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  overflow: hidden;
  transition: opacity 0.15s ease, max-width 0.15s ease, filter 0.15s ease;
}
.resensa-input-send:hover:not(:disabled) {
  filter: opacity(0.7);
}
.resensa-input-send:disabled {
  color: light-dark(#ccc, #404040);
  cursor: default;
  opacity: 1;
}
.resensa-context-hint {
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: help;
  user-select: none;
  position: relative;
  border-radius: 6px;
  padding: 2px 8px 2px 6px;
  margin: -2px -4px;
  transition: background 0.15s;
}
.resensa-context-hint:hover {
  background: light-dark(rgba(0,0,0,0.06), rgba(255,255,255,0.08));
}
.resensa-context-popover {
  position: fixed;
  background: light-dark(#ffffff, #1e1e1e);
  border: 1px solid light-dark(#e4e4e7, #3f3f46);
  border-radius: 10px;
  padding: 12px 14px;
  width: 240px;
  box-shadow: 0 4px 20px light-dark(rgba(0,0,0,0.12), rgba(0,0,0,0.5));
  pointer-events: none;
  z-index: 2147483647;
  font-size: 12px;
  color: light-dark(#3f3f46, #a1a1aa);
  line-height: 1.5;
}
.resensa-context-popover-title {
  font-size: 12px;
  font-weight: 600;
  color: light-dark(#18181b, #f4f4f5);
  margin-bottom: 8px;
}
.resensa-context-popover-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 4px 0;
  color: light-dark(#52525b, #a1a1aa);
}
.resensa-context-popover-item svg {
  flex-shrink: 0;
  margin-top: 1px;
  color: light-dark(#71717a, #71717a);
}
.resensa-context-popover-footer {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid light-dark(#e4e4e7, #3f3f46);
  color: light-dark(#71717a, #71717a);
  font-size: 11px;
}
.resensa-status-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: light-dark(#909090, #707070);
  font-family: "Roboto", "Arial", sans-serif;
  min-height: 20px;
  line-height: 20px;
}
@keyframes resensa-spin {
  to { transform: rotate(360deg); }
}
.resensa-status-spinner {
  animation: resensa-spin 0.8s linear infinite;
  flex-shrink: 0;
}
@keyframes resensa-pulse-gradient {
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
}
.resensa-input-box.is-loading {
  background: light-dark(
    linear-gradient(120deg, #f8f8f8 0%, #f0f0f0 40%, #f8f8f8 60%, #f4f4f4 100%),
    linear-gradient(120deg, #121212 0%, #1a1a1a 40%, #121212 60%, #161616 100%)
  );
  background-size: 200% 200%;
  animation: resensa-pulse-gradient 2.4s ease infinite;
}
.resensa-summarize-status {
  animation: resensa-fade-in 0.25s ease;
}
@keyframes resensa-fade-in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}
.resensa-summary-divider {
  align-self: stretch;
  background: light-dark(#d4d4d4, #303030);
  flex-shrink: 0;
  margin-left: 6px;
  transition: opacity 0.15s ease, width 0.15s ease, margin 0.15s ease;
}
.resensa-summary-intent {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: transparent;
  border: none;
  color: light-dark(#0f0f0f, #f1f1f1);
  font-size: 13px;
  font-family: "Roboto", "Arial", sans-serif;
  font-weight: 500;
  cursor: pointer;
  padding: 0 8px;
  margin-left: 12px;
  border-radius: 6px;
  white-space: nowrap;
  height: 32px;
  overflow: hidden;
  transition: opacity 0.15s ease, max-width 0.15s ease, padding 0.15s ease, color 0.15s, background 0.15s, filter 0.15s ease;
}
.resensa-summary-intent:hover:not(:disabled) {
  filter: opacity(0.7);
}
.resensa-summary-intent:disabled {
  opacity: 0.35;
  cursor: default;
}
.resensa-summary-split {
  display: inline-flex;
  align-items: stretch;
  margin-left: 12px;
  height: 28px;
  background: light-dark(#f8f8f8, #121212);
  border: 1px solid light-dark(#d4d4d4, #303030);
  border-radius: 8px;
  flex-shrink: 0;
  transition: opacity 0.15s ease, max-width 0.15s ease, margin 0.15s ease;
}
.resensa-summary-split button {
  background: transparent;
  border: none;
  color: light-dark(#0f0f0f, #f1f1f1);
  font-size: 12px;
  font-family: "Roboto", "Arial", sans-serif;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 0 8px;
  height: 100%;
  border-radius: 0;
  transition: background 0.15s;
}
.resensa-summary-split button:hover:not(:disabled) {
  background: light-dark(rgba(0,0,0,0.06), rgba(255,255,255,0.07));
  color: light-dark(#18181b, #f4f4f5);
}
.resensa-summary-split button:first-child {
  border-top-left-radius: 7px;
  border-bottom-left-radius: 7px;
}
.resensa-summary-split button:last-child {
  border-top-right-radius: 7px;
  border-bottom-right-radius: 7px;
  padding: 0 6px;
}
.resensa-summary-split button:disabled {
  opacity: 0.35;
  cursor: default;
}
.resensa-summary-split-caret-divider {
  width: 1px;
  background: light-dark(#d4d4d4, #303030);
  align-self: stretch;
}
.resensa-summary-menu {
  position: fixed;
  color-scheme: light dark;
  background: light-dark(#ffffff, #121212);
  border: 1px solid light-dark(#e4e4e7, #303030);
  border-radius: 12px;
  width: 240px;
  z-index: 2147483647;
  box-shadow: 0 4px 16px light-dark(rgba(0,0,0,0.12), rgba(0,0,0,0.5));
  overflow: hidden;
  font-family: "Roboto", "Arial", sans-serif;
}
.resensa-summary-menu-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  background: transparent;
  border: none;
  cursor: pointer;
  color: light-dark(#3f3f46, #e4e4e7);
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  transition: background 0.1s;
}
.resensa-summary-menu-item:hover {
  background: light-dark(rgba(0,0,0,0.04), rgba(255,255,255,0.04));
}
.resensa-summary-menu-item svg {
  flex-shrink: 0;
  margin-top: 1px;
  color: light-dark(#71717a, #aaa);
}
.resensa-summary-menu-title {
  font-weight: 500;
  color: light-dark(#18181b, #f1f1f1);
}
.resensa-summary-menu-sub {
  font-size: 11px;
  color: light-dark(#71717a, #777);
  margin-top: 1px;
}
.resensa-summary-menu-sep {
  height: 1px;
  background: light-dark(#e4e4e7, #303030);
}
.resensa-summary-btn {
  background: transparent;
  border: none;
  color: light-dark(#909090, #666);
  height: 28px;
  width: 28px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s, color 0.15s;
}
.resensa-summary-btn:hover:not(:disabled) {
  background: light-dark(rgba(0,0,0,0.06), rgba(255,255,255,0.08));
  color: light-dark(#0f0f0f, #fff);
}
.resensa-summary-btn:disabled {
  opacity: 0.35;
  cursor: default;
}
.resensa-export-btn {
  flex-shrink: 0;
  background: transparent;
  border: 1px solid light-dark(#d4d4d8, #52525b);
  border-radius: 6px;
  color: light-dark(#52525b, #a1a1aa);
  cursor: pointer;
  padding: 4px 8px;
  font-size: 12px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  transition: all 0.15s;
  margin-right: 8px;
}
.resensa-export-btn:hover {
  background: light-dark(#f2f2f2, #3d3d3d);
  border-color: light-dark(#a1a1aa, #71717a);
  color: light-dark(#18181b, #f4f4f5);
}
.resensa-export-btn:active {
  transform: scale(0.95);
}
.resensa-export-btn.copied {
  background: light-dark(#dcfce7, rgba(34, 197, 94, 0.1));
  border-color: #22c55e;
  color: #22c55e;
}

`;

function injectInputStyles() {
  const existing = document.getElementById("resensa-input-styles");
  if (existing) { existing.textContent = css; return; }
  const el = document.createElement("style");
  el.id = "resensa-input-styles";
  el.textContent = css;
  document.head.appendChild(el);
}

export interface ChatInputHandle {
  focus: () => void;
}

export const ChatInput = forwardRef<ChatInputHandle, ChatInputProps>(function ChatInput({
  value,
  onChange,
  onSubmit,
  onCancel,
  onSummary,
  presets = [],
  defaultPresetId,
  isStreaming,
  disabled,
  placeholder = "Ask about this video...",
  onFocus,
}, ref) {
  const { t } = useI18n();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => textareaRef.current?.focus() }));

  useLayoutEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${ta.scrollHeight}px`;
  }, [value]);

  injectInputStyles();

  const handleKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    }
  };

  const canSend = !disabled && !isStreaming && value.trim().length > 0;

  return (
    <div className="resensa-input-wrapper" style={{ position: "relative" }}>
      <div
        className={`resensa-input-box${isStreaming ? " is-streaming" : ""}`}
        onClick={(e) => {
          if (!isStreaming && !(e.target as HTMLElement).closest("button, a")) {
            textareaRef.current?.focus();
          }
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKey}
            onFocus={() => { onFocus?.(); }}
            placeholder={placeholder}
            disabled={disabled || isStreaming}
            className="resensa-input-textarea"
            style={{ opacity: disabled ? 0.5 : 1 }}
          />
          {isStreaming ? (
            <button onClick={onCancel} className="resensa-input-send" title={t("input.stop")} style={{ marginLeft: 6 }}>
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <>
              {onSummary && (
                <SummarySplitButton
                  onSummary={onSummary}
                  presets={presets}
                  defaultPresetId={defaultPresetId}
                  disabled={!!disabled}
                  hidden={!!value.trim()}
                />
              )}
              <button
                onClick={canSend ? onSubmit : undefined}
                disabled={!canSend}
                className="resensa-input-send"
                title={t("input.send")}
                style={{
                  opacity: value.trim() || !onSummary ? 1 : 0,
                  maxWidth: value.trim() || !onSummary ? 32 : 0,
                  marginLeft: value.trim() || !onSummary ? 6 : 0,
                  pointerEvents: value.trim() || !onSummary ? undefined : "none",
                }}
              >
                <Send size={18} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
});

function SummarySplitButton({
  onSummary,
  presets,
  defaultPresetId,
  disabled,
  hidden,
}: {
  onSummary: (presetId?: string) => void;
  presets: Preset[];
  defaultPresetId?: string;
  disabled: boolean;
  hidden: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const MENU_WIDTH = 240;

  useLayoutEffect(() => {
    if (!open) {
      setMenuPos(null);
      return;
    }
    const reposition = () => {
      const anchor = wrapperRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const top = anchor.bottom + 6;
      const left = Math.max(8, Math.min(window.innerWidth - MENU_WIDTH - 8, anchor.right - MENU_WIDTH));
      setMenuPos((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
    };
    reposition();
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (wrapperRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const pick = (presetId?: string) => {
    setOpen(false);
    onSummary(presetId);
  };

  const defaultPreset = presets.find((p) => p.id === defaultPresetId) ?? presets[0];

  return (
    <>
      <div
        ref={wrapperRef}
        className="resensa-summary-split"
        style={{
          position: "relative",
          opacity: hidden ? 0 : 1,
          maxWidth: hidden ? 0 : 160,
          marginLeft: hidden ? 0 : 12,
          pointerEvents: hidden ? "none" : undefined,
          overflow: hidden ? "hidden" : "visible",
        }}
      >
        <button
          onClick={() => pick(defaultPreset?.id)}
          disabled={disabled}
          title={defaultPreset ? t("input.summarizeWith", { name: defaultPreset.name }) : t("input.summarizeThisVideo")}
        >
          <TextQuote size={13} />
          <span>{t("input.summary")}</span>
        </button>
        <div className="resensa-summary-split-caret-divider" />
        <button
          onClick={() => setOpen((v) => !v)}
          disabled={disabled}
          title={t("input.summaryPresets")}
        >
          <ChevronDown
            size={12}
            strokeWidth={2.5}
            style={{
              transform: open ? "rotate(180deg)" : "rotate(0deg)",
              transition: "transform 0.2s ease",
            }}
          />
        </button>
      </div>
      {open && menuPos && createPortal(
        <div
          ref={menuRef}
          className="resensa-summary-menu"
          style={{
            top: menuPos.top,
            left: menuPos.left,
            width: MENU_WIDTH,
            maxHeight: 240,
            opacity: 1,
            overflowY: "auto",
          }}
        >
          {presets.length === 0 && (
            <div className="resensa-summary-menu-item" style={{ cursor: "default" }}>
              <div>
                <div className="resensa-summary-menu-title">{t("input.noPresets")}</div>
                <div className="resensa-summary-menu-sub">
                  {t("input.noPresetsHint")}
                </div>
              </div>
            </div>
          )}
          {presets.map((preset, i) => (
            <div key={preset.id}>
              {i > 0 && <div className="resensa-summary-menu-sep" />}
              <button
                className="resensa-summary-menu-item"
                onClick={() => pick(preset.id)}
              >
                <div>
                  <div className="resensa-summary-menu-title">
                    {preset.name}{preset.id === defaultPresetId ? " · default" : ""}
                  </div>
                </div>
              </button>
            </div>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}
