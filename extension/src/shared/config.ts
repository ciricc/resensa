export const DEFAULT_SERVER_URL = "http://localhost:4315";

export const STORAGE_KEYS = {
  SERVER_URL: "resensa_server_url",
} as const;

function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, "") || DEFAULT_SERVER_URL;
}

export async function getServerUrl(): Promise<string> {
  const res = await chrome.storage.local.get(STORAGE_KEYS.SERVER_URL);
  const value = res[STORAGE_KEYS.SERVER_URL];
  return typeof value === "string" && value.trim().length > 0
    ? normalizeServerUrl(value)
    : DEFAULT_SERVER_URL;
}

export async function setServerUrl(url: string): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.SERVER_URL]: normalizeServerUrl(url) });
}
