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
          { role: "assistant", content: "FAKE E2E SUMMARY" },
        ],
      };
      state.conversations.set(id, conv);
      return sse(res, [
        ["conversation", { id }],
        ["tool", { id: "call-1", name: "mcp__brave_search_http__brave_web_search", phase: "start", args: '{"query":"e2e"}' }],
        ["tool", { id: "call-1", name: "mcp__brave_search_http__brave_web_search", phase: "end", isError: false, durationMs: 42, result: "ok" }],
        ["token", { text: "FAKE " }],
        ["token", { text: "E2E SUMMARY" }],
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
