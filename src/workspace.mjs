import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MARKER = ".agent-shots-workspace";
const SUPPORTED_EXT = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const execFileAsync = promisify(execFile);

const UPSTREAM_REPO = "https://github.com/ParthJadhav/app-store-screenshots.git";
const UPSTREAM_COMMIT = "e58f81961b5fd9e3969c680061f7cfd8f286ae55";
const UPSTREAM_TEMPLATE = ["skills", "app-store-screenshots", "template"];

export function defaultHome() {
  return process.env.AGENT_SHOTS_HOME || path.join(os.homedir(), ".agent-shots");
}

/** Where the pinned upstream checkout is cached (AGENT_SHOTS_HOME/upstream). */
export function cachedTemplateDir(home = defaultHome()) {
  return path.join(home, "upstream", ...UPSTREAM_TEMPLATE);
}

/** Dev convenience: an upstream checkout sitting next to this package. */
export function legacyTemplateDir() {
  return path.resolve(__dirname, "../../app-store-screenshots", ...UPSTREAM_TEMPLATE);
}

export function defaultTemplateDir(home = defaultHome()) {
  return process.env.AGENT_SHOTS_TEMPLATE
    ? path.resolve(process.env.AGENT_SHOTS_TEMPLATE)
    : cachedTemplateDir(home);
}

export function workspaceDir(home = defaultHome()) {
  return path.join(home, "workspace");
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

// Always route child output to stderr (never stdout): the MCP server reserves
// stdout for JSON-RPC, and the CLI keeps stdout for its result payload.
function run(cmd, args, { cwd, log } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const forward = (buf) => {
      const text = buf.toString();
      output += text;
      if (log) log(text.trimEnd());
      else process.stderr.write(text);
    };
    proc.stdout.on("data", forward);
    proc.stderr.on("data", forward);
    proc.on("error", reject);
    proc.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(
            new Error(
              `${cmd} ${args.join(" ")} exited with ${code}${output ? `\n${output.trim().slice(-2000)}` : ""}`,
            ),
          ),
    );
  });
}

export async function isTemplateDir(dir) {
  return (
    (await exists(path.join(dir, "package.json"))) &&
    (await exists(path.join(dir, "src", "components", "editor", "toolbar.tsx")))
  );
}

async function gitHead(dir) {
  try {
    const { stdout } = await execFileAsync("git", ["-C", dir, "rev-parse", "HEAD"]);
    return stdout.trim();
  } catch {
    return null;
  }
}

/**
 * Fetch the upstream editor at the pinned commit into
 * `AGENT_SHOTS_HOME/upstream` (once; reused afterwards). Clones into a unique
 * temp directory and renames it into place, so concurrent first runs cannot
 * leave a half-populated checkout behind.
 */
async function fetchUpstreamCheckout(home, log) {
  const upstream = path.join(home, "upstream");

  if (await gitHead(upstream)) {
    log?.(`Updating editor template to ${UPSTREAM_COMMIT.slice(0, 7)}…`);
    await run("git", ["fetch", "--depth", "1", "origin", UPSTREAM_COMMIT], { cwd: upstream, log });
    await run("git", ["checkout", "--quiet", "FETCH_HEAD"], { cwd: upstream, log });
    return;
  }

  if (await exists(upstream)) {
    throw new Error(
      `${upstream} exists but is not a git checkout. Remove it, or set AGENT_SHOTS_TEMPLATE to an editor template directory.`,
    );
  }

  const tmp = `${upstream}.tmp-${process.pid}-${Date.now()}`;
  log?.(`Fetching editor template (${UPSTREAM_COMMIT.slice(0, 7)}) from ${UPSTREAM_REPO}…`);
  await fs.mkdir(home, { recursive: true });
  await fs.mkdir(tmp, { recursive: true });
  await run("git", ["init", "--quiet"], { cwd: tmp, log });
  await run("git", ["remote", "add", "origin", UPSTREAM_REPO], { cwd: tmp, log });
  await run("git", ["fetch", "--depth", "1", "origin", UPSTREAM_COMMIT], { cwd: tmp, log });
  await run("git", ["checkout", "--quiet", "FETCH_HEAD"], { cwd: tmp, log });

  try {
    await fs.rename(tmp, upstream);
  } catch (err) {
    // Another process may have completed the fetch first; use its checkout.
    if (!(await isTemplateDir(path.join(upstream, ...UPSTREAM_TEMPLATE)))) throw err;
  }
}

/**
 * Resolve the editor template directory without mutating anything. Reports
 * whether it is already available and where it comes from; used by `doctor`.
 */
export async function templateStatus({ home } = {}) {
  const env = process.env.AGENT_SHOTS_TEMPLATE;
  if (env) {
    const dir = path.resolve(env);
    return { ok: await isTemplateDir(dir), path: dir, source: "AGENT_SHOTS_TEMPLATE" };
  }
  const legacy = legacyTemplateDir();
  if (await isTemplateDir(legacy)) {
    return { ok: true, path: legacy, source: "local checkout" };
  }
  const cached = cachedTemplateDir(home || defaultHome());
  if (await isTemplateDir(cached)) {
    return { ok: true, path: cached, source: "cached" };
  }
  return {
    ok: true,
    path: cached,
    source: `not cached yet (fetched from GitHub on first render at ${UPSTREAM_COMMIT.slice(0, 7)})`,
  };
}

/**
 * Resolve the editor template, fetching the pinned upstream checkout when no
 * local template is configured or available.
 */
export async function resolveTemplateDir({ home, templateDir, log } = {}) {
  const root = home || defaultHome();
  if (templateDir) return path.resolve(templateDir);

  const env = process.env.AGENT_SHOTS_TEMPLATE;
  if (env) {
    const dir = path.resolve(env);
    if (!(await isTemplateDir(dir))) {
      throw new Error(`AGENT_SHOTS_TEMPLATE is not an editor template directory: ${dir}`);
    }
    return dir;
  }

  const legacy = legacyTemplateDir();
  if (await isTemplateDir(legacy)) return legacy;

  const cached = cachedTemplateDir(root);
  if (await isTemplateDir(cached)) {
    if ((await gitHead(path.join(root, "upstream"))) !== UPSTREAM_COMMIT) {
      try {
        await fetchUpstreamCheckout(root, log);
      } catch (err) {
        log?.(`Using cached editor template; update failed: ${err.message}`);
      }
    }
    return cached;
  }

  await fetchUpstreamCheckout(root, log);
  if (!(await isTemplateDir(cached))) {
    throw new Error(
      `Fetched ${UPSTREAM_REPO} but the template is missing at ${cached}. Set AGENT_SHOTS_TEMPLATE to a local template directory.`,
    );
  }
  return cached;
}

// The export button is the only UI hook we rely on. Add a stable test id to
// our private workspace copy (never the upstream template).
async function patchExportTestId(ws) {
  const file = path.join(ws, "src", "components", "editor", "toolbar.tsx");
  if (!(await exists(file))) return;
  let src = await fs.readFile(file, "utf8");
  if (src.includes('data-testid="export-bundle"')) return;
  const anchor = "onClick={props.onExport}";
  if (!src.includes(anchor)) {
    throw new Error("Could not locate export button in toolbar.tsx to add data-testid");
  }
  src = src.replace(anchor, `${anchor}\n          data-testid="export-bundle"`);
  await fs.writeFile(file, src);
}

/**
 * Prepare a persistent private workspace holding a copy of the upstream editor.
 * Created once (template copy + npm install), reused across renders so the
 * Next.js `.next` cache stays warm. Never touches the user's own project.
 */
export async function ensureWorkspace({ home, templateDir, log } = {}) {
  const root = home || defaultHome();
  const ws = workspaceDir(root);
  const marker = path.join(ws, MARKER);

  if (!(await exists(marker))) {
    const template = await resolveTemplateDir({ home: root, templateDir, log });
    if (!(await isTemplateDir(template))) {
      throw new Error(
        `Editor template not found at ${template}. Set AGENT_SHOTS_TEMPLATE to the template directory.`,
      );
    }
    log?.(`Preparing workspace at ${ws}`);
    await fs.mkdir(ws, { recursive: true });
    await fs.cp(template, ws, {
      recursive: true,
      force: true,
      filter: (src) => {
        const base = path.basename(src);
        return base !== "node_modules" && base !== ".next" && base !== ".git";
      },
    });
    await fs.writeFile(marker, new Date().toISOString());
  }

  await fs.mkdir(path.join(ws, "public", "screenshots", "uploaded"), { recursive: true });

  if (!(await exists(path.join(ws, "node_modules", "next")))) {
    log?.("Installing editor dependencies (one-time)…");
    await run(
      "npm",
      ["install", "--legacy-peer-deps", "--include=dev", "--no-audit", "--no-fund"],
      { cwd: ws, log },
    );
  }

  await patchExportTestId(ws);
  return ws;
}

/**
 * Serialize renders that share one workspace. Concurrent CLI/MCP calls would
 * otherwise fight over app-store-screenshots.json and the Next dev `.next`
 * cache. A stale lock (crashed process) is reaped after `staleMs`.
 */
export async function withWorkspaceLock(
  ws,
  fn,
  { timeoutMs = 15 * 60 * 1000, staleMs = 30 * 60 * 1000, log } = {},
) {
  const lockPath = path.join(ws, ".agent-shots.lock");
  const start = Date.now();
  let handle = null;

  while (!handle) {
    try {
      handle = await fs.open(lockPath, "wx");
      await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      try {
        const stat = await fs.stat(lockPath);
        if (Date.now() - stat.mtimeMs > staleMs) {
          await fs.unlink(lockPath).catch(() => {});
          continue;
        }
      } catch {
        // lock vanished between open and stat; retry immediately
      }
      if (Date.now() - start > timeoutMs) {
        throw new Error(`Timed out waiting for the workspace lock (${lockPath})`);
      }
      log?.("Another render is in progress; waiting…");
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  try {
    return await fn();
  } finally {
    await handle.close().catch(() => {});
    await fs.unlink(lockPath).catch(() => {});
  }
}

export async function writeDeck(ws, project) {
  const pretty = JSON.stringify(project, null, 2) + "\n";
  await fs.writeFile(path.join(ws, "app-store-screenshots.json"), pretty, "utf8");
}

/**
 * Copy a local screenshot into the workspace's public uploads dir, hashing it
 * the same way the editor's /api/upload route does. Returns the public URL.
 */
export async function copyAsset(ws, localPath) {
  const abs = path.resolve(localPath);
  const ext = path.extname(abs).toLowerCase();
  if (!SUPPORTED_EXT.has(ext)) {
    throw new Error(`Unsupported screenshot format "${ext}" (${localPath}); use png, jpg, or webp`);
  }
  const data = await fs.readFile(abs);
  const hash = createHash("sha1").update(data).digest("hex").slice(0, 16);
  const filename = `${hash}${ext === ".jpeg" ? ".jpg" : ext}`;
  const dir = path.join(ws, "public", "screenshots", "uploaded");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, filename), data);
  return `/screenshots/uploaded/${filename}`;
}

export function findFreePort(start = 3457) {
  return new Promise((resolve, reject) => {
    const tryPort = (port) => {
      const srv = net.createServer();
      srv.unref();
      srv.once("error", () => tryPort(port + 1));
      srv.listen(port, "127.0.0.1", () => {
        const { port: actual } = srv.address();
        srv.close(() => resolve(actual));
      });
    };
    try {
      tryPort(start);
    } catch (err) {
      reject(err);
    }
  });
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: "GET" });
      if (res.status < 500) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

export async function startServer(ws, { port, log, timeoutMs = 120000 } = {}) {
  const env = {
    ...process.env,
    NODE_ENV: "development",
    NEXT_TELEMETRY_DISABLED: "1",
  };
  const proc = spawn(
    "node",
    ["node_modules/next/dist/bin/next", "dev", "-p", String(port), "-H", "127.0.0.1"],
    { cwd: ws, env, stdio: ["ignore", "pipe", "pipe"] },
  );

  let output = "";
  const onData = (buf) => {
    const text = buf.toString();
    output += text;
    log?.(text.trimEnd());
  };
  proc.stdout.on("data", onData);
  proc.stderr.on("data", onData);
  proc.on("error", (err) => {
    output += `\n[spawn error] ${err.message}`;
  });

  const url = `http://127.0.0.1:${port}`;
  try {
    await waitForHttp(url, timeoutMs);
  } catch (err) {
    proc.kill("SIGTERM");
    throw new Error(
      `Editor server failed to start on ${url}.\n${output.slice(-3000)}`,
    );
  }

  return {
    url,
    output: () => output,
    async stop() {
      if (proc.exitCode !== null) return;
      proc.kill("SIGTERM");
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 3000);
        proc.once("exit", () => {
          clearTimeout(t);
          resolve();
        });
      });
    },
  };
}
