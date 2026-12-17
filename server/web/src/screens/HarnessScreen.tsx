import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, errMessage } from "../api";
import type { AgentCapabilities, Model, ProgramSettings, ProgramStatus } from "../types";
import { Combobox, type ComboboxOption } from "../components/Combobox";
import { AgentGroup } from "../components/AgentGroup";
import { btnPrimary, cn, inputCls, labelCls } from "../utils";

interface HarnessScreenProps {
  settings: ProgramSettings;
  status: ProgramStatus;
  models: Model[];
  capabilities: AgentCapabilities;
  reload: () => Promise<void>;
  notify: (message: string, error?: boolean) => void;
}

const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((v) => set.has(v));
}

export function HarnessScreen({
  settings,
  status,
  models,
  capabilities,
  reload,
  notify,
}: HarnessScreenProps) {
  const { t } = useTranslation();
  const [model, setModel] = useState(settings.model);
  const [thinking, setThinking] = useState(settings.thinking);
  const [harnessPath, setHarnessPath] = useState(settings.harnessPath);
  const [skills, setSkills] = useState<string[]>(settings.skills ?? []);
  const [mcpServers, setMcpServers] = useState<string[]>(settings.mcpServers ?? []);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setModel(settings.model);
    setThinking(settings.thinking);
    setHarnessPath(settings.harnessPath);
    setSkills(settings.skills ?? []);
    setMcpServers(settings.mcpServers ?? []);
  }, [settings.model, settings.thinking, settings.harnessPath, settings.skills, settings.mcpServers]);

  const dirty =
    model.trim() !== settings.model ||
    thinking !== settings.thinking ||
    harnessPath.trim() !== settings.harnessPath ||
    !sameSet(skills, settings.skills ?? []) ||
    !sameSet(mcpServers, settings.mcpServers ?? []);
  const modelOptions = useMemo<ComboboxOption[]>(() => {
    const options: ComboboxOption[] = [
      { value: "", label: t("harness.default"), sublabel: t("harness.modelDefaultSub") },
    ];
    const known = models.some((m) => m.id === model);
    if (model && !known) {
      options.push({ value: model, label: model, sublabel: t("harness.savedValue") });
    }
    for (const m of models) {
      options.push({ value: m.id, label: m.id, sublabel: m.provider });
    }
    return options;
  }, [models, model, t]);

  const thinkingOptions = useMemo<ComboboxOption[]>(
    () => [
      { value: "", label: t("harness.default"), sublabel: t("harness.thinkingDefaultSub") },
      ...THINKING_LEVELS.map((level) => ({ value: level, label: level })),
    ],
    [t]
  );

  const save = async () => {
    setSaving(true);
    try {
      await api.updateSettings({
        model: model.trim(),
        thinking,
        harnessPath: harnessPath.trim() || "pi",
        skills,
        mcpServers,
      });
      await reload();
      notify(t("harness.saved"));
    } catch (err) {
      notify(errMessage(err), true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && !saving) void save();
        }}
        className="rounded-xl border border-border bg-card p-5"
      >
        <div>
          <span className={labelCls}>{t("harness.modelLabel")}</span>
          <Combobox
            id="model-trigger"
            className="mt-1.5"
            options={modelOptions}
            value={model}
            onChange={setModel}
            placeholder={t("harness.chooseModel")}
            searchPlaceholder={t("harness.searchModels")}
            emptyText={t("harness.noModels")}
            disabled={!status.harnessAvailable}
          />
          {!status.harnessAvailable && (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {t("harness.modelHintDisabled")}
            </p>
          )}
        </div>

        <div className="mt-6">
          <span className={labelCls}>{t("harness.thinkingLabel")}</span>
          <Combobox
            id="thinking-trigger"
            className="mt-1.5"
            options={thinkingOptions}
            value={thinking}
            onChange={setThinking}
            placeholder={t("harness.default")}
            searchPlaceholder={t("harness.searchLevels")}
            emptyText={t("harness.noLevels")}
            disabled={!status.harnessAvailable}
          />
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t("harness.thinkingHint")}
          </p>
        </div>

        <div className="mt-6">
          <div className="flex items-center justify-between gap-3">
            <label className={labelCls} htmlFor="harness-path">
              {t("harness.commandLabel")}
            </label>
            <span className="flex items-center gap-1.5 text-sm">
              <span
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  status.harnessAvailable ? "bg-green-500" : "bg-red-500"
                )}
              />
              <span className="text-muted-foreground">
                {status.harnessAvailable ? (
                  <>
                    {t("harness.found")} <span className="text-foreground">{status.harnessPath}</span>
                    {status.harnessVersion ? ` (${status.harnessVersion})` : ""}
                  </>
                ) : (
                  <>
                    {t("harness.notFound")} <span className="text-foreground">{status.harnessPath}</span>
                  </>
                )}
              </span>
            </span>
          </div>
          <input
            id="harness-path"
            className={cn(inputCls, "mt-1.5")}
            value={harnessPath}
            onChange={(e) => setHarnessPath(e.target.value)}
            placeholder="pi"
            spellCheck={false}
            autoComplete="off"
          />
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t("harness.commandHintBefore")}{" "}
            <a
              href="https://pi.dev"
              target="_blank"
              rel="noreferrer"
              className="text-blue-400 underline underline-offset-2 hover:text-blue-300"
            >
              pi
            </a>
            .
          </p>
        </div>

        <AgentGroup
          capabilities={capabilities}
          skills={skills}
          setSkills={setSkills}
          mcpServers={mcpServers}
          setMcpServers={setMcpServers}
        />

        <div className="mt-5 flex items-center justify-end">
          <button type="submit" className={btnPrimary} disabled={!dirty || saving}>
            {t("harness.save")}
          </button>
        </div>
      </form>
    </div>
  );
}
