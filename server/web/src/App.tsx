import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Database, Globe, SlidersHorizontal, Terminal } from "lucide-react";
import { api, errMessage } from "./api";
import type { AgentCapabilities, Model, Preset, ProgramSettings, ProgramStatus } from "./types";
import { PresetsScreen } from "./screens/PresetsScreen";
import { HarnessScreen } from "./screens/HarnessScreen";
import { DataScreen } from "./screens/DataScreen";
import { ConfirmDialog, type ConfirmRequest } from "./components/ConfirmDialog";
import { Combobox } from "./components/Combobox";
import i18n, { applyDocumentLang, resolveLocale } from "./i18n";
import { cn } from "./utils";

type Tab = "presets" | "harness" | "data";
const TABS: Tab[] = ["presets", "harness", "data"];
function tabFromHash(): Tab {
  const h = window.location.hash.replace(/^#/, "");
  return (TABS as string[]).includes(h) ? (h as Tab) : "presets";
}

const NAV: { id: Tab; labelKey: "app.navPresets" | "app.navHarness" | "app.navData"; icon: typeof SlidersHorizontal }[] = [
  { id: "presets", labelKey: "app.navPresets", icon: SlidersHorizontal },
  { id: "harness", labelKey: "app.navHarness", icon: Terminal },
  { id: "data", labelKey: "app.navData", icon: Database },
];

export function App() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [settings, setSettings] = useState<ProgramSettings | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [defaultPresetId, setDefaultPresetId] = useState("");
  const [status, setStatus] = useState<ProgramStatus | null>(null);
  const [models, setModels] = useState<Model[]>([]);
  const [capabilities, setCapabilities] = useState<AgentCapabilities>({ skills: [], mcpServers: [] });
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const notify = useCallback((message: string, error = false) => {
    setToast({ message, error });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const reload = useCallback(async () => {
    const [settingsRes, presetsRes, statusRes, capabilitiesRes] = await Promise.all([
      api.getSettings(),
      api.getPresets(),
      api.getStatus(),
      api.getCapabilities().catch(() => ({ skills: [], mcpServers: [] })),
    ]);
    setSettings(settingsRes);
    setPresets(presetsRes.presets ?? []);
    setDefaultPresetId(presetsRes.defaultPresetId ?? "");
    setStatus(statusRes);
    setCapabilities(capabilitiesRes);
    api
      .getModels()
      .then((res) => setModels(res.models ?? []))
      .catch(() => setModels([]));
  }, []);

  useEffect(() => {
    void reload().catch((err) => notify(errMessage(err), true));
  }, [reload, notify]);

  const uiLanguage = settings?.uiLanguage ?? "";
  useEffect(() => {
    if (!settings) return;
    const lng = resolveLocale(settings.uiLanguage);
    if (i18n.language !== lng) void i18n.changeLanguage(lng);
    applyDocumentLang(lng);
  }, [settings]);

  const changeLanguage = async (value: string) => {
    const prev = uiLanguage;
    const lng = resolveLocale(value);
    void i18n.changeLanguage(lng);
    applyDocumentLang(lng);
    setSettings((s) => (s ? { ...s, uiLanguage: value } : s));
    try {
      await api.updateSettings({ uiLanguage: value });
    } catch (err) {
      setSettings((s) => (s ? { ...s, uiLanguage: prev } : s));
      const prevLng = resolveLocale(prev);
      void i18n.changeLanguage(prevLng);
      applyDocumentLang(prevLng);
      notify(errMessage(err), true);
    }
  };

  const languageOptions = [
    { value: "", label: t("language.system") },
    { value: "en", label: "English" },
    { value: "ru", label: "Русский" },
  ];

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = (next: Tab) => {
    window.location.hash = next;
    setTab(next);
  };

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex w-full max-w-[920px] items-center gap-2.5 px-6 pb-3 pt-7">
        <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg" />
        <span className="text-lg font-semibold tracking-tight">Resensa</span>
      </header>

      <div className="mx-auto grid w-full max-w-[920px] grid-cols-1 gap-6 px-6 pb-16 pt-2 md:grid-cols-[180px_minmax(0,1fr)] md:gap-10">
        <nav className="flex h-fit flex-row gap-1 rounded-xl border border-border bg-card p-1.5 md:sticky md:top-6 md:flex-col">
          {NAV.map(({ id, labelKey, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => go(id)}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-base font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-zinc-600",
                tab === id
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {t(labelKey)}
            </button>
          ))}
          <div className="mt-2 border-t border-border pt-2">
            <Combobox
              id="language-trigger"
              variant="ghost"
              leading={<Globe className="h-4 w-4 shrink-0" />}
              ariaLabel={t("app.language")}
              options={languageOptions}
              value={uiLanguage}
              onChange={(value) => void changeLanguage(value)}
              placeholder={t("language.system")}
              searchPlaceholder={t("common.search")}
              emptyText={t("common.nothing")}
            />
          </div>
        </nav>

        <main className="min-w-0">
          {settings === null ? (
            <p className="text-base text-muted-foreground">{t("app.loading")}</p>
          ) : tab === "presets" ? (
            <PresetsScreen
              presets={presets}
              defaultPresetId={defaultPresetId}
              reload={reload}
              notify={notify}
              confirm={setConfirm}
            />
          ) : tab === "harness" && status ? (
            <HarnessScreen
              settings={settings}
              status={status}
              models={models}
              capabilities={capabilities}
              reload={reload}
              notify={notify}
            />
          ) : tab === "data" ? (
            <DataScreen status={status} notify={notify} confirm={setConfirm} />
          ) : null}
        </main>
      </div>

      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />

      {toast && (
        <div
          className={cn(
            "fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2.5 text-base font-medium shadow-xl",
            toast.error ? "bg-red-500 text-white" : "bg-primary text-primary-foreground"
          )}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
