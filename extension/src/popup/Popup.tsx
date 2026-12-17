import { useEffect, useState } from "react";
import { Check, ChevronDown, ExternalLink, Globe, RefreshCw } from "lucide-react";
import { DEFAULT_SERVER_URL, getServerUrl, setServerUrl } from "@shared/config";
import { api } from "@shared/api/client";
import { useI18n, type LanguagePref } from "@shared/i18n";
import type { ProgramStatus } from "@shared/api/types";

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, "") || DEFAULT_SERVER_URL;
}

export function Popup() {
  const { t, languagePref, setLanguagePref } = useI18n();
  const [url, setUrl] = useState(DEFAULT_SERVER_URL);
  const [saved, setSaved] = useState<string | null>(null);
  const [status, setStatus] = useState<ProgramStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setChecking(true);
    setError(null);
    try {
      const result = await api.getStatus();
      setStatus(result);
    } catch (err) {
      setStatus(null);
      setError(err instanceof Error ? err.message : t("errors.unreachable"));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    (async () => {
      const current = await getServerUrl();
      setUrl(current);
      await check();
    })();
  }, []);

  const save = async () => {
    await setServerUrl(url);
    const normalized = await getServerUrl();
    setUrl(normalized);
    setSaved(normalized);
    setTimeout(() => setSaved(null), 1800);
    await check();
  };

  const openSettings = () => {
    chrome.tabs.create({ url: `${normalizeUrl(url)}/` });
    window.close();
  };

  return (
    <div className="w-[340px] bg-background text-foreground p-5">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor="resensa-server-url"
          className="text-[11px] font-medium text-muted-foreground"
        >
          {t("popup.addressLabel")}
        </label>
        <span
          className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground"
          title={error ? t("popup.notRunningHint") : undefined}
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              checking
                ? "bg-zinc-500"
                : error || !status?.harnessAvailable
                ? "bg-red-500"
                : "bg-green-500"
            }`}
          />
          <span className="truncate">
            {checking
              ? t("popup.checking")
              : error
              ? t("popup.notRunning")
              : status?.harnessAvailable
              ? t("popup.harnessReady", {
                  name: status.harnessVersion || status.harnessPath,
                })
              : t("popup.harnessNotFound")}
          </span>
          {error && (
            <button
              type="button"
              onClick={() => void check()}
              title={t("popup.checkAgain")}
              aria-label={t("popup.checkAgain")}
              className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          )}
        </span>
      </div>
      <input
        id="resensa-server-url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        spellCheck={false}
        placeholder={DEFAULT_SERVER_URL}
        className="mt-1.5 w-full rounded-lg border border-border bg-secondary px-2.5 py-2 text-xs font-mono text-foreground outline-none focus:border-foreground/40"
      />

      <div className="mt-2.5 flex gap-2">
        <button
          onClick={save}
          className="flex-1 whitespace-nowrap rounded-lg bg-foreground px-3 py-2 text-xs font-semibold text-background hover:opacity-90 transition-opacity"
        >
          {saved ? (
            <span className="inline-flex items-center gap-1">
              <Check className="h-3 w-3" /> {t("popup.saved")}
            </span>
          ) : (
            t("popup.saveCheck")
          )}
        </button>
        <button
          onClick={openSettings}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary transition-colors"
        >
          <ExternalLink className="h-3 w-3" /> {t("popup.openSettings")}
        </button>
      </div>

      <p className="mt-3 text-[11px] text-muted-foreground leading-relaxed">
        {t("popup.hint")}
      </p>

      <div className="mt-3 flex justify-end border-t border-border pt-2">
        <div className="relative inline-flex">
          <Globe className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <select
            aria-label={t("popup.languageLabel")}
            value={languagePref}
            onChange={(e) => void setLanguagePref(e.target.value as LanguagePref)}
            className="h-7 w-auto appearance-none rounded-md bg-transparent pl-7 pr-6 text-xs text-muted-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:bg-secondary"
          >
            <option value="system">{t("popup.languageSystem")}</option>
            <option value="en">English</option>
            <option value="ru">Русский</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        </div>
      </div>
    </div>
  );
}
