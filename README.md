# agent-shots

[![npm version](https://img.shields.io/npm/v/agent-shots.svg)](https://www.npmjs.com/package/agent-shots)
[![npm downloads](https://img.shields.io/npm/dm/agent-shots.svg)](https://www.npmjs.com/package/agent-shots)
[![Agent Shots MCP on mcprush](https://mcprush.com/badge/agent-shots-mcp/score.svg)](https://mcprush.com/to/agent-shots-mcp?ref=badge)
[![M8ven Score](https://m8ven.ai/badge/mcp/ammar-ishfaq-agent-shots-4vun3g?v=d76014c8d4d4a4e63582c999dab51e9f)](https://m8ven.ai/mcp/ammar-ishfaq-agent-shots-4vun3g?s=readme)
[![license](https://img.shields.io/npm/l/agent-shots.svg)](https://github.com/Ammar-Ishfaq/agent-shots/blob/main/LICENSE)

Headless App Store / Google Play screenshot generator for AI agents.

**npm:** [npmjs.com/package/agent-shots](https://www.npmjs.com/package/agent-shots)

You give it a small JSON manifest and your raw app screenshots; it returns
store-ready PNGs at every required resolution, using the same editor that
produces them interactively — rendered in headless Chrome.

Because the interface is a plain CLI, any agent that can run shell commands
(Claude, DeepSeek, Kimi, …) can use it. See `SKILL.md` for the agent-facing guide.

![Example output — the three slides from examples/habitly](docs/demo.gif)

## Requirements

- Node.js >= 18
- Google Chrome (or Chromium) installed, or set `CHROME_PATH`
- Git — the editor template (MIT, pinned commit) is fetched automatically into
  `~/.agent-shots/upstream` on the first render. Set `AGENT_SHOTS_TEMPLATE` to
  use an existing checkout instead.

## Install

From npm ([npmjs.com/package/agent-shots](https://www.npmjs.com/package/agent-shots)):

```bash
npm install -g agent-shots
agent-shots doctor
```

From source:

```bash
git clone https://github.com/Ammar-Ishfaq/agent-shots.git
cd agent-shots
npm install
node bin/agent-shots.mjs doctor
```

To get an `agent-shots` command on your PATH, run `npm link` (or install the
package globally). The examples below use `node bin/agent-shots.mjs`, which works
from a clone without linking.

## Quick start

```bash
node bin/agent-shots.mjs render \
  -m examples/habitly/deck.json \
  -o out --zip --json
```

Output tree:

```
out/ios/iphone/1320x2868/en/01-hero.png
out/ios/iphone/1320x2868/en/02-device-bottom.png
...
out/bundle.zip
```

## Manifest

Minimal:

```json
{
  "appName": "Habitly",
  "slides": [{ "headline": "Meet your\nhabits", "screenshot": "shots/01.png" }]
}
```

Full example (`examples/habitly/deck.json`):

```json
{
  "appName": "Habitly",
  "device": "iphone",
  "theme": "clean-light",
  "connectedCanvas": true,
  "locales": ["en"],
  "slides": [
    { "layout": "hero", "label": "MEET YOUR APP", "headline": "Meet your\nhabits", "screenshot": "./shots/01.png" },
    { "layout": "device-bottom", "label": "STREAKS", "headline": "Build streaks\nthat stick", "screenshot": "./shots/02.png" },
    { "layout": "no-device", "label": "MORE", "headline": "And so\nmuch more." }
  ]
}
```

| Field | Values | Default |
|---|---|---|
| `appName` | string (required) | — |
| `slides` | non-empty array (required) | — |
| `device` | `iphone`, `ipad`, `android`, `android-7`, `android-10`, `feature-graphic` | `iphone` |
| `theme` | `clean-light`, `dark-bold`, `warm-editorial`, `ocean-fresh`, `bloom-roast` | `clean-light` |
| `connectedCanvas` | boolean | `true` |
| `locales` | string[] | `["en"]` |
| `orientation` | `portrait`, `landscape` (tablets) | `portrait` |

Slide fields: `layout`, `headline` (string or locale map), `label`,
`screenshot`, `screenshotSecondary` (for `two-devices`), `inverted`, `id`.

JSON Schema: [`schema/deck.schema.json`](schema/deck.schema.json).

## CLI

```
agent-shots render -m <deck.json> -o <out-dir> [options]
agent-shots doctor

  -m, --manifest <file>   Deck manifest (or "-" for stdin)
  -o, --out <dir>         Output directory (default ./screenshots-out)
      --device <device>   Override device
      --locales <list>    Override locales (comma separated)
      --zip               Write <out>/bundle.zip
      --json              Machine-readable summary on stdout
```

Exit codes: `0` success, `1` runtime failure, `2` usage/manifest error.

## Use as an MCP plugin

Run the stdio MCP server straight from npm, with nothing to clone:

```bash
npx -y -p agent-shots agent-shots-mcp
```

From a local checkout, use `npm run mcp`.

It exposes two tools:

- **`generate_screenshots`** — same as the CLI. Pass `manifest`, plus optional
  `outDir`, `baseDir`, `zip`, `device`, `locales`. Returns the JSON summary.
- **`list_devices`** — devices, canvas dimensions, export sizes, layouts, themes.

Register it in any MCP-capable client by pointing at the command. Claude Desktop
(`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "agent-shots": {
      "command": "npx",
      "args": ["-y", "-p", "agent-shots", "agent-shots-mcp"]
    }
  }
}
```

Command Code:

```bash
cmd mcp add --scope user agent-shots -- npx -y -p agent-shots agent-shots-mcp
```

Then inside a session `/mcp` shows the server, and its tools appear as
`mcp__agent-shots__generate_screenshots` and `mcp__agent-shots__list_devices`.
(Other clients accept the same `command`/`args` as a stdio server.)

Relative screenshot paths in a tool call resolve against `baseDir` (defaults to
the server's working directory), so pass `baseDir` explicitly when the client's
cwd is not your project.

## Use with raw API models (function calling)

For API agents that cannot run MCP or a shell (OpenAI, Anthropic, Nous Hermes via
tool-calling), use the provided tool definitions and execute the call yourself:

- `tools/openai-function.json` — OpenAI `tools` entry (`type: "function"`).
- `tools/anthropic-tool.json` — Anthropic `tools` entry (`input_schema`).
- `tools/generate-screenshots.schema.json` — the bare JSON Schema, reusable anywhere.

When the model emits a `generate_screenshots` call, run it on your backend:

```js
import { generateScreenshots } from "agent-shots"; // or "./src/index.mjs"
const result = await generateScreenshots(toolCall.arguments);
// send `result` back to the model as the tool result
```

## Library API

The CLI, MCP server, and API wrapper all share one function:

```js
import { generateScreenshots } from "./src/index.mjs";

const summary = await generateScreenshots({
  manifest: { appName: "Habitly", slides: [{ headline: "Hi", screenshot: "shots/1.png" }] },
  baseDir: "/path/to/deck",   // relative screenshots resolve here
  outDir: "/path/to/out",
  zip: true,
  log: (msg) => console.error(msg),
});
```

## How it works

1. Fetches the upstream editor at a pinned commit into `~/.agent-shots/upstream`
   (once), then copies it into a private workspace at
   `~/.agent-shots/workspace` (dependencies installed once).
2. Hashes and copies your screenshots into the workspace's public uploads.
3. Writes the deck to `app-store-screenshots.json`.
4. Starts the editor (`next dev`) on a free port, bound to `127.0.0.1`.
5. Drives it with Playwright: loads the page, clicks Export, captures the zip.
6. Extracts the PNGs into your output directory.

Your own project files are never touched.

## Environment

| Variable | Purpose |
|---|---|
| `CHROME_PATH` | Path to Chrome/Chromium binary |
| `AGENT_SHOTS_HOME` | Workspace root (default `~/.agent-shots`) |
| `AGENT_SHOTS_TEMPLATE` | Use an existing editor template directory instead of fetching |

## Tests

```bash
npm test             # unit tests (fast, no browser)
npm run test:mcp     # MCP protocol handshake + list_devices
npm run test:e2e     # full render through Chrome (CLI + MCP)
```

`test:e2e` needs Chrome and network access on the first run, because it fetches
the editor template. Run it from a normal shell, not CI sandboxes without a
browser.

## Security

- The temporary editor server binds to `127.0.0.1` only and is stopped after
  each render.
- The editor template is fetched from GitHub at a pinned commit
  (`e58f819`) and copied into a private workspace; it never runs from your
  project directory.
- The pinned template uses `next@15.0.3` and a React 19 RC, which carry public
  advisories (e.g. CVE-2025-66478). That is acceptable for local, loopback-only
  rendering, but upgrade or vendor a patched template before exposing it to a
  network.
- Renders are serialized by a workspace lock, so concurrent agents cannot
  corrupt the shared editor state.

## Notes

- Upstream editor: [`ParthJadhav/app-store-screenshots`](https://github.com/ParthJadhav/app-store-screenshots) (MIT). All layout/rendering credit belongs there; this package is a headless wrapper. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- The template currently pins `next@15.0.3`, which has a security advisory
  (CVE-2025-66478). It is fine for local CLI use; upgrade before any public
  deployment.

## Roadmap

- Typewriter-style animated video graphics of screenshots (coming soon).

## License

MIT — see [LICENSE](LICENSE).


## Layout

```
agent-shots/
  bin/agent-shots.mjs      CLI
  mcp/server.mjs           MCP stdio server (generate_screenshots, list_devices)
  src/generate.mjs         shared orchestration (CLI + MCP + API)
  src/deck-builder.mjs     manifest -> editor deck JSON
  src/devices.mjs          canvas + export-size tables
  src/workspace.mjs        template copy, assets, server lifecycle
  src/render.mjs           Playwright export + zip extraction
  src/zip.mjs              bundle zip helper
  schema/deck.schema.json  manifest schema
  tools/                   function-calling definitions (OpenAI/Anthropic)
  examples/habitly/
  examples/pulse-android/
  test/
  SKILL.md
```
