import { useEffect } from "react";
import { useTranslation } from "react-i18next";

export interface ConfirmRequest {
  title: string;
  text: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
}

interface ConfirmDialogProps {
  request: ConfirmRequest | null;
  onClose: () => void;
}

export function ConfirmDialog({ request, onClose }: ConfirmDialogProps) {
  const { t } = useTranslation();
  useEffect(() => {
    if (!request) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [request, onClose]);

  if (!request) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-sm rounded-xl border border-border bg-background p-5 shadow-2xl"
      >
        <h2 className="text-lg font-semibold">{request.title}</h2>
        <p className="mt-2 text-base leading-relaxed text-muted-foreground">
          {request.text}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-secondary px-4 py-2.5 text-base font-medium text-foreground transition-colors hover:border-zinc-600"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              void request.onConfirm();
            }}
            className="rounded-lg bg-red-500 px-4 py-2.5 text-base font-semibold text-white transition-colors hover:bg-red-600"
          >
            {request.confirmLabel ?? t("common.delete")}
          </button>
        </div>
      </div>
    </div>
  );
}
