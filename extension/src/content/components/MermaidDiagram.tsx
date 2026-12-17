import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import type mermaidType from "mermaid";
import { useI18n } from "@shared/i18n";
import {
  TransformWrapper,
  TransformComponent,
  type ReactZoomPanPinchRef,
} from "react-zoom-pan-pinch";
import { Maximize2, X, Plus, Minus, Maximize, Send, Copy, Check, Code2 } from "lucide-react";

type MermaidApi = typeof mermaidType;

let mermaidInitialized = false;
let currentMermaidTheme: "dark" | "default" | null = null;
let mermaidModulePromise: Promise<MermaidApi> | null = null;

// Mermaid + its diagram registry weigh ~1.5MB minified. Defer the import to
// the first diagram render so YouTube pages without any diagrams never parse
// it. Subsequent calls reuse the same in-flight or resolved promise.
function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidModulePromise) {
    mermaidModulePromise = import("mermaid").then((m) => m.default);
  }
  return mermaidModulePromise;
}

function detectMermaidTheme(): "dark" | "default" {
  if (typeof document === "undefined") return "default";
  // YouTube flags dark mode via `<html dark>`. Our extension container follows this
  // (see content/index.tsx#syncYouTubeTheme), so we read the same source.
  if (document.documentElement.hasAttribute("dark")) return "dark";
  if (
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "default";
}

function ensureMermaidInit(mermaid: MermaidApi, theme: "dark" | "default") {
  if (mermaidInitialized && currentMermaidTheme === theme) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: theme === "dark" ? "dark" : "neutral",
    fontFamily: '"Roboto", "Arial", sans-serif',
  });
  mermaidInitialized = true;
  currentMermaidTheme = theme;
}

// Palette tokens used by the system prompt — see Mermaid Diagrams section in
// the LLM system prompt. Keep these in sync.
type PaletteToken = {
  fill: string;
  text: string;
  stroke: string;
};
type Palette = Record<
  "accent" | "success" | "warning" | "danger" | "info" | "muted",
  PaletteToken
>;

const LIGHT_PALETTE: Palette = {
  accent: { fill: "#dbeafe", text: "#1e3a8a", stroke: "#93c5fd" },
  success: { fill: "#dcfce7", text: "#14532d", stroke: "#86efac" },
  warning: { fill: "#fef3c7", text: "#78350f", stroke: "#fcd34d" },
  danger: { fill: "#fee2e2", text: "#7f1d1d", stroke: "#fca5a5" },
  info: { fill: "#e0e7ff", text: "#312e81", stroke: "#a5b4fc" },
  muted: { fill: "#f4f4f5", text: "#52525b", stroke: "#d4d4d8" },
};

const DARK_PALETTE: Palette = {
  accent: { fill: "#1e3a8a", text: "#dbeafe", stroke: "#3b82f6" },
  success: { fill: "#14532d", text: "#dcfce7", stroke: "#22c55e" },
  warning: { fill: "#78350f", text: "#fef3c7", stroke: "#f59e0b" },
  danger: { fill: "#7f1d1d", text: "#fee2e2", stroke: "#ef4444" },
  info: { fill: "#312e81", text: "#e0e7ff", stroke: "#6366f1" },
  muted: { fill: "#27272a", text: "#a1a1aa", stroke: "#3f3f46" },
};

// Diagram types that accept `classDef` directives.
const SUPPORTS_CLASSDEF =
  /^\s*(flowchart|graph|classDiagram|stateDiagram(?:-v2)?|erDiagram|gitGraph|requirementDiagram|C4Context|block-beta)\b/;

function buildClassDefs(theme: "dark" | "default"): string {
  const p = theme === "dark" ? DARK_PALETTE : LIGHT_PALETTE;
  const lines: string[] = [];
  for (const [name, token] of Object.entries(p)) {
    lines.push(
      `classDef ${name} fill:${token.fill},color:${token.text},stroke:${token.stroke},stroke-width:1.5px`
    );
  }
  return lines.join("\n");
}

function withPalette(source: string, theme: "dark" | "default"): string {
  if (!SUPPORTS_CLASSDEF.test(source)) return source;
  const firstNewline = source.indexOf("\n");
  if (firstNewline < 0) return source;
  const head = source.slice(0, firstNewline);
  const rest = source.slice(firstNewline + 1);
  return `${head}\n${buildClassDefs(theme)}\n${rest}`;
}

// Build a self-contained source for export/copy. Always bakes in the light
// palette so external renderers (GitHub, Notion, mermaid.live) display the
// diagram with the same semantic colors regardless of their default theme.
function toShareableSource(source: string): string {
  return withPalette(source, "default");
}

// Cache rendered SVGs by (theme, source) so re-mounts and theme toggles back
// to a previous theme are instant and don't block the main thread.
const svgCache = new Map<string, string>();
// Cache the parsed DOM node, not just the SVG string. When react-markdown
// remounts our component (it does so on every streamed token because the AST
// is rebuilt and our React `key` doesn't survive), we move the existing node
// into the new wrapper instead of letting innerHTML re-parse it. Avoids the
// flash between unmount/mount that otherwise looks like flicker.
const svgNodeCache = new Map<string, HTMLDivElement>();
function getCachedSvgNode(key: string): HTMLDivElement | null {
  return svgNodeCache.get(key) ?? null;
}
function setCachedSvgNode(key: string, html: string): HTMLDivElement {
  let node = svgNodeCache.get(key);
  if (node) return node;
  if (typeof document === "undefined") {
    return null as unknown as HTMLDivElement;
  }
  node = document.createElement("div");
  node.innerHTML = html;
  svgNodeCache.set(key, node);
  return node;
}

function scheduleIdle(cb: () => void): () => void {
  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof w.requestIdleCallback === "function") {
    const id = w.requestIdleCallback(cb, { timeout: 500 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(cb, 0);
  return () => window.clearTimeout(id);
}

const css = `
@keyframes resensa-mmd-fade-in {
  from { opacity: 0; }
  to   { opacity: 1; }
}
.resensa-mmd-wrap {
  position: relative;
  margin: 10px 0;
  height: 180px;
  border: 1px solid light-dark(#e5e5e5, #2a2a2a);
  border-radius: 10px;
  background: light-dark(#ffffff, #0f0f0f);
  overflow: hidden;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
  /* Skip rendering when off-screen — large SVGs are expensive to paint each scroll frame. */
  content-visibility: auto;
  contain-intrinsic-size: auto 218px;
  contain: layout paint;
}
.resensa-mmd-wrap:hover {
  border-color: light-dark(#c7c7c7, #3a3a3a);
  background: light-dark(#fafafa, #141414);
}
.resensa-mmd-svg-holder {
  width: 100%;
  height: 100%;
  padding: 12px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.resensa-mmd-svg-holder > svg {
  max-width: 100%;
  max-height: 100%;
  width: auto !important;
  height: auto !important;
  display: block;
}
/* Default text color follows the theme. Nodes that use our semantic palette
   classes (accent/success/warning/...) override this via the inline color
   declared by classDef, so contrast is correct on colored fills too. */
.resensa-mmd-svg-holder svg .nodeLabel,
.resensa-mmd-svg-holder svg .label,
.resensa-mmd-fs-content svg .nodeLabel,
.resensa-mmd-fs-content svg .label {
  color: light-dark(#0f0f0f, #f1f1f1);
  fill: light-dark(#0f0f0f, #f1f1f1);
}
@keyframes resensa-mmd-skeleton {
  0%   { background-position: -150% 0; }
  100% { background-position: 250% 0; }
}
@keyframes resensa-mmd-pulse {
  0%, 100% { opacity: 0.55; }
  50%      { opacity: 1; }
}
.resensa-mmd-skeleton {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-color: light-dark(rgba(0,0,0,0.04), rgba(255,255,255,0.04));
  background-image: linear-gradient(
    100deg,
    transparent 20%,
    light-dark(rgba(0,0,0,0.14), rgba(255,255,255,0.16)) 50%,
    transparent 80%
  );
  background-size: 200% 100%;
  background-repeat: no-repeat;
  background-position: -150% 0;
  animation: resensa-mmd-skeleton 1.6s ease-in-out infinite;
  will-change: background-position;
}
.resensa-mmd-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: light-dark(#71717a, #a1a1aa);
  pointer-events: none;
  z-index: 1;
  animation: resensa-mmd-pulse 1.6s ease-in-out infinite;
}
.resensa-mmd-error-pane {
  position: absolute;
  inset: 0;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: hidden;
  user-select: text;
  cursor: text;
  background: light-dark(#fff7f7, #1a0f10);
}
.resensa-mmd-error-title {
  font-size: 12px;
  font-weight: 600;
  color: light-dark(#b91c1c, #fca5a5);
  letter-spacing: 0.02em;
  flex-shrink: 0;
}
.resensa-mmd-error-msg {
  margin: 0;
  flex: 1;
  min-height: 0;
  font-size: 11.5px;
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  line-height: 1.45;
  color: light-dark(#7f1d1d, #fecaca);
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 8;
  -webkit-box-orient: vertical;
}
.resensa-mmd-error-actions {
  display: inline-flex;
  align-self: flex-start;
  flex-shrink: 0;
  margin-top: 2px;
}
.resensa-mmd-error-btn {
  appearance: none;
  border: 1px solid light-dark(rgba(127,29,29,0.35), rgba(252,165,165,0.35));
  background: transparent;
  color: light-dark(#b91c1c, #fca5a5);
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease;
}
.resensa-mmd-error-btn:hover {
  background: light-dark(rgba(127,29,29,0.06), rgba(252,165,165,0.08));
}
.resensa-mmd-source-overlay {
  position: fixed;
  inset: 0;
  background: light-dark(rgba(15,15,20,0.4), rgba(0,0,0,0.6));
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
  z-index: 2147483647;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  box-sizing: border-box;
  animation: resensa-mmd-fade-in 0.15s ease;
  color-scheme: light dark;
}
.resensa-mmd-source-modal {
  width: min(720px, 100%);
  max-height: 100%;
  background: light-dark(#f8f8f8, #121212);
  color: light-dark(#0f0f0f, #f1f1f1);
  border: 1px solid light-dark(#d4d4d4, #303030);
  border-radius: 12px;
  box-shadow: 0 20px 60px rgba(0,0,0,0.45);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.resensa-mmd-source-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid light-dark(#d4d4d4, #303030);
  font-size: 13px;
  font-weight: 600;
  color: light-dark(#0f0f0f, #f1f1f1);
}
.resensa-mmd-source-actions {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}
.resensa-mmd-source-btn {
  appearance: none;
  border: 1px solid light-dark(#d4d4d4, #303030);
  background: transparent;
  color: light-dark(#606060, #aaa);
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.resensa-mmd-source-btn:hover {
  background: light-dark(rgba(0,0,0,0.05), rgba(255,255,255,0.07));
  color: light-dark(#0f0f0f, #f1f1f1);
  border-color: light-dark(#a1a1aa, #404040);
}
.resensa-mmd-source-close {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: light-dark(#606060, #aaa);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s ease, color 0.15s ease;
}
.resensa-mmd-source-close:hover {
  background: light-dark(rgba(0,0,0,0.05), rgba(255,255,255,0.07));
  color: light-dark(#0f0f0f, #f1f1f1);
}
.resensa-mmd-source-body {
  padding: 12px 14px;
  overflow: auto;
  background: light-dark(#ffffff, #0d0d0d);
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 12px;
  line-height: 1.5;
  color: light-dark(#0f0f0f, #e4e4e7);
  white-space: pre;
  user-select: text;
}
.resensa-mmd-actions {
  position: absolute;
  bottom: 6px;
  left: 6px;
  display: inline-flex;
  gap: 4px;
  z-index: 2;
}
.resensa-mmd-action {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  border: 1px solid light-dark(#e5e5e5, #2a2a2a);
  background: light-dark(rgba(255,255,255,0.9), rgba(20,20,20,0.85));
  color: light-dark(#52525b, #a1a1aa);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  padding: 0;
}
.resensa-mmd-action:hover {
  background: light-dark(#ffffff, rgba(255,255,255,0.08));
  color: light-dark(#18181b, #e4e4e7);
  border-color: light-dark(#c7c7c7, #3a3a3a);
}
.resensa-mmd-action.is-success {
  color: light-dark(#16a34a, #4ade80);
  border-color: light-dark(rgba(22,163,74,0.4), rgba(74,222,128,0.4));
}
.resensa-mmd-fallback {
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  font-family: monospace;
  color: light-dark(#525252, #a1a1aa);
  white-space: pre-wrap;
  word-break: break-word;
}
.resensa-mmd-error {
  padding: 6px 12px;
  font-size: 11px;
  color: light-dark(#b91c1c, #fca5a5);
  border-top: 1px solid light-dark(#fee2e2, rgba(248,113,113,0.2));
  background: light-dark(#fef2f2, rgba(248,113,113,0.08));
}
.resensa-mmd-fs-overlay {
  position: fixed;
  inset: 0;
  background: #0b0b0b;
  color-scheme: dark;
  z-index: 2147483647;
  animation: resensa-mmd-fade-in 0.15s ease;
  display: flex;
  flex-direction: column;
}
.resensa-mmd-fs-toolbar {
  position: absolute;
  top: 16px;
  right: 16px;
  display: inline-flex;
  gap: 6px;
  z-index: 2;
}
.resensa-mmd-fs-btn {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.15);
  background: rgba(20,20,20,0.7);
  color: #e4e4e7;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s ease, color 0.15s ease;
  padding: 0;
  backdrop-filter: blur(4px);
}
.resensa-mmd-fs-btn:hover {
  background: rgba(40,40,40,0.85);
  color: #ffffff;
}
.resensa-mmd-fs-stage {
  flex: 1;
  min-height: 0;
  width: 100vw;
  height: 100vh;
}
.resensa-mmd-fs-stage > div {
  width: 100vw;
  height: 100vh;
}
.resensa-mmd-fs-content {
  width: 100vw;
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  box-sizing: border-box;
}
.resensa-mmd-fs-content > svg {
  width: 100% !important;
  height: 100% !important;
  max-width: 100% !important;
  max-height: 100% !important;
  display: block;
}
.resensa-mmd-fs-content.is-interactive .node,
.resensa-mmd-fs-content.is-interactive g.node,
.resensa-mmd-fs-content.is-interactive .mindmap-node,
.resensa-mmd-fs-content.is-interactive g[class*="node"] {
  cursor: pointer;
  transition: filter 0.15s ease, opacity 0.15s ease;
}
.resensa-mmd-fs-content.is-interactive .node:hover,
.resensa-mmd-fs-content.is-interactive g.node:hover,
.resensa-mmd-fs-content.is-interactive .mindmap-node:hover,
.resensa-mmd-fs-content.is-interactive g[class*="node"]:hover {
  filter: brightness(1.25);
}
.resensa-mmd-fs-content .resensa-mmd-selected > rect,
.resensa-mmd-fs-content .resensa-mmd-selected > path,
.resensa-mmd-fs-content .resensa-mmd-selected > circle,
.resensa-mmd-fs-content .resensa-mmd-selected > ellipse,
.resensa-mmd-fs-content .resensa-mmd-selected > polygon {
  stroke: #3b82f6 !important;
  stroke-width: 3px !important;
  filter: drop-shadow(0 0 6px rgba(59,130,246,0.55));
}
.resensa-mmd-fs-panel {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 16px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(20,20,22,0.88);
  border: 1px solid rgba(255,255,255,0.12);
  color: #e4e4e7;
  box-shadow: 0 10px 40px rgba(0,0,0,0.5);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: stretch;
  gap: 10px;
  z-index: 3;
  max-width: 880px;
  margin: 0 auto;
}
.resensa-mmd-fs-panel-preview {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  justify-content: center;
}
.resensa-mmd-fs-panel-label {
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: rgba(255,255,255,0.45);
}
.resensa-mmd-fs-panel-text {
  font-size: 13px;
  line-height: 1.4;
  color: #f4f4f5;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.resensa-mmd-fs-panel-empty {
  color: rgba(255,255,255,0.5);
  font-style: italic;
  font-size: 12px;
}
.resensa-mmd-fs-panel-actions {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  flex-shrink: 0;
}
.resensa-mmd-fs-send {
  flex-shrink: 0;
  appearance: none;
  background: transparent;
  border: none;
  border-radius: 50%;
  color: #ffffff;
  cursor: pointer;
  padding: 0;
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: filter 0.15s ease, color 0.15s ease;
}
.resensa-mmd-fs-send:hover:not(:disabled) {
  filter: opacity(0.7);
}
.resensa-mmd-fs-send:disabled {
  color: rgba(255,255,255,0.35);
  cursor: default;
}
.resensa-mmd-fs-clear {
  appearance: none;
  border: 1px solid rgba(255,255,255,0.18);
  background: transparent;
  color: rgba(255,255,255,0.75);
  border-radius: 8px;
  padding: 0 12px;
  height: 34px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.resensa-mmd-fs-clear:hover {
  background: rgba(255,255,255,0.06);
  color: #ffffff;
}
`;

function injectStyles() {
  if (typeof document === "undefined") return;
  const id = "resensa-mermaid-styles";
  const existing = document.getElementById(id);
  if (existing) {
    existing.textContent = css;
    return;
  }
  const el = document.createElement("style");
  el.id = id;
  el.textContent = css;
  document.head.appendChild(el);
}

interface MermaidDiagramProps {
  source: string;
  /** Called when user clicks "Send" in fullscreen. Fullscreen closes after. */
  onSubmitTopics?: (topics: string[]) => void;
  /** Called when user closes fullscreen with non-empty selection (to carry into main input). */
  onCarryOverTopics?: (topics: string[]) => void;
  /** Build a human-readable prompt preview from selected topics. */
  buildPreview?: (topics: string[]) => string;
  /** If true, the Send button is disabled (e.g. a stream is in-flight). */
  isBusy?: boolean;
  /** Current UI locale; used to re-render labels when the language changes. */
  locale?: string;
}

function MermaidDiagramImpl({
  source,
  onSubmitTopics,
  onCarryOverTopics,
  buildPreview,
  isBusy,
}: MermaidDiagramProps) {
  injectStyles();
  const { t } = useI18n();

  const reactId = useId();
  // mermaid requires an id starting with a letter and no colons
  const renderId = useMemo(
    () => "mmd-" + reactId.replace(/[^a-zA-Z0-9]/g, ""),
    [reactId]
  );

  // Initialize svg synchronously from cache so that even when react-markdown
  // remounts the component (it doesn't preserve our React key across stream
  // tokens), the SVG appears in the very first render — no flash.
  const initialTheme = useMemo(() => detectMermaidTheme(), []);
  const initialSvg = svgCache.get(`${initialTheme} ${source}`) ?? null;
  const [svg, setSvg] = useState<string | null>(initialSvg);
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(toShareableSource(source));
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard may be unavailable; silently ignore.
    }
  };

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    []
  );
  const [theme, setTheme] = useState<"dark" | "default">(initialTheme);

  // Watch theme changes — both YouTube's `<html dark>` toggle and OS-level.
  useEffect(() => {
    const handler = () => setTheme(detectMermaidTheme());

    const observer = new MutationObserver(handler);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["dark"],
    });

    const mq =
      typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;
    mq?.addEventListener("change", handler);

    return () => {
      observer.disconnect();
      mq?.removeEventListener("change", handler);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    // Fast path: cache hit — no main-thread work, no flash.
    const cacheKey = `${theme} ${source}`;
    const cached = svgCache.get(cacheKey);
    if (cached) {
      setSvg(cached);
      setError(null);
      return;
    }

    // Defer the (potentially heavy) render until the browser is idle, so
    // ongoing scrolls / typing aren't janked by mermaid.render(). mermaid
    // itself is lazy-loaded — first diagram pays the import cost (~1.5MB),
    // subsequent diagrams reuse the cached module.
    const cancelIdle = scheduleIdle(() => {
      if (cancelled) return;
      (async () => {
        try {
          const mermaid = await loadMermaid();
          if (cancelled) return;
          ensureMermaidInit(mermaid, theme);
          const { svg: rendered } = await mermaid.render(
            renderId,
            withPalette(source, theme)
          );
          if (cancelled) return;
          svgCache.set(cacheKey, rendered);
          setSvg(rendered);
          setError(null);
        } catch (err) {
          if (cancelled) return;
          const msg =
            err instanceof Error ? err.message : t("mmd.renderFailed");
          console.warn("[resensa] mermaid render failed:", msg);
          setError(msg);
          setSvg(null);
        }
      })();
    });

    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [source, renderId, theme]);

  if (error && !svg) {
    return (
      <>
        <div
          className="resensa-mmd-wrap"
          style={{ cursor: "default" }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="resensa-mmd-error-pane">
            <div className="resensa-mmd-error-title">Diagram render failed</div>
            <pre className="resensa-mmd-error-msg">{error}</pre>
            <div className="resensa-mmd-error-actions">
              <button
                type="button"
                className="resensa-mmd-error-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setSourceModalOpen(true);
                }}
              >
                {t("mmd.showSource")}
              </button>
            </div>
          </div>
        </div>
        {sourceModalOpen && (
          <SourceModal
            source={source}
            onClose={() => setSourceModalOpen(false)}
          />
        )}
      </>
    );
  }

  if (!svg) {
    // Initial render — keep the same height so the layout doesn't jump.
    return (
      <div className="resensa-mmd-wrap" style={{ cursor: "default" }}>
        <div className="resensa-mmd-skeleton" aria-hidden="true" />
      </div>
    );
  }

  return (
    <>
      <div
        className="resensa-mmd-wrap"
        role="button"
        tabIndex={0}
        aria-label={t("mmd.openFullscreen")}
        onClick={() => setFullscreen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setFullscreen(true);
          }
        }}
      >
        <div className="resensa-mmd-actions">
          <button
            type="button"
            className="resensa-mmd-action"
            aria-label={t("mmd.expandDiagram")}
            title={t("mmd.expand")}
            onClick={(e) => {
              e.stopPropagation();
              setFullscreen(true);
            }}
          >
            <Maximize2 size={14} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className={"resensa-mmd-action" + (copied ? " is-success" : "")}
            aria-label={copied ? t("mmd.copied") : t("mmd.copySource")}
            title={copied ? t("mmd.copied") : t("mmd.copySource")}
            onClick={handleCopy}
          >
            {copied ? (
              <Check size={14} strokeWidth={2} />
            ) : (
              <Copy size={14} strokeWidth={1.8} />
            )}
          </button>
          <button
            type="button"
            className="resensa-mmd-action"
            aria-label={t("mmd.showSource")}
            title={t("mmd.showSource")}
            onClick={(e) => {
              e.stopPropagation();
              setSourceModalOpen(true);
            }}
          >
            <Code2 size={14} strokeWidth={1.8} />
          </button>
        </div>
        <div
          className="resensa-mmd-svg-holder"
          ref={(el) => {
            if (!el) return;
            const cached = setCachedSvgNode(`${theme} ${source}`, svg);
            if (!cached) {
              el.innerHTML = svg;
              return;
            }
            // Mount the cached node into this holder. If it's already a child
            // (we re-rendered without unmount) — nothing to do.
            if (cached.parentElement !== el) {
              el.replaceChildren(cached);
            }
          }}
        />
      </div>
      {fullscreen && (
        <MermaidFullscreen
          svg={svg}
          onClose={() => setFullscreen(false)}
          onSubmitTopics={onSubmitTopics}
          onCarryOverTopics={onCarryOverTopics}
          buildPreview={buildPreview}
          isBusy={isBusy}
        />
      )}
      {sourceModalOpen && (
        <SourceModal
          source={toShareableSource(source)}
          onClose={() => setSourceModalOpen(false)}
        />
      )}
    </>
  );
}

// Re-render only when the diagram source actually changes. Callbacks/isBusy
// flip on every parent render (e.g. each keystroke in the chat input) which
// would otherwise force mermaid to re-render the entire SVG.
export const MermaidDiagram = memo(
  MermaidDiagramImpl,
  (prev, next) => prev.source === next.source && prev.locale === next.locale
);

interface FullscreenProps {
  svg: string;
  onClose: () => void;
  onSubmitTopics?: (topics: string[]) => void;
  onCarryOverTopics?: (topics: string[]) => void;
  buildPreview?: (topics: string[]) => string;
  isBusy?: boolean;
}

function MermaidFullscreen({
  svg,
  onClose,
  onSubmitTopics,
  onCarryOverTopics,
  buildPreview,
  isBusy,
}: FullscreenProps) {
  const { t, tPlural } = useI18n();
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const interactive = !!onSubmitTopics;
  const [selected, setSelected] = useState<string[]>([]);
  // Keep latest selection for unmount-time carry-over.
  const selectedRef = useRef<string[]>(selected);
  selectedRef.current = selected;

  const stageStyle: CSSProperties = {
    width: "100vw",
    height: "100vh",
  };

  const resetView = () => {
    transformRef.current?.resetTransform(200);
    transformRef.current?.centerView(1, 200);
  };

  // Close requested by user (Esc / X / overlay). Carry over selection if any.
  const handleClose = () => {
    if (selectedRef.current.length > 0) {
      onCarryOverTopics?.(selectedRef.current);
    }
    onClose();
  };

  const handleSend = () => {
    if (!interactive || isBusy || selected.length === 0) return;
    onSubmitTopics?.(selected);
    // Parent closes fullscreen after issuing the request.
    onClose();
  };

  const handleClear = () => setSelected([]);

  // ESC closes (with carry-over).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (selectedRef.current.length > 0) {
          onCarryOverTopics?.(selectedRef.current);
        }
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose, onCarryOverTopics]);

  // Attach click handlers on SVG nodes. Toggle selection on click.
  useEffect(() => {
    if (!interactive) return;
    const root = contentRef.current;
    if (!root) return;

    const selectors = [
      "g.node",
      "g.mindmap-node",
      'g[class*="node"]',
      "g.root",
    ];
    const seen = new Set<Element>();
    const cleanups: Array<() => void> = [];

    for (const sel of selectors) {
      const nodes = root.querySelectorAll<SVGGElement>(sel);
      nodes.forEach((node) => {
        if (seen.has(node)) return;
        seen.add(node);
        const text = (node.textContent ?? "").trim();
        if (!text) return;
        const handler = (e: Event) => {
          e.stopPropagation();
          setSelected((prev) => {
            const idx = prev.indexOf(text);
            if (idx >= 0) {
              const next = prev.slice();
              next.splice(idx, 1);
              return next;
            }
            return [...prev, text];
          });
        };
        node.addEventListener("click", handler);
        cleanups.push(() => node.removeEventListener("click", handler));
      });
    }

    return () => {
      cleanups.forEach((c) => c());
    };
  }, [svg, interactive]);

  // Reflect current selection visually on the SVG nodes.
  useEffect(() => {
    if (!interactive) return;
    const root = contentRef.current;
    if (!root) return;

    const selectedSet = new Set(selected);
    const selectors = [
      "g.node",
      "g.mindmap-node",
      'g[class*="node"]',
      "g.root",
    ];
    const handled = new Set<Element>();
    for (const sel of selectors) {
      root.querySelectorAll<SVGGElement>(sel).forEach((node) => {
        if (handled.has(node)) return;
        handled.add(node);
        const text = (node.textContent ?? "").trim();
        if (!text) return;
        if (selectedSet.has(text)) node.classList.add("resensa-mmd-selected");
        else node.classList.remove("resensa-mmd-selected");
      });
    }
  }, [selected, svg, interactive]);

  const previewText = useMemo(() => {
    if (!buildPreview) return "";
    return buildPreview(selected);
  }, [selected, buildPreview]);

  const canSend = interactive && !isBusy && selected.length > 0;

  const overlay = (
    <div className="resensa-mmd-fs-overlay" role="dialog" aria-modal="true">
      <TransformWrapper
        ref={transformRef}
        minScale={0.1}
        maxScale={8}
        initialScale={1}
        wheel={{ step: 0.02 }}
        doubleClick={{ disabled: true }}
        limitToBounds={false}
        panning={{ velocityDisabled: false }}
      >
        <div className="resensa-mmd-fs-toolbar">
          <button
            type="button"
            className="resensa-mmd-fs-btn"
            aria-label={t("mmd.zoomIn")}
            title={t("mmd.zoomIn")}
            onClick={() => transformRef.current?.zoomIn(0.3)}
          >
            <Plus size={18} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="resensa-mmd-fs-btn"
            aria-label={t("mmd.zoomOut")}
            title={t("mmd.zoomOut")}
            onClick={() => transformRef.current?.zoomOut(0.3)}
          >
            <Minus size={18} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="resensa-mmd-fs-btn"
            aria-label={t("mmd.fit")}
            title={t("mmd.fitToScreen")}
            onClick={resetView}
          >
            <Maximize size={16} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="resensa-mmd-fs-btn"
            aria-label={t("mmd.close")}
            title={t("mmd.closeEsc")}
            onClick={handleClose}
          >
            <X size={18} strokeWidth={1.8} />
          </button>
        </div>
        <TransformComponent
          wrapperClass="resensa-mmd-fs-stage"
          wrapperStyle={stageStyle}
          contentStyle={stageStyle}
        >
          <div
            ref={contentRef}
            className={
              "resensa-mmd-fs-content" + (interactive ? " is-interactive" : "")
            }
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </TransformComponent>
      </TransformWrapper>
      {interactive && (
        <div className="resensa-mmd-fs-panel" role="region" aria-label={t("mmd.selectedTopics")}>
          <div className="resensa-mmd-fs-panel-preview">
            <span className="resensa-mmd-fs-panel-label">
              {selected.length === 0
                ? t("mmd.noSelection")
                : tPlural("mmd.selected", selected.length)}
            </span>
            {selected.length === 0 ? (
              <span className="resensa-mmd-fs-panel-empty">
                {t("mmd.clickNodes")}
              </span>
            ) : (
              <span className="resensa-mmd-fs-panel-text" title={previewText}>
                {previewText}
              </span>
            )}
          </div>
          <div className="resensa-mmd-fs-panel-actions">
            {selected.length > 0 && (
              <button
                type="button"
                className="resensa-mmd-fs-clear"
                onClick={handleClear}
              >
                {t("mmd.clear")}
              </button>
            )}
            <button
              type="button"
              className="resensa-mmd-fs-send"
              disabled={!canSend}
              onClick={handleSend}
              aria-label={t("mmd.send")}
              title={isBusy ? t("mmd.waitBusy") : t("mmd.send")}
            >
              <Send size={18} />
            </button>
          </div>
        </div>
      )}
    </div>
  );

  if (typeof document === "undefined") return overlay;
  return createPortal(overlay, document.body);
}

interface SourceModalProps {
  source: string;
  onClose: () => void;
}

function SourceModal({ source, onClose }: SourceModalProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard may be unavailable in some contexts; ignore.
    }
  };

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  const overlay = (
    <div
      className="resensa-mmd-source-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t("mmd.diagramSource")}
      onMouseDown={handleOverlayClick}
    >
      <div
        className="resensa-mmd-source-modal"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="resensa-mmd-source-header">
          <span>{t("mmd.diagramSource")}</span>
          <div className="resensa-mmd-source-actions">
            <button
              type="button"
              className="resensa-mmd-source-btn"
              onClick={handleCopy}
            >
              {copied ? t("mmd.copied") : t("mmd.copy")}
            </button>
            <button
              type="button"
              className="resensa-mmd-source-close"
              aria-label={t("mmd.close")}
              title={t("mmd.closeEsc")}
              onClick={onClose}
            >
              <X size={16} strokeWidth={1.8} />
            </button>
          </div>
        </div>
        <pre className="resensa-mmd-source-body">{source}</pre>
      </div>
    </div>
  );

  if (typeof document === "undefined") return overlay;
  return createPortal(overlay, document.body);
}
