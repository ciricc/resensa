import { memo, useMemo, type CSSProperties } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { MermaidDiagram } from "./MermaidDiagram";
import { TableBlock } from "./TableBlock";
import { useI18n } from "@shared/i18n";

const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []).filter((t) => t !== "img"), "time"],
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), "className"],
    span: [...(defaultSchema.attributes?.span ?? []), "className"],
    th: [...(defaultSchema.attributes?.th ?? []), ["style", "text-align"]],
    td: [...(defaultSchema.attributes?.td ?? []), ["style", "text-align"]],
    time: ["dataTime"],
  },
};

const SKELETON_CYCLE_MS = 1600;
function MermaidStreamingPlaceholder() {
  const { t } = useI18n();
  const phase = -(Date.now() % SKELETON_CYCLE_MS);
  const delay = `${phase}ms`;
  return (
    <div
      style={{
        position: "relative",
        margin: "10px 0",
        height: 180,
        borderRadius: 10,
        background: "light-dark(#fafafa, #141414)",
        border: "1px solid light-dark(#e5e5e5, #2a2a2a)",
        overflow: "hidden",
      }}
    >
      <div
        className="resensa-mmd-skeleton"
        aria-hidden="true"
        style={{ animationDelay: delay }}
      />
      <div
        className="resensa-mmd-placeholder"
        style={{ animationDelay: delay }}
      >
        {t("mmd.preview")}
      </div>
    </div>
  );
}

const timecodePopoverCss = `
.resensa-timecode-badge:hover {
  background: light-dark(rgba(59,130,246,0.15), rgba(147,197,253,0.2)) !important;
  color: light-dark(#2563eb, #93c5fd) !important;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.resensa-chat-card ol {
  list-style: decimal outside !important;
  padding-left: 24px !important;
}
.resensa-chat-card ul {
  list-style: disc outside !important;
  padding-left: 24px !important;
}
.resensa-chat-card li {
  display: list-item !important;
}
.resensa-chat-card li::marker {
  color: light-dark(#525252, #a1a1aa);
}
`;

function injectTimecodeStyles() {
  const existing = document.getElementById("resensa-timecode-styles");
  if (existing) {
    existing.textContent = timecodePopoverCss;
    return;
  }
  const el = document.createElement("style");
  el.id = "resensa-timecode-styles";
  el.textContent = timecodePopoverCss;
  document.head.appendChild(el);
}

interface MarkdownRendererProps {
  markdown: string;
  onTimestampClick?: (seconds: number) => void;
  isStreaming?: boolean;
  onMermaidSubmit?: (topics: string[]) => void;
  onMermaidCarryOver?: (topics: string[]) => void;
  buildMermaidPreview?: (topics: string[]) => string;
  isMermaidBusy?: boolean;
}

function extractText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (typeof node === "object" && node && "props" in node) {
    const props = (node as { props?: { children?: unknown } }).props;
    if (props) return extractText(props.children);
  }
  return "";
}

interface PreprocessResult {
  text: string;
  hasOpenFence: boolean;
}

type Segment =
  | { kind: "text"; content: string }
  | { kind: "mermaid"; source: string; closed: boolean };

const MERMAID_FENCE_RE = /```mermaid\s*\n([\s\S]*?)(?:```|$)/g;

function splitIntoSegments(markdown: string): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;
  MERMAID_FENCE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MERMAID_FENCE_RE.exec(markdown)) !== null) {
    if (match.index > cursor) {
      segments.push({ kind: "text", content: markdown.slice(cursor, match.index) });
    }
    const inner = match[1] ?? "";
    const matchedText = match[0];
    const closed = matchedText.endsWith("```");
    segments.push({
      kind: "mermaid",
      source: inner.replace(/\n$/, ""),
      closed,
    });
    cursor = match.index + matchedText.length;
  }
  if (cursor < markdown.length) {
    segments.push({ kind: "text", content: markdown.slice(cursor) });
  }
  if (segments.length === 0) {
    segments.push({ kind: "text", content: markdown });
  }
  return segments;
}

function hashStr(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function preprocessMarkdown(markdown: string): PreprocessResult {
  // {{ts:MM:SS}} or {{ts:H:MM:SS}} -> <time data-time="..."></time>
  let result = markdown.replace(
    /\{\{ts:\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*\}\}/g,
    (_match, value) => `<time data-time="${value}"></time>`
  );

  const fenceCount = (result.match(/^```/gm) ?? []).length;
  const hasOpenFence = fenceCount % 2 === 1;
  if (hasOpenFence) {
    result = result + (result.endsWith("\n") ? "```" : "\n```");
  }

  const parts = result.split(/(```[\s\S]*?```)/g);
  result = parts
    .map((part, i) => {
      if (i % 2 === 1) return part;
      let out = part.replace(
        /([^\n])\n(?!\n|\s*([-*+]\s|\d+[.)]\s))/g,
        "$1\n\n"
      );
      out = out.replace(/(\|[^\n]*)\n\n(?=\s*\|)/g, "$1\n");
      return out;
    })
    .join("");
  return { text: result, hasOpenFence };
}

function parseTimestamp(value: string): number | null {
  const parts = value.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function formatTimestamp(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m}:${s.toString().padStart(2, "0")}`;
}

const badgeStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: 22,
  height: 22,
  padding: "0 7px",
  fontSize: 11,
  fontWeight: 700,
  borderRadius: 11,
  background: "light-dark(rgba(0,0,0,0.08), rgba(255,255,255,0.12))",
  color: "light-dark(#3b82f6, #93c5fd)",
  cursor: "pointer",
  border: "none",
  fontFamily: "monospace",
  lineHeight: 1,
  verticalAlign: "baseline",
  transition: "background 0.15s, color 0.15s",
};

function MarkdownRendererImpl({
  markdown,
  onTimestampClick,
  isStreaming = false,
  onMermaidSubmit,
  onMermaidCarryOver,
  buildMermaidPreview,
  isMermaidBusy,
}: MarkdownRendererProps) {
  injectTimecodeStyles();
  const { t, locale } = useI18n();

  const { text: processedMarkdown, hasOpenFence } = useMemo(
    () => preprocessMarkdown(markdown),
    [markdown]
  );
  const segments = useMemo(() => splitIntoSegments(processedMarkdown), [processedMarkdown]);

  const components = useMemo<Components>(
    () => ({
      time: ({ node }) => {
        const value = (node?.properties?.dataTime as string) ?? "";
        const seconds = parseTimestamp(value);
        if (seconds === null) return null;
        const ts = formatTimestamp(seconds);
        return (
          <button
            className="resensa-timecode-badge"
            title={t("mmd.jumpTo", { time: ts })}
            style={badgeStyle}
            onClick={(e) => {
              e.preventDefault();
              onTimestampClick?.(seconds);
            }}
          >
            {ts}
          </button>
        );
      },

      a: ({ href, children, ...props }) => (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          style={{ color: "light-dark(#2563eb, #60a5fa)", textDecoration: "underline" }}
          {...props}
        >
          {children}
        </a>
      ),

      ul: ({ children, ref: _ref, ...props }) => (
        <ol style={{ margin: "8px 0", paddingLeft: 24, listStylePosition: "outside", listStyleType: "decimal" }} {...props}>
          {children}
        </ol>
      ),

      ol: ({ children, ...props }) => (
        <ol style={{ margin: "8px 0", paddingLeft: 24, listStylePosition: "outside", listStyleType: "decimal" }} {...props}>
          {children}
        </ol>
      ),

      li: ({ children, ...props }) => (
        <li style={{ margin: "4px 0", lineHeight: 1.6 }} {...props}>
          {children}
        </li>
      ),

      p: ({ children, ...props }) => (
        <p style={{ margin: "10px 0", lineHeight: 1.65 }} {...props}>
          {children}
        </p>
      ),

      h1: ({ children, ...props }) => (
        <h1 style={{ margin: "20px 0 10px 0", fontSize: 18, fontWeight: 700, color: "light-dark(#0f0f0f, #f1f1f1)" }} {...props}>
          {children}
        </h1>
      ),

      h2: ({ children, ...props }) => (
        <h2 style={{ margin: "18px 0 8px 0", fontSize: 16, fontWeight: 700, color: "light-dark(#0f0f0f, #f1f1f1)" }} {...props}>
          {children}
        </h2>
      ),

      h3: ({ children, ...props }) => (
        <h3 style={{ margin: "14px 0 6px 0", fontSize: 14, fontWeight: 700, color: "light-dark(#1a1a1a, #e4e4e7)" }} {...props}>
          {children}
        </h3>
      ),

      table: ({ children, ...props }) => (
        <TableBlock>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 13,
              border: "1px solid light-dark(#e5e5e5, #2a2a2a)",
              borderRadius: 8,
              overflow: "hidden",
            }}
            {...props}
          >
            {children}
          </table>
        </TableBlock>
      ),

      thead: ({ children, ...props }) => (
        <thead
          style={{
            background: "light-dark(rgba(0,0,0,0.04), rgba(255,255,255,0.05))",
          }}
          {...props}
        >
          {children}
        </thead>
      ),

      tbody: ({ children, ...props }) => <tbody {...props}>{children}</tbody>,

      tr: ({ children, ...props }) => (
        <tr style={{ borderBottom: "1px solid light-dark(#e5e5e5, #2a2a2a)" }} {...props}>
          {children}
        </tr>
      ),

      th: ({ children, style, ...props }) => (
        <th
          style={{
            padding: "8px 10px",
            textAlign: (style?.textAlign as CSSProperties["textAlign"]) ?? "left",
            fontWeight: 600,
            color: "light-dark(#0f0f0f, #f1f1f1)",
            verticalAlign: "top",
            lineHeight: 1.4,
          }}
          {...props}
        >
          {children}
        </th>
      ),

      td: ({ children, style, ...props }) => (
        <td
          style={{
            padding: "8px 10px",
            textAlign: (style?.textAlign as CSSProperties["textAlign"]) ?? "left",
            color: "light-dark(#27272a, #d4d4d8)",
            verticalAlign: "top",
            lineHeight: 1.5,
          }}
          {...props}
        >
          {children}
        </td>
      ),

      code: ({ className, children, node, ...props }) => {
        const nodeClass = (() => {
          const cls = (node as { properties?: { className?: unknown } } | undefined)
            ?.properties?.className;
          if (typeof cls === "string") return cls;
          if (Array.isArray(cls)) return cls.join(" ");
          return "";
        })();
        const fullClass = [className, nodeClass].filter(Boolean).join(" ");
        const isMermaidLang = /\blanguage-mermaid\b/.test(fullClass);
        const text = extractText(children);
        const looksLikeMermaid =
          /^\s*(mindmap|flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|gantt|pie|erDiagram|journey|gitGraph|requirementDiagram|C4Context|timeline|quadrantChart|sankey-beta|xychart-beta|block-beta)\b/.test(
            text
          );
        const isMermaidBlock =
          (isMermaidLang || looksLikeMermaid) && text.includes("\n");

        if (isMermaidBlock) {
          const source = text.replace(/\n$/, "");
          if (isStreaming && hasOpenFence) {
            return <MermaidStreamingPlaceholder />;
          }
          return (
            <MermaidDiagram
              key={source}
              source={source}
              onSubmitTopics={onMermaidSubmit}
              onCarryOverTopics={onMermaidCarryOver}
              buildPreview={buildMermaidPreview}
              isBusy={isMermaidBusy}
              locale={locale}
            />
          );
        }

        return (
          <code
            className={fullClass || undefined}
            style={{
              padding: "1px 4px",
              borderRadius: 4,
              background: "light-dark(#f2f2f2, #27272a)",
              fontSize: 12,
              fontFamily: "monospace",
            }}
            {...props}
          >
            {children}
          </code>
        );
      },

      pre: ({ children, ...props }) => {
        const child = Array.isArray(children) ? children[0] : children;
        const childType =
          child && typeof child === "object" && "type" in child
            ? (child as { type?: unknown }).type
            : null;
        if (childType === MermaidDiagram || childType === MermaidStreamingPlaceholder) {
          return <>{children}</>;
        }
        return <pre {...props}>{children}</pre>;
      },
    }),
    [
      onTimestampClick,
      isStreaming,
      hasOpenFence,
      onMermaidSubmit,
      onMermaidCarryOver,
      buildMermaidPreview,
      isMermaidBusy,
      t,
      locale,
    ]
  );

  return (
    <div style={{ overflowWrap: "break-word", minWidth: 0 }}>
      {segments.map((seg, i) => {
        if (seg.kind === "mermaid") {
          const isLast = i === segments.length - 1;
          if (!seg.closed || (isStreaming && hasOpenFence && isLast)) {
            return <MermaidStreamingPlaceholder key={`mmd-pending-${i}`} />;
          }
          return (
            <MermaidDiagram
              key={`mmd-${hashStr(seg.source)}`}
              source={seg.source}
              onSubmitTopics={onMermaidSubmit}
              onCarryOverTopics={onMermaidCarryOver}
              buildPreview={buildMermaidPreview}
              isBusy={isMermaidBusy}
              locale={locale}
            />
          );
        }
        return (
          <ReactMarkdown
            key={`md-${i}-${hashStr(seg.content)}`}
            remarkPlugins={[remarkGfm, remarkMath]}
            rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema], rehypeKatex]}
            components={components}
          >
            {seg.content}
          </ReactMarkdown>
        );
      })}
    </div>
  );
}

export const MarkdownRenderer = memo(
  MarkdownRendererImpl,
  (prev, next) =>
    prev.markdown === next.markdown &&
    prev.isStreaming === next.isStreaming &&
    prev.onTimestampClick === next.onTimestampClick &&
    prev.onMermaidSubmit === next.onMermaidSubmit &&
    prev.onMermaidCarryOver === next.onMermaidCarryOver &&
    prev.buildMermaidPreview === next.buildMermaidPreview &&
    prev.isMermaidBusy === next.isMermaidBusy
);
