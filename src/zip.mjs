import { promises as fs } from "node:fs";
import path from "node:path";
import JSZip from "jszip";

// Zip everything under `dir` (skipping an existing bundle.zip) into `zipPath`.
export async function zipDir(dir, zipPath) {
  const zip = new JSZip();
  async function walk(current) {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(current, entry.name);
      const rel = path.relative(dir, abs).split(path.sep).join("/");
      if (rel === "bundle.zip") continue;
      if (entry.isDirectory()) await walk(abs);
      else zip.file(rel, await fs.readFile(abs));
    }
  }
  await walk(dir);
  await fs.writeFile(zipPath, await zip.generateAsync({ type: "nodebuffer" }));
}
