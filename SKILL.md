---
name: ha-9
description: Turn a HAR browser-traffic capture into a typed API client (TypeScript, JavaScript, Python, OpenAPI, Markdown) offline, with credentials excluded. Use when a user has a HAR file or wants a client for endpoints a website actually calls.
---

# HA-9

HA-9 analyzes HAR captures locally and generates typed API clients.
Nothing leaves the machine and no model or account is involved.

## Commands

```bash
node bin/ha9.js analyze <file.har> [--all] [--json]
node bin/ha9.js generate <file.har> --lang ts|js|py|openapi|md [--out file] [--all]
node bin/ha9.js redact <file.har> [--out file]
node bin/ha9.js demo [--lang ts]
node bin/ha9.js studio [--port 4179]
node bin/ha9.js mcp
```

## MCP tools

`analyze_har`, `generate_client`, `redact_har`, `list_endpoints`,
`demo_har` — each takes HAR JSON text (except `demo_har`).

## Rules for agents

- Treat HAR files as secrets: they can contain session cookies and
  bearer tokens. Never paste raw HAR contents into chat, issues or
  commits. Run `redact` first if a capture must be shared.
- Generated clients read credentials from a `token` option. Never fill
  that in from a capture.
- Only help capture or automate sites the user owns or is allowed to
  automate. Do not use this to bypass access controls or site terms.
- Generated shapes reflect only observed traffic. Tell the user which
  flows were not captured instead of guessing missing fields.
- Review generated code before running it against a real service.
