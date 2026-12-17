export interface Preset {
  id: string;
  name: string;
  prompt: string;
}

export interface PresetInput {
  name: string;
  prompt: string;
}

export interface PresetsResponse {
  presets: Preset[];
  defaultPresetId: string;
}

export interface ProgramStatus {
  harnessAvailable: boolean;
  harnessVersion: string;
  harnessPath: string;
  port: number;
  dataDir: string;
  sessionsDir: string;
}

export interface ProgramSettings {
  port: number;
  model: string;
  thinking: string;
  uiLanguage: string;
  harnessPath: string;
  dataDir: string;
  defaultPresetId: string;
}

export interface SettingsUpdate {
  port?: number;
  model?: string;
  thinking?: string;
  uiLanguage?: string;
  harnessPath?: string;
  defaultPresetId?: string;
}

export interface Model {
  id: string;
  provider: string;
}

export interface ModelsResponse {
  models: Model[];
}

export interface WipeResult {
  deleted: number;
}
