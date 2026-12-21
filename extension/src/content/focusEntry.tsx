import React from "react";
import ReactDOM from "react-dom/client";
import type { Root } from "react-dom/client";
import { initI18n, useI18n } from "@shared/i18n";
import { extractVideoId } from "./hooks/useYouTubeNavigation";
import { openFocusMode } from "./focusMode";

const ENTRY_ID = "resensa-focus-entry";

let root: Root | null = null;
let container: HTMLElement | null = null;

const css = `
.resensa-focus-entry-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  margin-left: 8px;
  border: none;
  border-radius: 50%;
  cursor: pointer;
  background: rgba(0, 0, 0, 0.05);
  color: #0f0f0f;
  transition: background 0.15s;
}
.resensa-focus-entry-btn:hover {
  background: rgba(0, 0, 0, 0.1);
}
html[dark] .resensa-focus-entry-btn {
  background: #272727;
  color: #ffffff;
}
html[dark] .resensa-focus-entry-btn:hover {
  background: #3f3f3f;
}
.resensa-focus-entry-btn svg {
  display: block;
  width: 26px;
  height: 26px;
}
.resensa-fallback-btn {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 2147483000;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 50%;
  cursor: pointer;
  background: #121212;
  color: #ffffff;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.resensa-fallback-btn:hover {
  background: #1f1f1f;
}
.resensa-fallback-btn svg {
  display: block;
  width: 26px;
  height: 26px;
}
`;

function injectStyles() {
  if (document.getElementById("resensa-focus-entry-styles")) return;
  const el = document.createElement("style");
  el.id = "resensa-focus-entry-styles";
  el.textContent = css;
  document.head.appendChild(el);
}

export function ResensaLogo() {
  return (
    <svg viewBox="0 0 708.57 398.1" width="26" height="26" aria-hidden="true">
      <g fill="currentColor">
        <path d="m604.82,182.88c.44.87.53,1.21.74,1.45,11.84,13.35,13.77,28.17,5.95,44.78-4.92,10.46-12.24,19.02-20.87,26.52-17.73,15.4-38.27,26.01-60.11,34.07-52.06,19.21-105.59,32.69-160.64,39.87-34.27,4.48-68.7,6.2-103.24,4.12-46.11-2.78-90.77-11.88-132.96-31.35-14.85-6.86-29.04-14.9-42.43-24.34-.65-.46-1.21-1.06-1.55-2.19,8.86,2.09,17.77,4.02,26.58,6.31,33.05,8.6,66.7,12.55,100.77,13.86,31.51,1.21,62.98,1.12,94.41-1.35,29.27-2.3,58.2-6.99,86.92-12.96,34.48-7.17,68.1-17.1,100.45-31.18,15.73-6.85,30.57-14.87,41.97-28.1,1.95-2.26,3.81-4.64,5.36-7.18.97-1.59,1.29-3.58,2.23-6.34-2.97.16-5.13-.11-7.04.45-9.09,2.67-18.27,5.16-27.14,8.46-30.2,11.22-61.3,19.14-92.71,26.01-27.99,6.12-56.23,10.89-84.65,14.53-44.67,5.72-89.48,9.3-134.57,8.05-31.17-.86-62.23-3.09-92.97-8.59-24.83-4.44-49.21-10.43-71.78-22.17-9.22-4.8-17.72-10.61-24.68-18.44-13.99-15.75-16.61-34.88-7.62-53.88,6.27-13.25,15.96-23.71,26.67-33.33,23.02-20.68,49.42-36.15,77.16-49.46,48.45-23.26,99.39-39.28,151.48-51.89,52.07-12.6,104.75-21.71,158.2-25.66,46.24-3.41,92.57-4.33,138.84-.32,30.44,2.64,60.51,7.73,89.47,17.91,18.22,6.41,35.48,14.65,48.81,29.25,12.45,13.64,16.05,29.27,9.48,46.74-1.8,4.8-4.23,9.45-6.97,13.78-10.04,15.88-23.88,28.12-38.7,39.33-14,10.59-29.42,18.89-44.68,27.43-3.33,1.86-6.63,3.78-10.17,5.8Zm-376.04,62.89c23.27-.68,50.34-2.43,77.3-5.88,47.55-6.09,94-16.77,139.1-33.11,27.6-10,54.39-21.8,79.4-37.26,14.13-8.74,26.67-19.49,35.7-33.67,12.52-19.66,8.92-36.35-10.2-49.5-9.42-6.48-19.67-11.19-30.44-14.83-27.89-9.42-56.78-12.98-86.02-13.7-38.9-.96-77.53,2.63-115.94,8.65-57.55,9.01-113.22,24.37-166.01,49.37-18.55,8.78-36.66,18.37-52.06,32.25-6.69,6.02-13.27,12.17-17.85,20.08-11.27,19.45-7.64,35.75,10.82,48.41,12.5,8.58,26.4,14.08,40.89,18.17,29.9,8.43,60.51,11.04,95.32,11.04Z" />
        <path d="m147.8,331.72c8.64,3.65,16.17,7.08,23.89,10.04,28.3,10.86,57.7,17.24,87.72,20.88,41.92,5.08,83.78,4.16,125.53-1.97,43.88-6.44,86.19-18.55,127.11-35.59,2.07-.86,4.15-1.68,6.22-2.53.23.35.47.7.7,1.06-2.02,2.33-3.93,4.77-6.08,6.98-15.66,16.1-34.28,27.99-54.46,37.47-54.43,25.59-111.63,34.9-171.3,27.65-50.39-6.13-95.31-25.34-133.98-58.57-1.26-1.08-2.47-2.23-3.68-3.38-.35-.33-.63-.75-1.7-2.05Z" />
        <path d="m211.28,176.12c1.41-.75,2.75-1.79,4.25-2.2,16.2-4.45,32.38-9.03,48.67-13.14,27.14-6.83,54.57-12.29,82.34-15.8,34.93-4.42,70.01-6.34,105.21-4.73,22.13,1.01,44.25,2.32,66.37,3.51,1.6.09,3.19.35,5.76.63-1.25.95-1.65,1.41-2.15,1.61-15.38,6.36-30.74,12.76-46.19,18.94-2.18.87-4.88,1.14-7.22.82-37.2-5.14-74.54-7.9-112.1-6.85-42.74,1.19-84.96,6.73-126.8,15.34-5.8,1.19-11.61,2.37-17.41,3.55-.25-.57-.49-1.13-.74-1.7Z" />
      </g>
    </svg>
  );
}

function FocusEntryButton() {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="resensa-focus-entry-btn"
      title={t("focus.enter")}
      aria-label={t("focus.enter")}
      onClick={() => {
        const videoId = extractVideoId();
        if (videoId) openFocusMode(videoId);
      }}
    >
      <ResensaLogo />
    </button>
  );
}

function findActionsSlot(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>("ytd-watch-metadata #top-level-buttons-computed") ||
    document.querySelector<HTMLElement>("ytd-watch-metadata #actions-inner") ||
    document.querySelector<HTMLElement>("ytd-watch-metadata #actions")
  );
}

function unmountFocusEntry() {
  if (root) {
    try {
      root.unmount();
    } catch {
      /* already unmounted */
    }
  }
  root = null;
  container?.remove();
  container = null;
}

export function isFocusEntryMounted(): boolean {
  if (!container) return false;
  return container.isConnected && !!container.closest("ytd-watch-flexy");
}

export function ensureFocusEntry() {
  if (!extractVideoId()) {
    if (container || root) unmountFocusEntry();
    return;
  }
  const slot = findActionsSlot();
  if (!slot) {
    if (container || root) unmountFocusEntry();
    return;
  }
  if (container && container.isConnected && slot.contains(container)) return;

  unmountFocusEntry();
  const stale = document.getElementById(ENTRY_ID);
  if (stale) stale.remove();

  initI18n();
  injectStyles();
  container = document.createElement("span");
  container.id = ENTRY_ID;
  container.style.display = "inline-flex";
  container.style.alignItems = "center";
  slot.appendChild(container);
  root = ReactDOM.createRoot(container);
  root.render(
    <React.StrictMode>
      <FocusEntryButton />
    </React.StrictMode>
  );
}


let fallbackRoot: Root | null = null;
let fallbackContainer: HTMLElement | null = null;

function FallbackLauncher() {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="resensa-fallback-btn"
      title={t("focus.launcherHint")}
      aria-label={t("focus.launcherHint")}
      onClick={() => {
        const videoId = extractVideoId();
        window.setTimeout(() => ensureFallbackLauncher(false), 0);
        if (videoId) openFocusMode(videoId);
      }}
    >
      <ResensaLogo />
    </button>
  );
}

export function ensureFallbackLauncher(visible: boolean) {
  if (!visible || !extractVideoId()) {
    if (fallbackRoot) {
      try {
        fallbackRoot.unmount();
      } catch {
        /* already unmounted */
      }
    }
    fallbackRoot = null;
    fallbackContainer?.remove();
    fallbackContainer = null;
    return;
  }
  if (fallbackContainer?.isConnected) return;
  initI18n();
  injectStyles();
  const dialog = document.createElement("dialog");
  dialog.id = "resensa-fallback-root";
  dialog.style.cssText =
    "position:fixed;inset:auto 0 0 auto;margin:0;padding:0;border:none;background:transparent;overflow:visible;color-scheme:dark;";
  document.body.appendChild(dialog);
  if (typeof dialog.show === "function") {
    try {
      dialog.show();
    } catch {
      /* ignore */
    }
  }
  fallbackContainer = dialog;
  fallbackRoot = ReactDOM.createRoot(fallbackContainer);
  fallbackRoot.render(
    <React.StrictMode>
      <FallbackLauncher />
    </React.StrictMode>
  );
}
