#!/usr/bin/env node
import { promises as fs } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import {
  generateScreenshots,
  ManifestError,
} from "../src/index.mjs";
import {
  defaultHome,
  workspaceDir,
  templateStatus,
} from "../src/workspace.mjs";

const USAGE = `agent-shots — headless App Store / Google Play screenshot generator

Usage:
  agent-shots render -m <deck.json> -o <out-dir> [options]
  agent-shots doctor
  agent-shots mcp        Start the MCP server (stdio)

Render options:
  -m, --manifest <file>   Deck manifest JSON (required). {"-" reads stdin.}
  -o, --out <dir>         Output directory for PNGs (default: ./screenshots-out)
      --device <device>   Override device: iphone | ipad | android |
                          android-7 | android-10 | feature-graphic
      --locales <list>    Override locales, comma separated (e.g. en,de)
      --zip               Also write the raw export bundle to <out>/bundle.zip
      --json              Print a machine-readable JSON summary to stdout
      --keep               (no-op; workspace is always persistent)
  -h, --help              Show this help
  -v, --version           Show version

Environment:
  CHROME_PATH               Path to a Chrome/Chromium binary
  AGENT_SHOTS_HOME          Workspace root (default: ~/.agent-shots)
  AGENT_SHOTS_TEMPLATE      Use an existing editor template directory
                            (default: the pinned upstream checkout is fetched
                            into AGENT_SHOTS_HOME/upstream on first render)

Example:
  agent-shots render -m deck.json -o out --zip --json
`;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    switch (a) {
      case "--json": args.json = true; break;
      case "--zip": args.zip = true; break;
      case "--keep": args.keep = true; break;
      case "-h":
      case "--help": args.help = true; break;
      case "-v":
      case "--version": args.version = true; break;
      case "-m":
      case "--manifest": args.manifest = argv[++i]; break;
      case "-o":
      case "--out": args.out = argv[++i]; break;
      case "--device": args.device = argv[++i]; break;
      case "--locales":
        args.locales = String(argv[++i] || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        break;
      default:
        if (a.startsWith("-")) throw new UsageError(`Unknown option: ${a}`);
        args._.push(a);
    }
  }
  return args;
}

class UsageError extends Error {}

async function readManifest(file) {
  let raw;
  if (!file || file === "-") {
    raw = await new Promise((resolve, reject) => {
      let data = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (c) => (data += c));
      process.stdin.on("end", () => resolve(data));
      process.stdin.on("error", reject);
    });
  } else {
    raw = await fs.readFile(path.resolve(file), "utf8");
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new UsageError(`Manifest is not valid JSON: ${err.message}`);
  }
}

// Progress always goes to stderr so stdout stays a clean result payload.
function logFactory() {
  return (msg) => process.stderr.write(`${msg}\n`);
}

async function cmdRender(args) {
  if (!args.manifest && args._.length === 0 && !process.stdin.isTTY) {
    args.manifest = "-";
  }
  if (!args.manifest) throw new UsageError("Missing -m/--manifest <deck.json>");
  const manifestPath = args.manifest === "-" ? null : path.resolve(args.manifest);
  const baseDir = manifestPath ? path.dirname(manifestPath) : process.cwd();
  const log = logFactory();

  const manifest = await readManifest(manifestPath);
  const summary = await generateScreenshots({
    manifest,
    outDir: args.out,
    baseDir,
    zip: !!args.zip,
    device: args.device,
    locales: args.locales,
    log,
  });

  if (args.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    console.log(
      `Rendered ${summary.count} image${summary.count === 1 ? "" : "s"} for ${summary.appName} ` +
        `(${summary.device}, ${summary.orientation}) into ${summary.outDir}`,
    );
    for (const f of summary.files) console.log(`  ${f}`);
    if (summary.bundle) console.log(`  bundle: ${summary.bundle}`);
    if (summary.missingAssets.length) {
      console.log(`\n${summary.missingAssets.length} asset(s) returned 404:`);
      for (const u of summary.missingAssets.slice(0, 5)) console.log(`  ${u}`);
    }
    if (summary.consoleErrors.length) {
      console.log(`\n${summary.consoleErrors.length} console error(s) reported by the editor:`);
      for (const e of summary.consoleErrors.slice(0, 5)) console.log(`  ${e}`);
    }
  }

  if (!summary.count) {
    throw new Error("Export produced no files");
  }
}

async function cmdDoctor() {
  const checks = [];
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  checks.push(["node >= 18", nodeMajor >= 18, process.versions.node]);

  let playwrightVersion = "missing";
  try {
    const pkg = await import("playwright-core/package.json", { with: { type: "json" } });
    playwrightVersion = pkg.default.version;
  } catch {
    // keep missing
  }
  checks.push(["playwright-core", playwrightVersion !== "missing", playwrightVersion]);

  const chromeCandidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  let chrome = null;
  for (const c of chromeCandidates) {
    try {
      await fs.access(c);
      chrome = c;
      break;
    } catch {
      // continue
    }
  }
  checks.push(["chrome binary", !!chrome, chrome || "not found (set CHROME_PATH)"]);

  let gitVersion = null;
  try {
    gitVersion = execFileSync("git", ["--version"], { encoding: "utf8" }).trim();
  } catch {
    // missing
  }
  checks.push([
    "git (first-run template fetch)",
    !!gitVersion,
    gitVersion || "not found (needed to fetch the editor template)",
  ]);

  const status = await templateStatus({ home: defaultHome() });
  checks.push(["editor template", status.ok, `${status.path} (${status.source})`]);

  const ws = workspaceDir(defaultHome());
  let hasWorkspace = false;
  try {
    await fs.access(path.join(ws, "node_modules", "next"));
    hasWorkspace = true;
  } catch {
    // missing
  }
  checks.push([
    "workspace prepared",
    true,
    hasWorkspace ? ws : `${ws} (created on first render)`,
  ]);

  let ok = true;
  for (const [name, pass, detail] of checks) {
    if (!pass) ok = false;
    console.log(`${pass ? "✓" : "✗"} ${name}: ${detail}`);
  }
  if (!ok) process.exitCode = 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args._[0] === "help") {
    process.stdout.write(USAGE);
    return;
  }
  if (args.version) {
    const pkg = JSON.parse(
      await fs.readFile(new URL("../package.json", import.meta.url), "utf8"),
    );
    console.log(pkg.version);
    return;
  }

  const command = args._[0] || "render";
  if (command === "render") await cmdRender(args);
  else if (command === "doctor") await cmdDoctor();
  else if (command === "mcp") await import("../mcp/server.mjs");
  else throw new UsageError(`Unknown command: ${command}`);
}

main().catch((err) => {
  const jsonMode = process.argv.includes("--json");
  if (jsonMode) {
    process.stdout.write(
      `${JSON.stringify(
        { ok: false, error: err.message, issues: err.issues || undefined },
        null,
        2,
      )}\n`,
    );
  } else {
    console.error(`\nError: ${err.message}`);
  }
  if (err instanceof UsageError || err instanceof ManifestError) {
    if (!jsonMode) console.error(`\n${USAGE}`);
    process.exit(2);
  }
  process.exit(1);
});
