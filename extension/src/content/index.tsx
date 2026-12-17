import React from "react";
import ReactDOM from "react-dom/client";
import type { Root } from "react-dom/client";
import { ExtensionPanel } from "./components/ExtensionPanel";
import { initI18n } from "@shared/i18n";

const CONTAINER_ID = "resensa-extension-root";

interface Mounted {
  container: HTMLElement;
  root: Root;
  themeObserver: MutationObserver;
}

let mounted: Mounted | null = null;
let scheduled = false;

function findWatchSecondary(): HTMLElement | null {
  // Only mount into the #secondary that belongs to the watch page.
  // YouTube homepage/feed have other elements with id="secondary" that we must ignore.
  const watchFlexy = document.querySelector("ytd-watch-flexy");
  if (!watchFlexy) return null;
  return watchFlexy.querySelector<HTMLElement>("#secondary");
}

function injectKeyframes() {
  if (document.getElementById("resensa-keyframes")) return;
  const style = document.createElement("style");
  style.id = "resensa-keyframes";
  style.textContent = `@keyframes spin { to { transform: rotate(360deg); } }`;
  document.head.appendChild(style);
}

function syncYouTubeTheme(container: HTMLElement): MutationObserver {
  const update = () => {
    const isDark = document.documentElement.hasAttribute("dark");
    container.style.colorScheme = isDark ? "dark" : "light";
  };
  update();

  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["dark"],
  });
  return observer;
}

function unmount() {
  if (!mounted) return;
  mounted.themeObserver.disconnect();
  try {
    mounted.root.unmount();
  } catch {
    /* already unmounted */
  }
  mounted.container.remove();
  mounted = null;
}

function ensureMounted() {
  const secondary = findWatchSecondary();
  if (!secondary) {
    // Not on a watch page (or YouTube has not rendered one yet).
    if (mounted && !mounted.container.isConnected) unmount();
    return;
  }
  if (mounted && secondary.contains(mounted.container)) return;

  // Container was removed/torn down by YouTube or belongs to an old render.
  unmount();
  const stale = document.getElementById(CONTAINER_ID);
  if (stale) stale.remove();

  const container = document.createElement("div");
  container.id = CONTAINER_ID;
  secondary.prepend(container);

  injectKeyframes();
  const themeObserver = syncYouTubeTheme(container);

  const root = ReactDOM.createRoot(container);
  root.render(
    <React.StrictMode>
      <ExtensionPanel />
    </React.StrictMode>
  );
  mounted = { container, root, themeObserver };
}

function scheduleCheck() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    ensureMounted();
  });
}

function start() {
  initI18n();
  ensureMounted();

  // YouTube re-renders the watch page (and may replace #secondary or its
  // children) after the content script has already run, so keep watching for
  // the container disappearing instead of disconnecting after the first mount.
  const observer = new MutationObserver(() => {
    if (
      mounted &&
      mounted.container.isConnected &&
      mounted.container.closest("ytd-watch-flexy")
    ) {
      return;
    }
    scheduleCheck();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener("yt-navigate-finish", scheduleCheck);
  window.addEventListener("yt-page-data-updated", scheduleCheck);
  window.addEventListener("popstate", scheduleCheck);
  // Safety net for late renders that do not produce a mutation we see first.
  window.setInterval(scheduleCheck, 1500);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start);
} else {
  start();
}
