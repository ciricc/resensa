#!/usr/bin/env node
/**
 * Browser e2e check for the Resensa extension.
 *
 * Loads dist/ into Chromium, opens a real YouTube video (captions are fetched
 * on the page origin), runs the widget against a tiny fake Program server and
 * verifies that the transcript is extracted and rendered as a summary.
 *
 * Usage: pnpm build && pnpm test:e2e
 * Override the browser: CHROMIUM_PATH=/path/to/chromium pnpm test:e2e
 */
import http from "node:http";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "..", "dist");
const VIDEO_ID = process.env.E2E_VIDEO_ID || "dQw4w9WgXcQ";
const VIDEO_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}&hl=en`;
const LONG_SUMMARY = [
  "FAKE E2E SUMMARY",
  ...Array.from(
    { length: 30 },
    (_, i) => `## Chapter ${i + 1}\n\nParagraph ${i + 1}: enough text to make the chat tall enough for scrolling checks.`
  ),
].join("\n\n");

const browserCandidates = [
  process.env.CHROMIUM_PATH,
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
].filter(Boolean);
const executablePath = browserCandidates.find((p) => existsSync(p));
if (!executablePath) {
  console.error("No Chromium browser found. Set CHROMIUM_PATH.");
  process.exit(1);
}
if (!existsSync(path.join(distDir, "manifest.json"))) {
  console.error("dist/manifest.json not found. Run `pnpm build` first.");
  process.exit(1);
}

// ---------- fake Program server ----------

const state = {
  conversations: new Map(),
  lastTranscript: null,
};
let seq = 0;

function sse(res, events) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "Access-Control-Allow-Origin": "*",
  });
  for (const [event, data] of events) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
  res.end();
}

function json(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
  });
  res.end(JSON.stringify(body));
}

const mockServer = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    });
    res.end();
    return;
  }
  const url = new URL(req.url, "http://127.0.0.1");
  const parts = url.pathname.split("/").filter(Boolean); // api v1 ...

  if (url.pathname === "/api/v1/presets") {
    return json(res, 200, {
      presets: [{ id: "default", name: "Summary", prompt: "Summarize briefly" }],
      defaultPresetId: "default",
    });
  }
  if (url.pathname === "/api/v1/status") {
    return json(res, 200, {
      harnessAvailable: true,
      harnessVersion: "e2e-fake",
      harnessPath: "fake",
      port: 1,
      dataDir: "/tmp",
      sessionsDir: "/tmp",
    });
  }
  // /api/v1/videos/:videoId/conversations
  if (parts[0] === "api" && parts[1] === "v1" && parts[2] === "videos" && parts[4] === "conversations") {
    const videoId = parts[3];
    const list = [...state.conversations.values()].filter((c) => c.videoId === videoId);
    if (parts.length === 5 && req.method === "GET") {
      return json(res, 200, { conversations: list.map((c) => ({ id: c.id, title: c.title, createdAt: c.createdAt, preview: c.preview })) });
    }
    if (parts.length === 5 && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const id = "e2e-" + ++seq;
      state.lastTranscript = body.transcript;
      const conv = {
        id,
        videoId,
        title: body.title || "Video",
        createdAt: new Date().toISOString(),
        preview: "FAKE E2E SUMMARY",
        messages: [
          ...(body.question ? [{ role: "user", content: body.question }] : []),
          { role: "assistant", content: LONG_SUMMARY },
        ],
      };
      state.conversations.set(id, conv);
      return sse(res, [
        ["conversation", { id }],
        ["tool", { id: "call-1", name: "mcp__brave_search_http__brave_web_search", phase: "start", args: '{"query":"e2e"}' }],
        ["tool", { id: "call-1", name: "mcp__brave_search_http__brave_web_search", phase: "end", isError: false, durationMs: 42, result: "ok" }],
        ["token", { text: LONG_SUMMARY }],
        ["done", { id }],
      ]);
    }
    const id = parts[5];
    const conv = state.conversations.get(id);
    if (!conv) return json(res, 404, { code: "not_found", message: "conversation not found" });
    if (parts.length === 6 && req.method === "GET") {
      return json(res, 200, { id: conv.id, title: conv.title, createdAt: conv.createdAt, messages: conv.messages });
    }
    if (parts.length === 6 && req.method === "DELETE") {
      state.conversations.delete(id);
      res.writeHead(204, { "Access-Control-Allow-Origin": "*" });
      res.end();
      return;
    }
    if (parts.length === 7 && parts[6] === "messages" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      conv.messages.push({ role: "user", content: body.text });
      conv.messages.push({ role: "assistant", content: "FAKE E2E FOLLOWUP" });
      return sse(res, [
        ["token", { text: "FAKE E2E " }],
        ["token", { text: "FOLLOWUP" }],
        ["done", { id }],
      ]);
    }
  }
  return json(res, 404, { code: "not_found", message: "not found" });
});

await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
const port = mockServer.address().port;
console.log("fake Program on", `http://127.0.0.1:${port}`);

// ---------- browser ----------

const profileDir = `/tmp/resensa-e2e-profile-${Date.now()}`;
const context = await chromium.launchPersistentContext(profileDir, {
  executablePath,
  headless: true,
  viewport: { width: 1440, height: 900 },
  locale: "en-US",
  args: [`--disable-extensions-except=${distDir}`, `--load-extension=${distDir}`],
});

let failed = false;
try {
  let sw = context.serviceWorkers()[0];
  if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 10000 });
  const extId = sw.url().split("/")[2];

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extId}/src/popup/index.html`);
  await popup.evaluate(async (serverUrl) => {
    await chrome.storage.local.set({ resensa_server_url: serverUrl });
  }, `http://localhost:${port}`);
  await popup.close();

  const page = await context.newPage();
  await page.goto(VIDEO_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("#resensa-extension-root .resensa-panel", { timeout: 60000 });

  await page.evaluate(() => {
    document.querySelector("ytd-consent-bump-v2-lightbox")?.remove();
    document.querySelector("tp-yt-iron-overlay-backdrop")?.remove();
  });

  // Preset picker must be reachable from the initial Summary button.
  await page.waitForFunction(
    () => {
      const root = document.querySelector("#resensa-extension-root");
      return !!root?.querySelector('button[title="Summary presets"]');
    },
    { timeout: 15000 }
  );
  await page.evaluate(() => {
    const root = document.querySelector("#resensa-extension-root");
    root?.querySelector('button[title="Summary presets"]')?.click();
  });
  await page.waitForFunction(
    () => {
      const menu = document.querySelector(".resensa-summary-menu");
      return !!menu && (menu.textContent || "").includes("Summary");
    },
    { timeout: 10000 }
  );
  await page.evaluate(() => {
    const root = document.querySelector("#resensa-extension-root");
    root?.querySelector('button[title="Summary presets"]')?.click();
  });

  // Hide YouTube's modal backdrop and click the Summary button via DOM so
  // pointer interception / scrolling does not affect the test.
  await page.evaluate(() => {
    const root = document.querySelector("#resensa-extension-root");
    const btn = Array.from(root?.querySelectorAll("button") || []).find((b) =>
      (b.textContent || "").includes("Summary")
    );
    if (!btn) throw new Error("Summary button not found");
    btn.click();
  });

  await page.waitForFunction(
    () => {
      const root = document.querySelector("#resensa-extension-root");
      const text = root?.textContent || "";
      return text.includes("FAKE E2E SUMMARY") || text.includes("Request failed");
    },
    { timeout: 30000 }
  );
  const widgetText = await page.locator("#resensa-extension-root").innerText();
  if (widgetText.includes("Request failed") || !widgetText.includes("FAKE E2E SUMMARY")) {
    throw new Error(`widget did not render summary: ${widgetText.slice(0, 500)}`);
  }
  if (!widgetText.includes("brave_web_search")) {
    throw new Error(`widget did not render tool call: ${widgetText.slice(0, 500)}`);
  }

  // Scroll anchor: remember the block at the top of the widget chat.
  const scrollAnchor = await page.evaluate(async () => {
    const container = document.querySelector("#resensa-extension-root .resensa-chat-messages");
    if (!container) return { ok: false, reason: "no widget scroller" };
    const blocks = () => Array.from(container.querySelectorAll("h2, p, li"));
    const target = blocks().find((b) => (b.textContent || "").includes("Chapter 12"));
    if (!target) return { ok: false, reason: "Chapter 12 not found" };
    const startTop = container.getBoundingClientRect().top;
    container.scrollTo({
      top: container.scrollTop + target.getBoundingClientRect().top - startTop - 4,
      behavior: "instant",
    });
    await new Promise((r) => setTimeout(r, 80));
    const top = container.getBoundingClientRect().top;
    const visible = blocks().find((b) => b.getBoundingClientRect().bottom > top + 1);
    return { ok: !!visible, text: (visible?.textContent || "").slice(0, 60) };
  });
  if (!scrollAnchor.ok) {
    throw new Error("scroll anchor setup failed: " + JSON.stringify(scrollAnchor));
  }

  // --- Focus mode: entry button, overlay with moved player + chat, exit
  const theaterBefore = await page.evaluate(() => !!document.querySelector("ytd-watch-flexy")?.hasAttribute("theater"));

  await page.waitForSelector("#resensa-focus-entry button", { timeout: 15000 });

  const entryInfo = await page.evaluate(() => {
    const b = document.querySelector("#resensa-focus-entry button");
    return { hasSvg: !!b?.querySelector("svg"), text: (b?.textContent || "").trim(), title: b?.getAttribute("title") || "" };
  });
  if (!entryInfo.hasSvg || entryInfo.text !== "" || entryInfo.title !== "Focus mode") {
    throw new Error("focus entry button should be icon-only Resensa logo: " + JSON.stringify(entryInfo));
  }
  await page.evaluate(() => {
    const root = document.querySelector("#resensa-extension-root");
    const btn = root?.querySelector('button[title="Focus mode"]');
    if (!btn) throw new Error("Focus mode button not found");
    btn.click();
  });
  await page.waitForSelector("#resensa-focus-root .resensa-focus-root", { timeout: 10000 });
  const focusState = await page.evaluate(() => {
    const root = document.querySelector("#resensa-focus-root");
    const player = document.querySelector("#movie_player");
    const exit = root?.querySelector(".resensa-focus-exit");
    return { inFrame: !!player?.closest(".resensa-focus-frame"), hasExit: !!exit };
  });
  if (!focusState.inFrame || !focusState.hasExit) {
    throw new Error("focus mode did not move YouTube player: " + JSON.stringify(focusState));
  }
  await page.waitForFunction(
    () => {
      const f = document.querySelector(".resensa-focus-frame")?.getBoundingClientRect();
      const c = document.querySelector("#movie_player .ytp-chrome-bottom")?.getBoundingClientRect();
      return !!f && !!c && c.right <= f.right + 1;
    },
    { timeout: 5000 }
  );
  const layout = await page.evaluate(() => {
    const f = document.querySelector(".resensa-focus-frame")?.getBoundingClientRect();
    const c = document.querySelector("#movie_player .ytp-chrome-bottom")?.getBoundingClientRect();
    const full = document.querySelector("#movie_player .ytp-fullscreen-button")?.getBoundingClientRect();
    if (!f || !c || !full) return null;
    return { frameRight: f.right, chromeRight: c.right, fullRight: full.right };
  });
  if (!layout || layout.chromeRight > layout.frameRight + 1 || layout.fullRight > layout.frameRight + 1) {
    throw new Error("player controls overflow frame: " + JSON.stringify(layout));
  }

  // The conversation opened in the normal widget must be visible in focus mode.
  await page.waitForFunction(
    () => (document.querySelector("#resensa-focus-root")?.textContent || "").includes("FAKE E2E SUMMARY"),
    undefined,
    { timeout: 10000 }
  );

  // Focus mode must keep the same visible block at the top of the chat.
  let focusScrollOk = false;
  let focusActual = "";
  for (let i = 0; i < 25; i++) {
    const res = await page.evaluate((expected) => {
      const c = document.querySelector(".resensa-focus-widget .resensa-chat-messages");
      if (!c) return null;
      const top = c.getBoundingClientRect().top;
      const blocks = Array.from(c.querySelectorAll("h2, p, li"));
      const visible = blocks.find((b) => b.getBoundingClientRect().bottom > top + 1);
      const target = blocks.find((b) => (b.textContent || "").slice(0, 60) === expected);
      const targetRect = target?.getBoundingClientRect();
      const targetVisible =
        !!targetRect && targetRect.bottom > top && targetRect.top < top + c.clientHeight;
      const atBottom = c.scrollHeight - c.scrollTop - c.clientHeight < 2;
      const text = (visible?.textContent || "").slice(0, 60);
      return {
        text,
        atBottom,
        targetVisible,
        ok: text === expected || (atBottom && targetVisible),
        scrollTop: Math.round(c.scrollTop),
        scrollHeight: c.scrollHeight,
        clientHeight: c.clientHeight,
      };
    }, scrollAnchor.text);
    if (res?.ok) {
      focusScrollOk = true;
      break;
    }
    if (res) focusActual = JSON.stringify(res);
    await page.waitForTimeout(100);
  }
  if (!focusScrollOk) {
    throw new Error(
      "focus scroll anchor mismatch: expected " + JSON.stringify(scrollAnchor.text) + " got " + focusActual
    );
  }
  await page.evaluate(() => {
    const btn = document.querySelector('#resensa-focus-root button[title="New chat"]');
    if (!btn) throw new Error("New chat button not found in focus mode");
    btn.click();
  });

  await page.waitForTimeout(200);
  const focusedAfterNew = await page.evaluate(() => { const el = document.activeElement; return { ok: !!el?.classList.contains("resensa-input-textarea") && !!el?.closest("#resensa-focus-root"), tag: el?.tagName, cls: String(el?.className || ""), inFocus: !!el?.closest("#resensa-focus-root"), html: el?.outerHTML?.slice(0, 120) }; });
  if (!focusedAfterNew.ok) throw new Error("input was not focused after New chat in focus mode: " + JSON.stringify(focusedAfterNew));
  const widgetAfterNew = await page.evaluate(() => {
    const root = document.querySelector("#resensa-extension-root");
    const t = root?.textContent || "";
    const hasSummaryBtn = Array.from(root?.querySelectorAll("button") || []).some((b) =>
      (b.textContent || "").includes("Summary")
    );
    return { hasSummary: t.includes("FAKE E2E SUMMARY"), hasSummaryBtn };
  });
  if (widgetAfterNew.hasSummary || !widgetAfterNew.hasSummaryBtn) {
    throw new Error("normal widget did not reset with focus mode new chat: " + JSON.stringify(widgetAfterNew));
  }
  await page.waitForFunction(
    () => {
      const w = document.querySelector(".resensa-focus-widget")?.getBoundingClientRect();
      return !!w && w.height <= 250;
    },
    undefined,
    { timeout: 3000 }
  );
  const compactState = await page.evaluate(() => {
    const w = document.querySelector(".resensa-focus-widget");
    const s = document.querySelector(".resensa-focus-side");
    const e = document.querySelector(".resensa-focus-exit");
    const f = document.querySelector(".resensa-focus-frame");
    if (!w || !s || !e || !f) return null;
    const er = e.getBoundingClientRect();
    const fr = f.getBoundingClientRect();
    return {
      widgetH: Math.round(w.getBoundingClientRect().height),
      sideBg: getComputedStyle(s).backgroundColor,
      colorScheme: getComputedStyle(w).colorScheme,
      exitText: (e.textContent || "").trim(),
      exitTitle: e.getAttribute("title") || "",
      circular: Math.abs(er.width - er.height) <= 1 && Math.round(er.width) === 48,
      hasIcon: !!e.querySelector("svg"),
      alignedRight: Math.abs(er.right - fr.right) <= 1,
    };
  });
  if (!compactState || compactState.widgetH > 250) {
    throw new Error("focus widget is not compact: " + JSON.stringify(compactState));
  }
  if (compactState.sideBg !== "rgba(0, 0, 0, 0)") {
    throw new Error("focus side has background: " + compactState.sideBg);
  }
  if (compactState.colorScheme !== "dark") {
    throw new Error("focus widget is not dark: " + compactState.colorScheme);
  }
  if (compactState.exitText !== "" || compactState.exitTitle !== "Exit") {
    throw new Error("exit button label/title mismatch: " + JSON.stringify(compactState));
  }
  if (!compactState.circular) throw new Error("exit button is not a 48px circle");
  if (!compactState.hasIcon) throw new Error("exit button has no icon");
  if (!compactState.alignedRight) throw new Error("exit button is not aligned to the video right edge");



  await page.keyboard.press("t");
  await page.waitForTimeout(400);
  const theaterAfter = await page.evaluate(() => !!document.querySelector("ytd-watch-flexy")?.hasAttribute("theater"));
  if (theaterAfter !== theaterBefore) throw new Error("focus mode let YouTube theater mode toggle");

  await page.evaluate(() => document.querySelector("#movie_player")?.classList.add("ytp-autohide"));
  await page.mouse.move(400, 300);
  await page.mouse.move(420, 320);
  const controlsVisible = await page.evaluate(() => {
    const player = document.querySelector("#movie_player");
    const bottom = player?.querySelector(".ytp-chrome-bottom");
    return !!player && !player.classList.contains("ytp-autohide") && !!bottom && getComputedStyle(bottom).opacity === "1";
  });
  if (!controlsVisible) throw new Error("player controls did not appear on pointer move");


  const frameSize = await page.evaluate(() => {
    const p = document.querySelector("#movie_player")?.getBoundingClientRect();
    return p ? { w: Math.round(p.width), h: Math.round(p.height) } : null;
  });
  if (!frameSize) throw new Error("player not found before fullscreen test");
  await page.locator("#movie_player .ytp-fullscreen-button").click({ force: true });
  await page.waitForFunction(() => !!document.fullscreenElement?.classList.contains("resensa-focus-video"), { timeout: 5000 });
  await page.waitForFunction(
    () => {
      const p = document.querySelector("#movie_player")?.getBoundingClientRect();
      return !!p && p.width >= window.innerWidth - 2 && p.height >= window.innerHeight - 2;
    },
    { timeout: 5000 }
  );
  const fsState = await page.evaluate(() => {
    const p = document.querySelector("#movie_player").getBoundingClientRect();
    const c = document.querySelector("#movie_player .ytp-chrome-bottom").getBoundingClientRect();
    const f = document.querySelector(".resensa-focus-frame").getBoundingClientRect();
    return { pw: p.width, ph: p.height, cw: c.right, fw: f.right, iw: window.innerWidth, ih: window.innerHeight };
  });
  if (fsState.cw > fsState.fw + 1) throw new Error("fullscreen controls overflow: " + JSON.stringify(fsState));
  await page.locator("#movie_player .ytp-fullscreen-button").click({ force: true });
  await page.waitForFunction(() => !document.fullscreenElement, { timeout: 5000 });
  await page.waitForFunction(
    (expected) => {
      const p = document.querySelector("#movie_player")?.getBoundingClientRect();
      return !!p && Math.round(p.width) === expected.w && Math.round(p.height) === expected.h;
    },
    frameSize,
    { timeout: 5000 }
  );


  await page.evaluate(() => {
    const root = document.querySelector("#resensa-focus-root");
    const btn = Array.from(root?.querySelectorAll("button") || []).find((b) =>
      (b.textContent || "").includes("Summary")
    );
    if (!btn) throw new Error("Summary button not found in focus mode");
    btn.click();
  });
  await page.waitForFunction(
    () => {
      const root = document.querySelector("#resensa-focus-root");
      return (root?.textContent || "").includes("FAKE E2E SUMMARY");
    },
    { timeout: 30000 }
  );

  await page.waitForFunction(
    () => {
      const w = document.querySelector(".resensa-focus-widget")?.getBoundingClientRect();
      return !!w && w.height >= window.innerHeight - 60;
    },
    undefined,
    { timeout: 3000 }
  );
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await page.evaluate(() => {
    document.querySelector("#resensa-focus-root .resensa-focus-exit")?.click();
  });
  await page.waitForFunction(
    () => {
      const player = document.querySelector("#movie_player");
      return !document.querySelector("#resensa-focus-root") && !!player && !player.closest("#resensa-focus-root");
    },
    { timeout: 10000 }
  );
  await page.waitForFunction(
    () => {
      const p = document.querySelector("#movie_player")?.getBoundingClientRect();
      const c = document.querySelector("#movie_player .ytp-chrome-bottom")?.getBoundingClientRect();
      return !!p && !!c && c.right <= p.right + 1;
    },
    { timeout: 5000 }
  );

  // Placement health: a broken inline slot falls back to the floating launcher.
  await page.evaluate(() => {
    const root = document.getElementById("resensa-extension-root");
    root.style.position = "fixed";
    root.style.left = "20px";
    root.style.top = "80px";
    root.style.width = "300px";
    root.style.zIndex = "999";
  });
  await page.waitForSelector("#resensa-fallback-root button.resensa-fallback-btn", { timeout: 5000 });
  const hiddenState = await page.evaluate(() => {
    const root = document.getElementById("resensa-extension-root");
    return { display: root?.style.display || "" };
  });
  if (hiddenState.display !== "none") {
    throw new Error("broken inline widget was not hidden: " + JSON.stringify(hiddenState));
  }
  await page.evaluate(() => {
    const root = document.getElementById("resensa-extension-root");
    root.style.position = "";
    root.style.left = "";
    root.style.top = "";
    root.style.width = "";
    root.style.zIndex = "";
  });
  await page.waitForFunction(() => !document.querySelector("#resensa-fallback-root"), { timeout: 5000 });
  const restored = await page.evaluate(() => {
    const root = document.getElementById("resensa-extension-root");
    return { display: root?.style.display || "", connected: !!root?.isConnected };
  });
  if (!restored.connected || restored.display === "none") {
    throw new Error("inline widget did not recover: " + JSON.stringify(restored));
  }
  const transcript = state.lastTranscript;
  if (!Array.isArray(transcript) || transcript.length < 3) {
    throw new Error(`transcript was not extracted (segments: ${transcript?.length ?? 0})`);
  }
  console.log(
    `E2E OK: widget mounted, transcript segments=${transcript.length}, summary rendered`
  );
  console.log("first segment:", JSON.stringify(transcript[0]));
} catch (err) {
  failed = true;
  console.error("E2E FAILED:", err instanceof Error ? err.message : err);
} finally {
  await context.close();
  mockServer.close();
}
process.exit(failed ? 1 : 0);
