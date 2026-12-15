---
name: agent-shots
description: Generate App Store and Google Play marketing screenshots headlessly. Use when asked to create, render, or export store screenshots / listing images for iOS or Android, or to produce phone/tablet mockup slides from app screenshots. Triggers on app store screenshots, play store screenshots, listing images, marketing assets, phone mockup, feature graphic, screenshot generator.
---

# agent-shots

Headless generator for App Store / Google Play screenshots. It wraps a Next.js
editor (device frames, layouts, themes, connected canvas) and drives it in
headless Chrome, returning store-ready PNGs at every required resolution.

If you can run a shell command, you can use this skill — it is model-agnostic.

## Prerequisites

```bash
npm install                        # once, in the agent-shots checkout
node bin/agent-shots.mjs doctor    # verify node, git, chrome, template
```

Requires Node >= 18, git, and Google Chrome (or `CHROME_PATH`). No browser
download needed — it uses the installed Chrome. The editor template is fetched
from GitHub at a pinned commit on the first render (cached in
`~/.agent-shots/upstream`), so the first run needs network access.

If `agent-shots` is on your PATH, use `agent-shots render ...` instead of the
`node bin/agent-shots.mjs render ...` form shown below.

## Three ways to call it

1. **Shell** (any agent with exec): run the CLI shown below.
2. **MCP** (tool-aware clients): connect the stdio server `mcp/server.mjs`
   (command `node`, args `[absolute path]/mcp/server.mjs`). Tools:
   `generate_screenshots` (same arguments as the CLI, returns the JSON summary)
   and `list_devices` (devices, sizes, layouts, themes).
3. **Function calling** (raw API agents — OpenAI / Anthropic / Nous Hermes):
   load `tools/openai-function.json` or `tools/anthropic-tool.json`, and when the
   model calls `generate_screenshots`, execute it with
   `generateScreenshots(arguments)` from `src/index.mjs`.

## Workflow

1. Write a deck manifest (`deck.json`) describing the app and its slides.
2. Point each `screenshot` at a raw app screenshot file (png/jpg/webp).
3. Run one command and read the JSON summary.

```bash
node bin/agent-shots.mjs render -m deck.json -o out --zip --json
```

The summary has `ok`, `count`, `files` (relative paths), `outDir`, `bundle`,
`consoleErrors`, and `missingAssets`. Treat `missingAssets` as a signal that a
referenced screenshot was not found.

## Manifest

```json
{
  "appName": "Habitly",
  "device": "iphone",
  "theme": "clean-light",
  "connectedCanvas": true,
  "locales": ["en"],
  "slides": [
    { "layout": "hero", "label": "TRACK", "headline": "Meet your\nhabits", "screenshot": "shots/01.png" },
    { "layout": "device-bottom", "label": "STREAKS", "headline": "Build streaks\nthat stick", "screenshot": "shots/02.png" },
    { "layout": "no-device", "label": "MORE", "headline": "And so\nmuch more." }
  ]
}
```

- `appName` (required), `slides` (required, non-empty).
- `device`: `iphone` (default), `ipad`, `android`, `android-7`, `android-10`, `feature-graphic`.
- `theme`: `clean-light` (default), `dark-bold`, `warm-editorial`, `ocean-fresh`, `bloom-roast`.
- `locales`: array of codes, default `["en"]`. `headline`/`label` may be a
  string or a `{ "en": "...", "de": "..." }` map.
- `layout`: `hero`, `device-bottom` (default), `device-top`, `two-devices`,
  `no-device`, `split-landscape`, `feature-graphic`.
- `screenshot`: path relative to the manifest file (or an existing public path
  starting with `/`). `screenshotSecondary` for `two-devices`.
- Newlines in `headline` are intentional line breaks.

Full JSON Schema: `schema/deck.schema.json`.

## Output

```
out/<platform>/<device>/<WxH>/<locale>/<NN>-<layout>.png
out/bundle.zip            # with --zip
```

Exported at every store-required size for the device, e.g. iPhone:
1320×2868, 1284×2778, 1206×2622, 1125×2436.

## CLI reference

```
agent-shots render -m <deck.json> -o <out> [--device X] [--locales en,de]
                   [--zip] [--json]
agent-shots doctor
```

- `--device` / `--locales` override the manifest.
- `--json` prints a machine-readable summary on stdout; progress goes to stderr.
- `-m -` or piped stdin reads the manifest from stdin.
- Exit code: `0` success, `1` runtime failure, `2` bad usage/manifest.

## How it works

It fetches the upstream editor at a pinned commit into `~/.agent-shots/upstream`
(once), copies it into a private `~/.agent-shots/workspace`, installs
dependencies, writes your deck to `app-store-screenshots.json`, starts the
editor on loopback, and uses Playwright to click Export and capture the produced
zip. Your own project files are never modified. The workspace is persistent, so
repeat runs are fast.

## Rules

- Prefer `--json` and parse it rather than scraping human output.
- Do not edit files inside `~/.agent-shots/workspace`; it is managed state.
- Keep raw screenshots alongside the manifest so relative paths resolve.
- If `missingAssets` is non-empty, fix the paths before shipping the PNGs.
