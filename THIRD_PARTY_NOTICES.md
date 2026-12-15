# Third-party notices

agent-shots is a headless wrapper. It does not bundle the editor it drives.

## app-store-screenshots

- Project: https://github.com/ParthJadhav/app-store-screenshots
- License: MIT
- Copyright (c) 2026 Parth Jadhav
- Pinned commit: `e58f81961b5fd9e3969c680061f7cfd8f286ae55`

The editor template is cloned from that repository into
`AGENT_SHOTS_HOME/upstream` on first render (or supplied via
`AGENT_SHOTS_TEMPLATE`). It is not redistributed with this package. All layout,
rendering, device-frame, and export-sizing credit belongs to the upstream
project.

## Runtime dependencies

| Package | License |
| --- | --- |
| `@modelcontextprotocol/sdk` | MIT |
| `jszip` | MIT or GPL-3.0 |
| `playwright-core` | Apache-2.0 |
| `zod` | MIT |
