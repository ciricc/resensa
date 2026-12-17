import { useEffect, type CSSProperties } from "react";
import { AlertTriangle, Check, ChevronRight, Loader2 } from "lucide-react";
import type { ToolCallInfo } from "@shared/api/types";
import { useI18n } from "@shared/i18n";

const stylesCss = `
.resensa-tool-row > summary { list-style: none; }
.resensa-tool-row > summary::-webkit-details-marker { display: none; }
.resensa-tool-row > summary::marker { content: ""; }
.resensa-tool-row[open] > summary .resensa-tool-chevron { transform: rotate(90deg); }
.resensa-tool-row > summary:hover { background: light-dark(rgba(0,0,0,0.045), rgba(255,255,255,0.06)); }
`;

function injectToolStyles() {
  if (document.getElementById("resensa-tool-styles")) return;
  const el = document.createElement("style");
  el.id = "resensa-tool-styles";
  el.textContent = stylesCss;
  document.head.appendChild(el);
}

const s = {
  wrap: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    margin: "6px 0 8px",
  } as CSSProperties,
  row: {
    borderRadius: 7,
    border: "1px solid light-dark(#e5e5e5, #2a2a2a)",
    background: "transparent",
    overflow: "hidden",
  } as CSSProperties,
  summary: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "5px 7px",
    cursor: "pointer",
    fontSize: 12,
    color: "light-dark(#3f3f46, #d4d4d8)",
    minWidth: 0,
    userSelect: "none",
  } as CSSProperties,
  name: {
    fontWeight: 600,
    whiteSpace: "nowrap",
  } as CSSProperties,
  args: {
    color: "light-dark(#71717a, #a1a1aa)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    minWidth: 0,
    flex: 1,
  } as CSSProperties,
  duration: {
    marginLeft: "auto",
    color: "light-dark(#8a8a8a, #8a8a8a)",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: 11,
    whiteSpace: "nowrap",
    flexShrink: 0,
  } as CSSProperties,
  chevron: {
    color: "light-dark(#8a8a8a, #777)",
    transition: "transform 0.15s ease",
    flexShrink: 0,
  } as CSSProperties,
  details: {
    borderTop: "1px solid light-dark(#e5e5e5, #2a2a2a)",
    padding: "6px 8px 8px",
  } as CSSProperties,
  label: {
    fontSize: 11,
    color: "light-dark(#71717a, #8a8a8a)",
    marginBottom: 3,
  } as CSSProperties,
  pre: {
    margin: "0 0 6px",
    padding: "6px 8px",
    borderRadius: 5,
    background: "light-dark(#f4f4f5, #0f0f0f)",
    color: "light-dark(#27272a, #d4d4d8)",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: 11,
    lineHeight: 1.45,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    maxHeight: 180,
    overflowY: "auto",
  } as CSSProperties,
};

function toolDisplayName(name: string, t: (key: "tools.skillRead") => string): { title: string; full: string } {
  if (name === "skill_read") return { title: t("tools.skillRead"), full: name };
  if (name.startsWith("mcp__")) {
    const rest = name.slice(5);
    const idx = rest.indexOf("__");
    if (idx >= 0) {
      const server = rest.slice(0, idx);
      const tool = rest.slice(idx + 2);
      return { title: tool, full: `${server}: ${tool}` };
    }
  }
  return { title: name, full: name };
}

function formatArgsPreview(args?: string): string {
  if (!args) return "";
  try {
    const parsed = JSON.parse(args) as Record<string, unknown>;
    if (parsed && typeof parsed === "object") {
      const keys = Object.keys(parsed);
      for (const key of ["query", "path", "url", "text", "input"]) {
        const val = parsed[key];
        if (typeof val === "string" && val.trim()) return val.trim();
      }
      for (const key of keys) {
        const val = parsed[key];
        if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
          return `${key}: ${String(val)}`;
        }
      }
    }
  } catch {
    /* not json */
  }
  return args;
}

function formatArgsDetails(args: string): string {
  try {
    return JSON.stringify(JSON.parse(args), null, 2);
  } catch {
    return args;
  }
}

function formatDuration(ms?: number): string {
  if (ms === undefined || ms <= 0) return "";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function ToolRow({ tool }: { tool: ToolCallInfo }) {
  const { t } = useI18n();
  injectToolStyles();
  const running = tool.isError === undefined;
  const failed = tool.isError === true;
  const { title, full } = toolDisplayName(tool.name, t);
  const preview = formatArgsPreview(tool.args);
  const duration = formatDuration(tool.durationMs);
  const hasDetails = Boolean(tool.args) || Boolean(tool.result);

  const summary = (
    <summary style={s.summary} title={full}>
      {running ? (
        <Loader2 size={12} strokeWidth={2} style={{ animation: "spin 1s linear infinite", flexShrink: 0 }} />
      ) : failed ? (
        <AlertTriangle size={12} strokeWidth={2} style={{ color: "light-dark(#dc2626, #f87171)", flexShrink: 0 }} />
      ) : (
        <Check size={12} strokeWidth={2} style={{ color: "light-dark(#15803d, #4ade80)", flexShrink: 0 }} />
      )}
      <span style={s.name}>{title}</span>
      {preview && <span style={s.args}>{preview}</span>}
      {duration && <span style={s.duration}>{duration}</span>}
      {hasDetails && <ChevronRight size={12} style={s.chevron} className="resensa-tool-chevron" />}
    </summary>
  );

  if (!hasDetails) {
    return (
      <div style={{ ...s.row, padding: "5px 7px", display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "light-dark(#3f3f46, #d4d4d8)" }}>
        {running ? (
          <Loader2 size={12} strokeWidth={2} style={{ animation: "spin 1s linear infinite", flexShrink: 0 }} />
        ) : failed ? (
          <AlertTriangle size={12} strokeWidth={2} style={{ color: "light-dark(#dc2626, #f87171)", flexShrink: 0 }} />
        ) : (
          <Check size={12} strokeWidth={2} style={{ color: "light-dark(#15803d, #4ade80)", flexShrink: 0 }} />
        )}
          <span style={s.name}>{title}</span>
        {preview && <span style={s.args}>{preview}</span>}
        {duration && <span style={s.duration}>{duration}</span>}
      </div>
    );
  }

  return (
    <details className="resensa-tool-row" style={s.row}>
      {summary}
      <div style={s.details}>
        {tool.args && (
          <>
            <div style={s.label}>{t("tools.arguments")}</div>
            <pre style={s.pre}>{formatArgsDetails(tool.args)}</pre>
          </>
        )}
        {tool.result && (
          <>
            <div style={s.label}>{failed ? t("tools.error") : t("tools.result")}</div>
            <pre style={s.pre}>{tool.result}</pre>
          </>
        )}
      </div>
    </details>
  );
}

export function ToolCalls({ tools }: { tools?: ToolCallInfo[] }) {
  useEffect(() => {
    injectToolStyles();
  }, []);
  if (!tools || tools.length === 0) return null;
  return (
    <div style={s.wrap}>
      {tools.map((tool) => (
        <ToolRow key={tool.id} tool={tool} />
      ))}
    </div>
  );
}
