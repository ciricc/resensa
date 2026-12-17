import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { Maximize2, X } from "lucide-react";
import { useI18n } from "@shared/i18n";

// Persisted "is modal open" state keyed by a stable id derived from the
// table's <thead>. Survives remounts caused by react-markdown rebuilding the
// component tree on every streamed token, so a modal opened on a streaming
// table doesn't snap shut when the next token arrives.
const openStateById = new Map<string, boolean>();
const openSubscribers = new Map<string, Set<() => void>>();
function setOpenForId(id: string, open: boolean) {
  if (open) openStateById.set(id, true);
  else openStateById.delete(id);
  openSubscribers.get(id)?.forEach((fn) => fn());
}
function subscribeOpen(id: string, fn: () => void): () => void {
  let set = openSubscribers.get(id);
  if (!set) {
    set = new Set();
    openSubscribers.set(id, set);
  }
  set.add(fn);
  return () => {
    set!.delete(fn);
    if (set!.size === 0) openSubscribers.delete(id);
  };
}

function hashStr(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function extractText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join(" ");
  if (typeof node === "object" && node && "props" in node) {
    const props = (node as { props?: { children?: unknown } }).props;
    if (props) return extractText(props.children);
  }
  return "";
}

// Walk a React children tree to find the first thead element and return its
// text content. Used to build a stable id for a table while it streams (rows
// get appended after the header is already finalized).
function findTheadText(node: unknown): string | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const t = findTheadText(child);
      if (t) return t;
    }
    return null;
  }
  if ("type" in node) {
    const el = node as {
      type?: unknown;
      props?: { children?: unknown };
    };
    if (el.type === "thead") return extractText(el.props?.children).trim();
    if (el.props?.children) return findTheadText(el.props.children);
  }
  return null;
}

let untitledCounter = 0;

const css = `
@keyframes resensa-tbl-fade-in {
  from { opacity: 0; }
  to   { opacity: 1; }
}
.resensa-tbl-wrap {
  position: relative;
  margin: 10px 0;
}
.resensa-tbl-expand {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  border: 1px solid light-dark(#d4d4d4, #303030);
  background: light-dark(rgba(255,255,255,0.9), rgba(20,20,20,0.85));
  color: light-dark(#52525b, #a1a1aa);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  z-index: 2;
  padding: 0;
  opacity: 0;
}
.resensa-tbl-wrap:hover .resensa-tbl-expand,
.resensa-tbl-expand:focus-visible {
  opacity: 1;
}
.resensa-tbl-expand:hover {
  background: light-dark(#ffffff, rgba(255,255,255,0.08));
  color: light-dark(#18181b, #e4e4e7);
  border-color: light-dark(#a1a1aa, #404040);
}
.resensa-tbl-modal-overlay {
  position: fixed;
  inset: 0;
  background: light-dark(rgba(15,15,20,0.4), rgba(0,0,0,0.6));
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
  z-index: 2147483647;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  box-sizing: border-box;
  animation: resensa-tbl-fade-in 0.15s ease;
  color-scheme: light dark;
}
.resensa-tbl-modal {
  width: min(95vw, 1280px);
  max-height: calc(100vh - 32px);
  background: light-dark(#f8f8f8, #121212);
  color: light-dark(#0f0f0f, #f1f1f1);
  border: 1px solid light-dark(#d4d4d4, #303030);
  border-radius: 12px;
  box-shadow: 0 20px 60px rgba(0,0,0,0.45);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.resensa-tbl-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid light-dark(#d4d4d4, #303030);
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}
.resensa-tbl-modal-close {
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
.resensa-tbl-modal-close:hover {
  background: light-dark(rgba(0,0,0,0.05), rgba(255,255,255,0.07));
  color: light-dark(#0f0f0f, #f1f1f1);
}
.resensa-tbl-modal-body {
  padding: 12px 14px;
  overflow: auto;
  background: light-dark(#ffffff, #0d0d0d);
  flex: 1;
  min-height: 0;
}
`;

function injectStyles() {
  if (typeof document === "undefined") return;
  const id = "resensa-table-block-styles";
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

interface Props {
  children: ReactNode;
}

export function TableBlock({ children }: Props) {
  const { t } = useI18n();
  injectStyles();

  // Compute a stable id for this table. We use the <thead> text — it appears
  // first in the stream and doesn't change as more rows arrive. If we can't
  // find a thead yet (still being typed), fall back to a per-mount counter,
  // which is fine because the modal can only be opened after the user
  // expanded a rendered table (so a thead already exists by then).
  const fallbackIdRef = useRef<string | null>(null);
  if (!fallbackIdRef.current) {
    untitledCounter += 1;
    fallbackIdRef.current = `untitled-${untitledCounter}`;
  }
  const tableId = useMemo(() => {
    const head = findTheadText(children);
    if (head && head.length > 0) return `t-${hashStr(head)}`;
    return fallbackIdRef.current!;
  }, [children]);

  // Subscribe to module-level open state so any TableBlock instance for the
  // same id reflects the persisted value across remounts.
  const [, force] = useState(0);
  useEffect(() => {
    return subscribeOpen(tableId, () => force((n) => n + 1));
  }, [tableId]);
  const open = openStateById.get(tableId) === true;

  const inlineWrap: CSSProperties = {
    overflowX: "auto",
  };

  return (
    <>
      <div className="resensa-tbl-wrap">
        <button
          type="button"
          className="resensa-tbl-expand"
          aria-label={t("table.expandAria")}
          title={t("table.expand")}
          onClick={() => setOpenForId(tableId, true)}
        >
          <Maximize2 size={14} strokeWidth={1.8} />
        </button>
        <div style={inlineWrap}>{children}</div>
      </div>
      {open && (
        <TableModal onClose={() => setOpenForId(tableId, false)}>
          {children}
        </TableModal>
      )}
    </>
  );
}

interface ModalProps {
  children: ReactNode;
  onClose: () => void;
}

function TableModal({ children, onClose }: ModalProps) {
  const { t } = useI18n();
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

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  // Close the modal when the user clicks a timecode badge inside a cell —
  // they want to jump to that point in the video, so the modal must get out
  // of the way.
  const handleBodyClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".resensa-timecode-badge")) {
      onClose();
    }
  };

  const overlay = (
    <div
      className="resensa-tbl-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t("table.title")}
      onMouseDown={handleOverlayClick}
    >
      <div
        className="resensa-tbl-modal"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="resensa-tbl-modal-header">
          <span>{t("table.title")}</span>
          <button
            type="button"
            className="resensa-tbl-modal-close"
            aria-label={t("table.close")}
            title={t("table.closeEsc")}
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        <div className="resensa-tbl-modal-body" onClick={handleBodyClick}>
          {children}
        </div>
      </div>
    </div>
  );

  if (typeof document === "undefined") return overlay;
  return createPortal(overlay, document.body);
}
