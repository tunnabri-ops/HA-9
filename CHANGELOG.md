# Changelog

## 1.0.0 — 2026-12-25

Initial release.

- HAR analysis: endpoint grouping with path templating, query parameter
  inference, request/response schema merging, auth-shape detection.
- Client generation for TypeScript, JavaScript and Python (standard
  library only), plus OpenAPI 3.1 and Markdown with cURL examples.
- Credential safety: sensitive headers, cookies, query parameters and
  body fields are excluded from analysis and generated code; `redact`
  produces a shareable HAR copy.
- Local web studio on 127.0.0.1 (paste/drop a HAR, analyze, generate,
  redact, download).
- MCP stdio server with five tools for AI agents.
- Bundled fictional demo capture and 22 automated tests.
