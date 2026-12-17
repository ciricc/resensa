export interface Preset {
  id: string;
  name: string;
  prompt: string;
}

export interface PresetsResponse {
  presets: Preset[];
  defaultPresetId: string;
}

export interface TranscriptSegment {
  startMs: number;
  durationMs?: number;
  text: string;
}

export interface Transcript {
  title: string;
  language: string;
  segments: TranscriptSegment[];
}

export interface ConversationInfo {
  id: string;
  title: string;
  createdAt: string;
  preview?: string;
}

export interface ConversationsResponse {
  conversations: ConversationInfo[];
}

export interface ToolCallInfo {
  id: string;
  name: string;
  args?: string;
  isError?: boolean;
  durationMs?: number;
  result?: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  tools?: ToolCallInfo[];
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  messages: ChatMessage[];
}

export interface CreateConversationRequest {
  title: string;
  presetId?: string;
  question?: string;
  transcript: TranscriptSegment[];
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
  harnessPath: string;
  dataDir: string;
  defaultPresetId: string;
}

export type StreamEvent =
  | { type: "conversation"; data: { id: string } }
  | { type: "token"; data: { text: string } }
  | {
      type: "tool";
      data: {
        id: string;
        name: string;
        phase: "start" | "end";
        args?: string;
        isError?: boolean;
        durationMs?: number;
        result?: string;
      };
    }
  | { type: "done"; data: { id: string } }
  | { type: "error"; data: { code: string; message: string } };
