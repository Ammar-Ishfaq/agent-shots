import path from "node:path";
import { buildProject, validateManifest } from "./deck-builder.mjs";
import { getExportSizes, detectPlatform } from "./devices.mjs";
import { ensureWorkspace, writeDeck, copyAsset, withWorkspaceLock } from "./workspace.mjs";
import { render } from "./render.mjs";
import { zipDir } from "./zip.mjs";

function isLocalPath(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !value.startsWith("/") &&
    !value.startsWith("data:") &&
    !/^https?:\/\//.test(value)
  );
}

/**
 * The shared execution path used by the CLI, the MCP server, and any API
 * backend: build a deck, render it headlessly, and return a summary.
 *
 * @param {object} args
 * @param {object} args.manifest       Deck manifest (see schema/deck.schema.json).
 * @param {string} [args.outDir]       Output directory (default <baseDir>/screenshots-out).
 * @param {string} [args.baseDir]      Base dir for relative screenshot paths (default cwd).
 * @param {boolean} [args.zip]         Also write <outDir>/bundle.zip.
 * @param {string} [args.device]       Override the manifest device.
 * @param {string[]} [args.locales]    Override the manifest locales.
 * @param {(msg: string) => void} [args.log]  Progress sink (must not be stdout).
 */
export async function generateScreenshots({
  manifest,
  outDir,
  baseDir,
  zip = false,
  device,
  locales,
  log,
} = {}) {
  const m = structuredClone(manifest || {});
  if (device) m.device = device;
  if (locales && locales.length) m.locales = locales;

  // Fail fast before touching the workspace.
  validateManifest(m);

  const workspace = await ensureWorkspace({ log });
  const base = path.resolve(baseDir || process.cwd());

  const assetUrls = new Map();
  for (const slide of m.slides) {
    for (const key of ["screenshot", "screenshotSecondary"]) {
      const value = slide[key];
      if (!isLocalPath(value) || assetUrls.has(value)) continue;
      const abs = path.isAbsolute(value) ? value : path.resolve(base, value);
      assetUrls.set(value, await copyAsset(workspace, abs));
    }
  }

  const project = buildProject(m, {
    resolveAsset: (localPath) => {
      const url = assetUrls.get(localPath);
      if (!url) throw new Error(`Screenshot was not prepared: ${localPath}`);
      return url;
    },
  });
  const dest = path.resolve(outDir || path.join(base, "screenshots-out"));

  // Hold the workspace lock across deck write, server start, and export so
  // concurrent renders cannot corrupt shared state.
  const { files, consoleErrors, missingAssets, bundle } = await withWorkspaceLock(
    workspace,
    async () => {
      await writeDeck(workspace, project);
      const result = await render({ workspace, outDir: dest, log });
      let bundlePath = null;
      if (zip && result.files.length) {
        bundlePath = path.join(dest, "bundle.zip");
        await zipDir(dest, bundlePath);
      }
      return { ...result, bundle: bundlePath };
    },
    { log },
  );

  const sizes = getExportSizes(project.device, project.orientation);
  return {
    ok: files.length > 0,
    appName: project.appName,
    device: project.device,
    platform: detectPlatform(project.device),
    orientation: project.orientation,
    locales: project.locales,
    slides: project.slidesByDevice[project.device].length,
    sizes: sizes.map((s) => `${s.w}x${s.h}`),
    count: files.length,
    outDir: dest,
    files: files.map((f) => f.rel),
    bundle,
    consoleErrors,
    missingAssets,
  };
}
