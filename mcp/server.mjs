#!/usr/bin/env node
// MCP (Model Context Protocol) server exposing agent-shots as tools.
// Speaks JSON-RPC over stdio. All diagnostics go to stderr so stdout stays
// protocol-clean.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  generateScreenshots,
  DEVICES,
  LAYOUTS,
  THEMES,
  CANVAS,
  EXPORT_SIZES,
} from "../src/index.mjs";

const log = (msg) => process.stderr.write(`${msg}\n`);

const server = new McpServer({ name: "agent-shots", version: "0.1.0" });

const localizedText = z.union([z.string(), z.record(z.string(), z.string())]);

const slideSchema = z
  .object({
    id: z.string().optional(),
    layout: z.enum(LAYOUTS).optional(),
    headline: localizedText,
    label: localizedText.optional(),
    screenshot: z.string().optional(),
    screenshotSecondary: z.string().optional(),
    inverted: z.boolean().optional(),
  })
  .strict();

const manifestSchema = z
  .object({
    appName: z.string().min(1),
    device: z.enum(DEVICES).optional(),
    orientation: z.enum(["portrait", "landscape"]).optional(),
    theme: z.enum(THEMES).optional(),
    connectedCanvas: z.boolean().optional(),
    locales: z.array(z.string()).optional(),
    locale: z.string().optional(),
    appIcon: z.string().optional(),
    slides: z.array(slideSchema).min(1),
  })
  .strict();

server.registerTool(
  "generate_screenshots",
  {
    title: "Generate App Store / Google Play screenshots",
    description:
      "Render marketing screenshots headlessly from a deck manifest and raw app screenshots. " +
      "Returns the generated PNG paths plus a JSON summary (count, sizes, missing assets). " +
      "Requires Node and Google Chrome on the same machine as this server.",
    inputSchema: {
      manifest: manifestSchema,
      outDir: z
        .string()
        .optional()
        .describe("Absolute output directory. Defaults to <baseDir>/screenshots-out."),
      baseDir: z
        .string()
        .optional()
        .describe("Base directory for relative screenshot paths. Defaults to the server cwd."),
      zip: z.boolean().optional().describe("Also write <outDir>/bundle.zip."),
      device: z.enum(DEVICES).optional().describe("Override the manifest device."),
      locales: z.array(z.string()).optional().describe("Override the manifest locales."),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async (args) => {
    try {
      const summary = await generateScreenshots({ ...args, log });
      return {
        content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: `agent-shots error: ${err.message}` }],
      };
    }
  },
);

server.registerTool(
  "list_devices",
  {
    title: "List supported devices",
    description:
      "List the devices, layouts, and themes agent-shots supports, with canvas dimensions and required export sizes.",
    inputSchema: {},
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async () => {
    const devices = Object.fromEntries(
      DEVICES.map((device) => [
        device,
        {
          canvas: CANVAS[device],
          sizes: (EXPORT_SIZES[device] || []).map((s) => `${s.w}x${s.h}`),
        },
      ]),
    );
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ devices, layouts: LAYOUTS, themes: THEMES }, null, 2),
        },
      ],
    };
  },
);

process.on("uncaughtException", (err) => {
  log(`agent-shots mcp fatal: ${err?.stack || err}`);
  process.exit(1);
});
process.on("unhandledRejection", (err) => {
  log(`agent-shots mcp fatal: ${err?.stack || err}`);
  process.exit(1);
});

const transport = new StdioServerTransport();
await server.connect(transport);
log("agent-shots MCP server ready (stdio)");
