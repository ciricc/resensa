/**
 * Content scripts run on youtube.com; requests to the local Program go through
 * the background service worker (host permissions + chrome-extension origin).
 */

import { localizeError } from "./i18n";

let cachedIsContent: boolean | null = null;

export function isContentScript(): boolean {
  if (cachedIsContent !== null) return cachedIsContent;
  try {
    cachedIsContent =
      typeof chrome !== "undefined" &&
      !!chrome.runtime?.id &&
      typeof window !== "undefined" &&
      window.location.protocol !== "chrome-extension:";
  } catch {
    cachedIsContent = false;
  }
  return cachedIsContent;
}

export interface ProxyFetchRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

export interface ProxyFetchResponse {
  ok: boolean;
  status: number;
  body: string;
  outcome: "ok" | "network_error";
  error?: string;
}

export const PROXY_FETCH_MESSAGE = "PROXY_FETCH";

export async function sendProxyFetch(req: ProxyFetchRequest): Promise<ProxyFetchResponse> {
  const response = (await chrome.runtime.sendMessage({
    type: PROXY_FETCH_MESSAGE,
    request: req,
  })) as ProxyFetchResponse | undefined;
  if (!response) {
    return { ok: false, status: 0, body: "", outcome: "network_error", error: "No response from background" };
  }
  return response;
}

export interface SmartFetchResponse {
  ok: boolean;
  status: number;
  text: string;
  json<T = unknown>(): Promise<T>;
}

export async function smartFetch(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string | null } = {}
): Promise<SmartFetchResponse> {
  const method = init.method ?? "GET";
  const headers = init.headers ?? {};
  const body = init.body ?? null;

  if (isContentScript()) {
    const r = await sendProxyFetch({ url, method, headers, body });
    if (r.outcome === "network_error") {
      throw new Error(localizeError(r.error || "@i18n:errors.unreachable"));
    }
    return makeResponse(r.ok, r.status, r.body);
  }

  const response = await fetch(url, { method, headers, body });
  const text = await response.text();
  return makeResponse(response.ok, response.status, text);
}

function makeResponse(ok: boolean, status: number, text: string): SmartFetchResponse {
  return {
    ok,
    status,
    text,
    async json<T>() {
      try {
        return JSON.parse(text) as T;
      } catch {
        return {} as T;
      }
    },
  };
}

export const STREAM_PROXY_PORT = "PROXY_STREAM";

export interface StreamProxyOpenMessage {
  type: "open";
  request: ProxyFetchRequest;
}

export interface StreamProxyAbortMessage {
  type: "abort";
}

export type StreamProxyClientMessage = StreamProxyOpenMessage | StreamProxyAbortMessage;

export type StreamProxyServerMessage =
  | { type: "headers"; ok: boolean; status: number }
  | { type: "chunk"; data: string }
  | { type: "done" }
  | { type: "error"; message: string }
  | { type: "errorBody"; body: string };
