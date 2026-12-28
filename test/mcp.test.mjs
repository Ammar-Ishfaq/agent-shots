import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const E2E = process.env.AGENT_SHOTS_E2E === "1";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function withClient(fn, entry = [path.join(root, "mcp", "server.mjs")]) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: entry,
    cwd: root,
    env: { ...process.env },
    stderr: "pipe",
  });
  const client = new Client({ name: "agent-shots-test", version: "0.0.0" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

test("MCP server exposes tools and device metadata", async () => {
  await withClient(async (client) => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["generate_screenshots", "list_devices"]);
    for (const tool of tools) {
      assert.equal(tool.inputSchema.type, "object", tool.name);
      for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
        assert.equal(typeof tool.annotations[hint], "boolean", `${tool.name} ${hint}`);
      }
    }

    const res = await client.callTool({ name: "list_devices", arguments: {} });
    assert.equal(res.isError, undefined);
    const text = res.content.find((c) => c.type === "text")?.text || "";
    const data = JSON.parse(text);
    assert.ok(data.devices.iphone);
    assert.ok(data.devices.iphone.sizes.includes("1320x2868"));
    assert.ok(data.layouts.includes("device-bottom"));
  });
});

test("`agent-shots mcp` starts the same server", async () => {
  await withClient(async (client) => {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 2);
  }, [path.join(root, "bin", "agent-shots.mjs"), "mcp"]);
});

test("MCP generate_screenshots renders a deck", { skip: !E2E }, async () => {
  await withClient(async (client) => {
    const baseDir = path.join(root, "examples", "habitly");
    const outDir = path.join(os.tmpdir(), `agent-shots-mcp-${Date.now()}`);
    const manifest = {
      appName: "Habitly",
      device: "iphone",
      slides: [
        { layout: "hero", headline: "Meet your\nhabits", screenshot: "./shots/01.png" },
        { layout: "no-device", headline: "And so\nmuch more." },
      ],
    };
    const res = await client.callTool({
      name: "generate_screenshots",
      arguments: { manifest, baseDir, outDir, zip: true },
    });
    assert.equal(res.isError, undefined, res.content?.[0]?.text);
    const summary = JSON.parse(res.content.find((c) => c.type === "text").text);
    assert.equal(summary.ok, true);
    assert.equal(summary.count, 8); // 4 sizes x 2 slides
    assert.deepEqual(summary.missingAssets, []);
    assert.ok(summary.bundle);
  });
});
