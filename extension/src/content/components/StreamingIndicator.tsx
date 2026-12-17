import { type CSSProperties } from "react";
import { Loader2 } from "lucide-react";
import { useI18n } from "@shared/i18n";

interface StreamingIndicatorProps {
  isStreaming: boolean;
  hasTokens?: boolean;
}

const s = {
  container: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 0",
    marginTop: 6,
    marginBottom: 12,
  } as CSSProperties,
  text: {
    fontSize: 14,
    color: "light-dark(#52525b, #71717a)",
  } as CSSProperties,
  spin: {
    animation: "spin 1s linear infinite",
  } as CSSProperties,
};

export function StreamingIndicator({ isStreaming, hasTokens }: StreamingIndicatorProps) {
  const { t } = useI18n();
  if (!isStreaming || hasTokens) return null;
  return (
    <div style={s.container}>
      <Loader2 size={14} style={{ ...s.spin, color: "rgba(150,150,150,0.8)" }} strokeWidth={2} />
      <span style={s.text}>{t("chat.thinking")}</span>
    </div>
  );
}
