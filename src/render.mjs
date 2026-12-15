import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { chromium } from "playwright-core";
import { findFreePort, startServer } from "./workspace.mjs";

const CANDIDATE_CHROME = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function launchBrowser() {
  const attempts = [{ channel: "chrome" }];
  const explicit = process.env.CHROME_PATH;
  if (explicit) attempts.push({ executablePath: explicit });
  for (const candidate of CANDIDATE_CHROME) {
    if (await exists(candidate)) {
      attempts.push({ executablePath: candidate });
      break;
    }
  }
  let lastErr;
  for (const options of attempts) {
    try {
      return await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
        ...options,
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Could not launch Chrome. Install Google Chrome, set CHROME_PATH, or run "npx playwright install chromium".\n${lastErr?.message || ""}`,
  );
}

/**
 * Render an already-written deck by driving the real editor in headless Chrome
 * and capturing the exported zip. Assumes the deck is written to the workspace.
 *
 * Returns { files: [{ rel, path, bytes }], consoleErrors }.
 */
export async function renderWorkspace({
  workspace,
  url,
  server,
  outDir,
  log,
  timeoutMs = 300000,
}) {
  await fs.mkdir(outDir, { recursive: true });

  const browser = await launchBrowser();
  const consoleErrors = [];
  const missingAssets = [];
  const tmpZip = path.join(os.tmpdir(), `agent-shots-${process.pid}-${Date.now()}.zip`);

  try {
    const context = await browser.newContext({
      acceptDownloads: true,
      viewport: { width: 1600, height: 1000 },
    });
    const page = await context.newPage();
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      // Generic resource errors are re-reported with URLs via the response hook.
      if (/Failed to load resource/i.test(text)) return;
      consoleErrors.push(text);
    });
    page.on("pageerror", (err) => consoleErrors.push(String(err)));
    page.on("response", (res) => {
      if (res.status() !== 404) return;
      const url = res.url();
      if (/\/favicon\.ico$/.test(url)) return;
      missingAssets.push(url);
    });

    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180000 });

    const exportBtn = page.locator('[data-testid="export-bundle"]');
    await exportBtn.waitFor({ state: "visible", timeout: 180000 });
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="export-bundle"]');
        return !!el && !el.hasAttribute("disabled");
      },
      undefined,
      { timeout: 180000 },
    );

    log?.("Triggering export…");
    const downloadPromise = page.waitForEvent("download", { timeout: timeoutMs });
    await exportBtn.click();
    const download = await downloadPromise;
    await download.saveAs(tmpZip);

    const files = await extractZip(tmpZip, outDir);
    return { files, consoleErrors, missingAssets };
  } catch (err) {
    const detail = [...consoleErrors, ...missingAssets.map((u) => `404 ${u}`)].slice(-10).join("\n");
    throw new Error(`${err.message}${detail ? `\nEditor console:\n${detail}` : ""}`);
  } finally {
    await browser.close().catch(() => {});
    await fs.unlink(tmpZip).catch(() => {});
    if (server) await server.stop().catch(() => {});
  }
}

async function extractZip(zipPath, outDir) {
  const zip = await JSZip.loadAsync(await fs.readFile(zipPath));
  const files = [];
  for (const [rel, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const data = await entry.async("nodebuffer");
    const dest = path.join(outDir, rel);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, data);
    files.push({ rel, path: dest, bytes: data.length });
  }
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return files;
}

/**
 * Convenience: start the editor server for a prepared workspace, render, stop.
 */
export async function render({ workspace, outDir, log }) {
  const port = await findFreePort();
  const server = await startServer(workspace, { port, log });
  return renderWorkspace({ workspace, url: server.url, server, outDir, log });
}
