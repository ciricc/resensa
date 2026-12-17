import i18n from "./i18n";
import type {
  AgentCapabilities,
  ModelsResponse,
  Preset,
  PresetInput,
  PresetsResponse,
  ProgramSettings,
  ProgramStatus,
  SettingsUpdate,
  WipeResult,
} from "./types";

const API = "/api/v1";

export function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  let body: string | null = null;
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.body);
  }
  const res = await fetch(API + path, { method: init.method ?? "GET", headers, body });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const parsed = data as { code?: string; message?: string } | null;
    const msg =
      parsed && (parsed.message || parsed.code)
        ? [parsed.code, parsed.message].filter(Boolean).join(": ")
        : i18n.t("error.http", { status: res.status });
    throw new Error(msg);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  getStatus: () => request<ProgramStatus>("/status"),
  getSettings: () => request<ProgramSettings>("/settings"),
  updateSettings: (patch: SettingsUpdate) =>
    request<ProgramSettings>("/settings", { method: "PUT", body: patch }),
  getPresets: () => request<PresetsResponse>("/presets"),
  createPreset: (input: PresetInput) =>
    request<Preset>("/presets", { method: "POST", body: input }),
  updatePreset: (id: string, input: PresetInput) =>
    request<Preset>(`/presets/${enc(id)}`, { method: "PUT", body: input }),
  deletePreset: (id: string) =>
    request<void>(`/presets/${enc(id)}`, { method: "DELETE" }),
  getModels: () => request<ModelsResponse>("/models"),
  getCapabilities: () => request<AgentCapabilities>("/agent/capabilities"),
  wipeSessions: () => request<WipeResult>("/data/sessions", { method: "DELETE" }),
};
