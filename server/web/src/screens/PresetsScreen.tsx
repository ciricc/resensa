import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Star, Trash2 } from "lucide-react";
import { api, errMessage } from "../api";
import type { Preset } from "../types";
import { Combobox } from "../components/Combobox";
import type { ConfirmRequest } from "../components/ConfirmDialog";
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  cn,
  inputCls,
  labelCls,
} from "../utils";

export const MAX_PRESETS = 10;


interface Draft {
  name: string;
  prompt: string;
}

function draftFrom(p: Preset | null | undefined): Draft {
  return { name: p?.name ?? "", prompt: p?.prompt ?? "" };
}

interface PresetsScreenProps {
  presets: Preset[];
  defaultPresetId: string;
  reload: () => Promise<void>;
  notify: (message: string, error?: boolean) => void;
  confirm: (request: ConfirmRequest) => void;
}

export function PresetsScreen({
  presets,
  defaultPresetId,
  reload,
  notify,
  confirm,
}: PresetsScreenProps) {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState<string>(
    defaultPresetId || presets[0]?.id || ""
  );
  const [isNew, setIsNew] = useState(false);
  const [draft, setDraft] = useState<Draft>(() =>
    draftFrom(presets.find((p) => p.id === (defaultPresetId || presets[0]?.id)))
  );
  const [saving, setSaving] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const current = presets.find((p) => p.id === selectedId) ?? null;
  const atLimit = presets.length >= MAX_PRESETS;

  // Keep the selection valid when presets are added/removed elsewhere.
  useEffect(() => {
    if (isNew) return;
    if (!current) {
      const fallback = presets.find((p) => p.id === defaultPresetId) ?? presets[0] ?? null;
      if (fallback) {
        setSelectedId(fallback.id);
        setDraft(draftFrom(fallback));
      }
    }
  }, [presets, current, isNew, defaultPresetId]);

  // Load the selected preset into the editor (not while editing a new draft).
  useEffect(() => {
    if (isNew || !current) return;
    setDraft(draftFrom(current));
  }, [current, isNew]);

  const dirty = useMemo(() => {
    if (isNew) return draft.name.trim() !== "" || draft.prompt.trim() !== "";
    if (!current) return false;
    return draft.name !== current.name || draft.prompt !== current.prompt;
  }, [draft, current, isNew]);

  const selectPreset = (id: string) => {
    setIsNew(false);
    setSelectedId(id);
  };

  const startNew = () => {
    if (atLimit) return;
    setIsNew(true);
    setDraft({ name: "", prompt: "" });
  };

  const insertToken = (token: string) => {
    const ta = promptRef.current;
    const start = ta?.selectionStart ?? draft.prompt.length;
    const end = ta?.selectionEnd ?? draft.prompt.length;
    setDraft({
      ...draft,
      prompt: draft.prompt.slice(0, start) + token + draft.prompt.slice(end),
    });
    window.requestAnimationFrame(() => {
      if (!ta) return;
      ta.focus();
      ta.selectionStart = ta.selectionEnd = start + token.length;
    });
  };

  const save = async () => {
    const body = {
      name: draft.name.trim(),
      prompt: draft.prompt,
    };
    if (!body.name || !body.prompt.trim()) {
      notify(t("presets.required"), true);
      return;
    }
    setSaving(true);
    try {
      if (isNew) {
        const created = await api.createPreset(body);
        await reload();
        setIsNew(false);
        setSelectedId(created.id);
      } else if (current) {
        await api.updatePreset(current.id, body);
        await reload();
      }
      notify(t("presets.saved"));
    } catch (err) {
      notify(errMessage(err), true);
    } finally {
      setSaving(false);
    }
  };

  const makeDefault = async () => {
    if (!current || isNew || current.id === defaultPresetId) return;
    try {
      await api.updateSettings({ defaultPresetId: current.id });
      await reload();
      notify(t("presets.defaultUpdated"));
    } catch (err) {
      notify(errMessage(err), true);
    }
  };

  const remove = () => {
    if (!current || isNew) return;
    confirm({
      title: t("presets.deleteTitle"),
      text: t("presets.deleteText", { name: current.name }),
      onConfirm: async () => {
        try {
          await api.deletePreset(current.id);
          setSelectedId("");
          setIsNew(false);
          await reload();
          notify(t("presets.deleted"));
        } catch (err) {
          notify(errMessage(err), true);
        }
      },
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && !saving) void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && !saving) void save();
        }}
        className="space-y-5 rounded-xl border border-border bg-card p-5"
      >
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[220px] max-w-[340px] flex-1">
            <span className={cn(labelCls, "mb-1.5 block")}>{t("presets.label")}</span>
            <Combobox
              options={presets.map((p) => ({
                value: p.id,
                label: p.name,
                badge: p.id === defaultPresetId ? t("presets.badgeDefault") : undefined,
              }))}
              value={isNew ? "" : selectedId}
              onChange={selectPreset}
              placeholder={isNew ? t("presets.newPlaceholder") : t("presets.selectPlaceholder")}
              searchPlaceholder={t("presets.searchPlaceholder")}
              emptyText={t("presets.empty")}
            />
          </div>
          <button
            type="button"
            className={btnSecondary}
            onClick={startNew}
            disabled={atLimit}
            title={atLimit ? t("presets.maxTitle", { count: MAX_PRESETS }) : undefined}
          >
            <Plus className="h-3.5 w-3.5" /> {t("presets.new")}
          </button>
          {current && !isNew && current.id !== defaultPresetId && (
            <button
              type="button"
              className={btnSecondary}
              onClick={() => void makeDefault()}
              title={t("presets.makeDefaultTitle")}
            >
              <Star className="h-3.5 w-3.5" /> {t("presets.makeDefault")}
            </button>
          )}
          {atLimit && (
            <span className="self-center text-sm text-muted-foreground">
              {t("presets.limit", { count: MAX_PRESETS })}
            </span>
          )}
        </div>

        <div>
          <label className={labelCls} htmlFor="preset-name">
            {t("presets.nameLabel")}
          </label>
          <input
            id="preset-name"
            className={cn(inputCls, "mt-1.5")}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder={t("presets.namePlaceholder")}
            autoComplete="off"
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-3">
            <label className={labelCls} htmlFor="preset-prompt">
              {t("presets.promptLabel")}
            </label>
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <span>{t("presets.insert")}</span>
              {["{{ts:MM:SS}}"].map((token) => (
                <button
                  key={token}
                  type="button"
                  onClick={() => insertToken(token)}
                  className="rounded-md border border-border bg-secondary px-1.5 py-0.5 font-mono text-xs text-zinc-300 transition-colors hover:border-zinc-600 hover:text-foreground"
                >
                  {token}
                </button>
              ))}
            </div>
          </div>
          <textarea
            id="preset-prompt"
            ref={promptRef}
            value={draft.prompt}
            onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
            rows={8}
            spellCheck={false}
            className={cn(inputCls, "mt-1.5 h-auto min-h-[200px] max-h-[420px] resize-y py-2.5 font-mono text-sm leading-relaxed")}
          />
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {t("presets.promptHintBefore")} <code>{"{{ts:MM:SS}}"}</code>{" "}
            {t("presets.promptHintAfter")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className={btnDanger}
            onClick={remove}
            disabled={!current || isNew || presets.length <= 1}
          >
            <Trash2 className="h-3.5 w-3.5" /> {t("presets.delete")}
          </button>
          <span className="flex-1" />
          <button type="submit" className={btnPrimary} disabled={!dirty || saving}>
            {t("presets.save")}
          </button>
        </div>
      </form>
    </div>
  );
}
