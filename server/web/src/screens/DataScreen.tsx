import { useTranslation } from "react-i18next";
import { api, errMessage } from "../api";
import type { ProgramStatus } from "../types";
import type { ConfirmRequest } from "../components/ConfirmDialog";
import { btnDanger } from "../utils";

interface DataScreenProps {
  status: ProgramStatus | null;
  notify: (message: string, error?: boolean) => void;
  confirm: (request: ConfirmRequest) => void;
}

function prettyPath(path: string): string {
  if (!path) return "";
  const posix = path.match(/^\/(?:Users|home)\/[^/]+\/(.*)$/);
  if (posix) return "~/" + posix[1];
  const win = path.match(/^[A-Za-z]:\\Users\\[^\\]+\\(.*)$/);
  if (win) return "~\\" + win[1];
  return path;
}

export function DataScreen({ status, notify, confirm }: DataScreenProps) {
  const { t } = useTranslation();
  const dataDir = prettyPath(status?.dataDir ?? "");

  const removeAll = () => {
    confirm({
      title: t("data.confirmTitle"),
      text: t("data.confirmText"),
      onConfirm: async () => {
        try {
          const res = await api.wipeSessions();
          notify(t("data.deleted", { count: res?.deleted ?? 0 }));
        } catch (err) {
          notify(errMessage(err), true);
        }
      },
    });
  };

  return (
    <section className="rounded-xl border border-red-900/60 bg-card px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-[280px]">
          <h2 className="text-base font-semibold">{t("data.deleteTitle")}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {t("data.deleteTextBefore")}{" "}
            {dataDir ? <code>{dataDir}</code> : t("data.deleteTextThisComputer")}
            {t("data.deleteTextAfter")}
          </p>
        </div>
        <button
          type="button"
          onClick={removeAll}
          className={btnDanger}
        >
          {t("data.deleteButton")}
        </button>
      </div>
    </section>
  );
}
