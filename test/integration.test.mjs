import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateScreenshots } from "../src/index.mjs";
import { getExportSizes } from "../src/devices.mjs";

const E2E = process.env.AGENT_SHOTS_E2E === "1";
const here = path.dirname(fileURLToPath(import.meta.url));

test("full render produces exact-size PNGs", { skip: !E2E }, async () => {
  const manifestPath = path.join(here, "..", "examples", "habitly", "deck.json");
  const baseDir = path.dirname(manifestPath);
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  const outDir = path.join(os.tmpdir(), `agent-shots-e2e-${Date.now()}`);

  const summary = await generateScreenshots({ manifest, baseDir, outDir, zip: true });

  const sizes = getExportSizes(summary.device, summary.orientation);
  assert.equal(summary.ok, true);
  assert.equal(summary.count, sizes.length * manifest.slides.length);
  assert.deepEqual(summary.missingAssets, []);
  assert.ok(summary.bundle);

  for (const rel of summary.files) {
    const dims = rel.match(/(\d+)x(\d+)\//);
    assert.ok(dims, `no dimensions in ${rel}`);
    const [w, h] = [Number(dims[1]), Number(dims[2])];
    const buf = await fs.readFile(path.join(outDir, rel));
    assert.equal(buf.readUInt32BE(16), w, `${rel} width`);
    assert.equal(buf.readUInt32BE(20), h, `${rel} height`);
    assert.ok(buf.length > 5000, `${rel} looks blank (${buf.length} bytes)`);
  }
});
