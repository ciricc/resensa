import { getServerUrl } from "../config";
import { t } from "../i18n";
import { smartFetch } from "../runtimeProxy";
import { streamPOST, type SSEHandlers, type StreamHandle } from "./sse";
import type {
  Conversation,
  ConversationsResponse,
  CreateConversationRequest,
  PresetsResponse,
  ProgramSettings,
  ProgramStatus,
} from "./types";

async function apiUrl(path: string): Promise<string> {
  const base = await getServerUrl();
  return `${base}/api/v1${path}`;
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown } = {}
): Promise<T> {
  const url = await apiUrl(path);
  const method = init.method ?? "GET";
  const headers: Record<string, string> = {};
  let body: string | null = null;
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.body);
  }
  const res = await smartFetch(url, { method, headers, body });
  if (!res.ok) {
    let message = t("errors.httpStatus", { status: res.status });
    try {
      const parsed = JSON.parse(res.text) as { code?: string; message?: string };
      if (parsed.message) message = parsed.message;
      else if (parsed.code) message = parsed.code;
    } catch {
      if (res.text.trim()) message = res.text.trim();
    }
    throw new Error(message);
  }
  if (res.status === 204 || !res.text.trim()) {
    return undefined as T;
  }
  return res.json<T>();
}

const enc = encodeURIComponent;

export const api = {
  getStatus(): Promise<ProgramStatus> {
    return request<ProgramStatus>("/status");
  },

  getSettings(): Promise<ProgramSettings> {
    return request<ProgramSettings>("/settings");
  },

  getPresets(): Promise<PresetsResponse> {
    return request<PresetsResponse>("/presets");
  },

  listConversations(videoId: string): Promise<ConversationsResponse> {
    return request<ConversationsResponse>(`/videos/${enc(videoId)}/conversations`);
  },

  getConversation(videoId: string, id: string): Promise<Conversation> {
    return request<Conversation>(`/videos/${enc(videoId)}/conversations/${enc(id)}`);
  },

  deleteConversation(videoId: string, id: string): Promise<void> {
    return request<void>(`/videos/${enc(videoId)}/conversations/${enc(id)}`, {
      method: "DELETE",
    });
  },
};

export async function streamCreateConversation(
  videoId: string,
  body: CreateConversationRequest,
  handlers: SSEHandlers
): Promise<StreamHandle> {
  const url = await apiUrl(`/videos/${enc(videoId)}/conversations`);
  return streamPOST(url, body, handlers);
}

export async function streamPostMessage(
  videoId: string,
  conversationId: string,
  text: string,
  handlers: SSEHandlers
): Promise<StreamHandle> {
  const url = await apiUrl(
    `/videos/${enc(videoId)}/conversations/${enc(conversationId)}/messages`
  );
  return streamPOST(url, { text }, handlers);
}
