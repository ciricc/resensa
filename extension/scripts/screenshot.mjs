#!/usr/bin/env node
/**
 * Renders the preview mockup page (mock YouTube page + real English widget UI)
 * and saves a screenshot for README / landing.
 *
 * Usage:
 *   pnpm screenshot                 # -> ../docs/screenshot.png
 *   SCREENSHOT_OUT=/tmp/preview.png pnpm screenshot
 *   CHROMIUM_PATH=... pnpm screenshot
 */
import path from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const targets = process.env.SCREENSHOT_OUT
  ? [{ lang: process.env.SCREENSHOT_LANG ?? "ru", out: process.env.SCREENSHOT_OUT }]
  : [
      { lang: "ru", out: path.resolve(root, "..", "docs", "screenshot.png") },
      { lang: "en", out: path.resolve(root, "..", "docs", "screenshot-en.png") },
    ];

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

const server = await createServer({
  root,
  configFile: path.resolve(root, "vite.config.ts"),
  logLevel: "silent",
  server: { port: 5199, strictPort: false },
});
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls?.local?.[0] ?? "http://localhost:5199/";
  const url = new URL("mockup.html", base).toString();

  browser = await chromium.launch({ headless: true, executablePath });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 840 },
    deviceScaleFactor: 2,
  });
  for (const target of targets) {
    const page = await context.newPage();
    await page.goto(`${url}?lang=${target.lang}`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    mkdirSync(path.dirname(target.out), { recursive: true });
    await page.screenshot({ path: target.out });
    console.log(`saved ${target.out} (${target.lang})`);
    await page.close();
  }
} finally {
  if (browser) await browser.close();
  await server.close();
}
