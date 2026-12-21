import React from "react";
import ReactDOM from "react-dom/client";
import type { Root } from "react-dom/client";
import { ExtensionPanel } from "./components/ExtensionPanel";
import { initI18n } from "@shared/i18n";
import { ensureFallbackLauncher, ensureFocusEntry, isFocusEntryMounted } from "./focusEntry";

const CONTAINER_ID = "resensa-extension-root";

// Placement health thresholds. YouTube animates/rebuilds the watch layout
// (playlist panels, theater mode, responsive breakpoints), so ignore short
// transients and only fall back after the inline slot stays broken.
const LAYOUT_CHECK_INTERVAL_MS = 60;
const LAYOUT_BAD_DELAY_MS = 250;
const LAYOUT_GOOD_DELAY_MS = 350;

interface Mounted {
  container: HTMLElement;
  root: Root;
  themeObserver: MutationObserver;
  layoutObserver: ResizeObserver;
}

let mounted: Mounted | null = null;
let scheduled = false;

let lastLayoutCheck = 0;
let layoutHealthy = true;
let layoutBadSince = 0;
let layoutGoodSince = 0;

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

function resetLayoutHealth() {
  lastLayoutCheck = 0;
  layoutHealthy = true;
  layoutBadSince = 0;
  layoutGoodSince = 0;
}

function unmount() {
  if (!mounted) return;
  mounted.themeObserver.disconnect();
  mounted.layoutObserver.disconnect();
  try {
    mounted.root.unmount();
  } catch {
    /* already unmounted */
  }
  mounted.container.remove();
  mounted = null;
  resetLayoutHealth();
  ensureFallbackLauncher(false);
}

function overlaps(a: DOMRect, b: DOMRect, tolerance = 8): boolean {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > tolerance && h > tolerance;
}

function isVisiblePanel(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 40 || r.height < 40) return false;
  const cs = getComputedStyle(el);
  return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) !== 0;
}

// Markers for "the right column is filled with a sidebar panel" (playlist,
// comments, description, an expanded engagement panel). Related videos
// ("More videos") are intentionally not included: the inline widget fits there.
function getSidebarMarker(secondary: HTMLElement): string | null {
  const candidates: Array<[string, string]> = [
    ["playlist", "ytd-playlist-panel-renderer#playlist, #playlist"],
    ["comments", "ytd-comments, ytd-comments-header-renderer, #comments"],
    [
      "description",
      "ytd-engagement-panel-section-list-renderer[visibility='ENGAGEMENT_PANEL_VISIBILITY_EXPANDED'], #description",
    ],
    [
      "panel",
      "#panels ytd-engagement-panel-section-list-renderer[visibility='ENGAGEMENT_PANEL_VISIBILITY_EXPANDED'], #inline-panels > *, #persistent-panel-container > *",
    ],
  ];
  for (const [name, selector] of candidates) {
    const nodes = secondary.querySelectorAll(selector);
    for (const node of nodes) {
      if (isVisiblePanel(node)) return name;
    }
  }
  return null;
}

function isPlacementHealthy(container: HTMLElement): boolean {
  if (!container.isConnected) return false;
  const rect = container.getBoundingClientRect();
  if (rect.width < 220 || rect.height < 36) return false;
  if (rect.right <= 0 || rect.left >= window.innerWidth) return false;

  const secondary = container.parentElement;
  if (!secondary) return false;
  const secRect = secondary.getBoundingClientRect();
  const tol = 2;
  if (rect.left < secRect.left - tol || rect.right > secRect.right + tol) return false;

  // A horizontal layout means YouTube is using the column as a side-panel
  // rail (Content panel + tabs). Injecting a block there breaks the rail.
  const secStyle = getComputedStyle(secondary);
  if (secStyle.display.includes("flex") && !/^column/.test(secStyle.flexDirection)) return false;
  const secondaryInner = secondary.querySelector<HTMLElement>(":scope > #secondary-inner");
  if (secondaryInner) {
    const innerStyle = getComputedStyle(secondaryInner);
    if (innerStyle.display.includes("flex") && !/^column/.test(innerStyle.flexDirection)) return false;
  }

  // The inline panel must stay in the right column; if YouTube's layout puts
  // it over the player or the main column, switch to the floating launcher.
  const obstacles = document.querySelectorAll<HTMLElement>(
    "ytd-watch-flexy #movie_player, ytd-watch-flexy #primary, ytd-watch-flexy ytd-player"
  );
  for (const el of obstacles) {
    if (el.contains(container)) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (overlaps(rect, r)) return false;
  }

  // Side panels (playlist/comments/description) may be absolutely positioned
  // over the column: any visible sibling over the widget means it is broken.
  const siblings = secondary.querySelectorAll<HTMLElement>(
    ":scope > :not(#resensa-extension-root), :scope > #secondary-inner > *"
  );
  for (const el of siblings) {
    if (el.id === CONTAINER_ID || el.contains(container) || container.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (overlaps(rect, r, 4)) return false;
  }

  // Hit-test the visible top area: another layer covering the widget is a
  // failure even when the box itself is still inside the right column.
  if (container.style.display !== "none") {
    const x = Math.min(window.innerWidth - 1, Math.max(1, rect.left + Math.min(rect.width / 2, 160)));
    const y = Math.min(window.innerHeight - 1, Math.max(1, rect.top + Math.min(rect.height / 2, 24)));
    const hit = document.elementFromPoint(x, y);
    if (hit && !container.contains(hit)) {
      // Only layers inside the watch page (side panels, column overlays) count;
      // page-level modals/backdrops (consent, dialogs) cover everything and are
      // not a broken slot.
      const inWatch = !!hit.closest("ytd-watch-flexy");
      const hr = hit.getBoundingClientRect();
      const pageWide = hr.width >= window.innerWidth * 0.9 && hr.height >= window.innerHeight * 0.9;
      if (inWatch && !pageWide) return false;
    }
  }
  return true;

}

function evaluateLayout() {
  const now = performance.now();
  if (now - lastLayoutCheck < LAYOUT_CHECK_INTERVAL_MS) return;
  lastLayoutCheck = now;
  if (!mounted || !mounted.container.isConnected) return;
  if (document.getElementById("resensa-focus-root")) return;

  const container = mounted.container;
  const wasBroken = !layoutHealthy;

  // While broken the container is display:none (so it does not reserve space
  // or distort YouTube's layout). Probe it for one synchronous measurement.
  if (wasBroken) container.style.display = "";

  const secondary = container.parentElement;
  const marker = secondary ? getSidebarMarker(secondary) : null;
  const healthy = isPlacementHealthy(container);

  if (healthy) {
    layoutBadSince = 0;
    if (!layoutHealthy) {
      if (!layoutGoodSince) layoutGoodSince = now;
      if (now - layoutGoodSince >= LAYOUT_GOOD_DELAY_MS) {
        layoutHealthy = true;
        layoutGoodSince = 0;
        container.style.removeProperty("display");
        ensureFallbackLauncher(false);
      } else {
        container.style.display = "none";
      }
    } else {
      container.style.removeProperty("display");
    }
    return;
  }

  layoutGoodSince = 0;
  if (!layoutHealthy) {
    container.style.display = "none";
    ensureFallbackLauncher(true);
    return;
  }
  if (!layoutBadSince) layoutBadSince = now;
  // Sidebar panels (playlist/comments/description) are a strong DOM signal:
  // switch immediately instead of waiting for the debounce.
  if (marker || now - layoutBadSince >= LAYOUT_BAD_DELAY_MS) {
    layoutHealthy = false;
    layoutBadSince = 0;
    container.style.display = "none";
    ensureFallbackLauncher(true);
  }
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

  const layoutObserver = new ResizeObserver(() => scheduleCheck());
  layoutObserver.observe(container);
  layoutObserver.observe(secondary);

  const root = ReactDOM.createRoot(container);
  root.render(
    <React.StrictMode>
      <ExtensionPanel />
    </React.StrictMode>
  );
  mounted = { container, root, themeObserver, layoutObserver };
  resetLayoutHealth();
  ensureFallbackLauncher(false);
}

function scheduleCheck() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    ensureMounted();
    ensureFocusEntry();
    evaluateLayout();
  });
}

function start() {
  initI18n();
  ensureMounted();
  ensureFocusEntry();
  scheduleCheck();

  // YouTube re-renders the watch page (and may replace #secondary or its
  // children) after the content script has already run, so keep watching for
  // the container disappearing instead of disconnecting after the first mount.
  const observer = new MutationObserver(() => {
    const panelOk =
      mounted &&
      mounted.container.isConnected &&
      mounted.container.closest("ytd-watch-flexy");
    if (panelOk && isFocusEntryMounted()) {
      evaluateLayout();
      return;
    }
    scheduleCheck();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener("yt-navigate-finish", scheduleCheck);
  window.addEventListener("yt-page-data-updated", scheduleCheck);
  window.addEventListener("popstate", scheduleCheck);
  window.addEventListener("resize", scheduleCheck);
  // Safety net for late renders that do not produce a mutation we see first.
  window.setInterval(scheduleCheck, 1000);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start);
} else {
  start();
}
