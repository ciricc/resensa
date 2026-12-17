#!/usr/bin/env node
/**
 * Browser smoke test for the Program Settings UI.
 *
 * Spawns the real Resensa Program binary against a temp data dir and a fake
 * harness, opens the embedded UI in headless Chromium and walks through the
 * main interactions (presets, model combobox, confirm dialog).
 *
 * Usage: make build && cd web && pnpm test:ui
 * Override the browser: CHROMIUM_PATH=/path/to/chromium pnpm test:ui
 */
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const binary = path.resolve(__dirname, "..", "..", "bin", "resensa-server");
if (!existsSync(binary)) {
  console.error("bin/resensa-server not found. Run `make build` first.");
  process.exit(1);
}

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

const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });

const dir = mkdtempSync(path.join(tmpdir(), "resensa-ui-"));
const fakePi = path.join(dir, "fake-pi");
writeFileSync(
  fakePi,
  `#!/bin/sh
if [ "$1" = "--version" ]; then echo "0.9.0-fake"; exit 0; fi
if [ "$1" = "--list-models" ]; then
  printf "provider  model   context\\n"
  printf "anthropic claude-sonnet 200K\\n"
  printf "openai gpt-5-mini 128K\\n"
  exit 0
fi
exit 0
`,
  { mode: 0o755 }
);
chmodSync(fakePi, 0o755);

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const program = spawn(binary, [], {
  env: {
    ...process.env,
    RESENSA_DATA_DIR: dir,
    RESENSA_PORT: String(port),
    RESENSA_NO_OPEN: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let programLog = "";
program.stdout.on("data", (d) => (programLog += d));
program.stderr.on("data", (d) => (programLog += d));

const fail = (msg) => {
  console.error("UI E2E FAILED:", msg);
  console.error("--- program log ---\n" + programLog);
  process.exitCode = 1;
};

async function waitForProgram() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${base}/api/v1/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Program did not start");
}

let browser;
try {
  await waitForProgram();
  // Point the config at the fake harness.
  await fetch(`${base}/api/v1/settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ harnessPath: fakePi }),
  });

  browser = await chromium.launch({ headless: true, executablePath });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  await page.locator("#preset-name").waitFor();

  // --- Presets: create a new preset via the editor
  await page.getByRole("button", { name: "New preset" }).click();
  await page.locator("#preset-name").fill("Short brief");
  await page.locator("#preset-prompt").fill("Summarize briefly. ");
  await page.getByRole("button", { name: "{{ts:MM:SS}}" }).click();
  const promptValue = await page.locator("#preset-prompt").inputValue();
  if (promptValue !== "Summarize briefly. {{ts:MM:SS}}") {
    throw new Error("chip insert failed: " + promptValue);
  }
  await page.locator("#preset-name").press("Enter");
  await page.getByText("Preset saved").waitFor();
  await page.getByRole("button", { name: /Short brief/ }).waitFor();

  // --- Preset combobox: search and switch back
  await page.getByRole("button", { name: /Short brief/ }).click();
  await page.getByPlaceholder("Search presets…").fill("summ");
  await page.getByRole("button", { name: /Summary/ }).click();
  await page.locator("#preset-name").waitFor();
  if ((await page.locator("#preset-name").inputValue()) !== "Summary") {
    throw new Error("preset switch via combobox failed");
  }

  // --- Harness: searchable model combobox + save
  await page.getByRole("button", { name: "Harness", exact: true }).click();
  await page.locator("#harness-path").waitFor();
  await page.locator("#model-trigger").click();
  await page.getByPlaceholder("Search models…").fill("gpt");
  await page.getByRole("button", { name: /gpt-5-mini/ }).click();
  await page.locator("#thinking-trigger").click();
  await page.getByPlaceholder("Search levels…").fill("hi");
  await page.getByRole("button", { name: "high", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved", { exact: true }).last().waitFor();

  await page.reload({ waitUntil: "networkidle" });
  await page.locator("#harness-path").waitFor();
  await page.getByRole("button", { name: /gpt-5-mini/ }).waitFor();
  const thinkingText = (await page.locator("#thinking-trigger").innerText()).trim();
  if (thinkingText !== "high") throw new Error("thinking not saved: " + thinkingText);

  // --- Data: confirm dialog
  await page.getByRole("button", { name: "Data", exact: true }).click();
  await page.getByRole("button", { name: "Delete all conversations" }).click();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });

  // --- Language switch: stored in Program settings and survives reload
  await page.locator("#language-trigger").click();
  await page.getByPlaceholder("Search…").fill("Рус");
  await page.getByRole("button", { name: /Русский/ }).click();
  await page.getByRole("button", { name: "Пресеты", exact: true }).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Пресеты", exact: true }).waitFor();
  await page.getByRole("button", { name: "Харнес", exact: true }).click();
  await page.getByText("Уровень размышления").waitFor();
  await page.getByText("Скиллы").first().waitFor();
  await page.getByText("MCP-инструменты").first().waitFor();

  if (errors.length) throw new Error("console errors: " + JSON.stringify(errors));
  console.log("UI E2E OK: presets, model, thinking, dialog, language switch");
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
} finally {
  if (browser) await browser.close();
  program.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 200));
  rmSync(dir, { recursive: true, force: true });
}
