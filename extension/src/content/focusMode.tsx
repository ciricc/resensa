import React from "react";
import ReactDOM from "react-dom/client";
import type { Root } from "react-dom/client";
import { FocusMode } from "./components/FocusMode";
import { initI18n } from "@shared/i18n";

const ROOT_ID = "resensa-focus-root";

let root: Root | null = null;
let container: HTMLElement | null = null;

let cleanup: (() => void) | null = null;
let savedHtmlOverflow: string | null = null;
let savedBodyOverflow: string | null = null;
export function closeFocusMode() {
  if (!root) return;
  try {
    root.unmount();
  } catch {
    /* already unmounted */
  }
  root = null;
  document.documentElement.classList.remove("resensa-focus-open");
  cleanup?.();
  cleanup = null;
  container?.remove();
  container = null;
  if (savedHtmlOverflow !== null) {
    document.documentElement.style.overflow = savedHtmlOverflow;
    savedHtmlOverflow = null;
  }
  if (savedBodyOverflow !== null) {
    document.body.style.overflow = savedBodyOverflow;
    savedBodyOverflow = null;
  }
}

export function openFocusMode(videoId: string, conversationId?: string | null) {
  if (!videoId) return;
  closeFocusMode();
  initI18n();
  const initialConversationId = conversationId ?? null;

  savedHtmlOverflow = document.documentElement.style.overflow;
  savedBodyOverflow = document.body.style.overflow;
  document.documentElement.style.overflow = "hidden";
  document.body.style.overflow = "hidden";

  container = document.createElement("div");
  container.id = ROOT_ID;
  document.documentElement.classList.add("resensa-focus-open");
  container.style.colorScheme = "dark";
  document.body.appendChild(container);

  root = ReactDOM.createRoot(container);
  root.render(
    <React.StrictMode>
      <FocusMode videoId={videoId} initialConversationId={initialConversationId} onClose={closeFocusMode} />
    </React.StrictMode>
  );

  const abort = new AbortController();
  window.addEventListener(
    "yt-navigate-finish",
    () => {
      const current = new URLSearchParams(window.location.search).get("v");
      if (window.location.pathname !== "/watch" || current !== videoId) closeFocusMode();
    },
    { signal: abort.signal }
  );
  cleanup = () => {
    abort.abort();
  };
}
