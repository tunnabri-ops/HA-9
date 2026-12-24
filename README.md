# HA-9

Turn captured browser traffic (a HAR file) into a typed API client —
offline, deterministically, with no account and no AI model in the loop.

Browse a site you own or are allowed to automate, export the Network tab
as HAR, and HA-9 works out the endpoints the site actually calls: path
templates (`/api/projects/{projectId}`), query parameters, request and
response schemas merged across every capture of the same endpoint, and
the shape of its authentication. It then generates a client you can read,
diff and commit.

Credentials are never copied from the capture. Authorization headers,
cookies, token query parameters and sensitive body fields are detected,
excluded from analysis, and replaced in generated code by a `token`
option you supply yourself. A `redact` command produces a shareable
copy of the HAR with those values stripped.

## Quick start

Requires Node.js 18 or newer. No dependencies to install.

```bash
git clone https://github.com/tunnabri-ops/HA-9.git
cd HA-9

# See it work on the bundled fictional capture
node bin/ha9.js analyze examples/sample.har
node bin/ha9.js demo --lang ts

# Your own capture: DevTools -> Network -> use the site ->
# right-click the request list -> "Save all as HAR with content"
node bin/ha9.js analyze capture.har
node bin/ha9.js generate capture.har --lang ts --out client.ts
node bin/ha9.js redact capture.har --out capture.redacted.har

# Local web studio (127.0.0.1 only): paste/drop a HAR, analyze, generate
node bin/ha9.js studio
```

## What it generates

| `--lang` | Output |
|---|---|
| `ts` | TypeScript client: request/response types per endpoint, `ApiClient` class, `ApiError` with status and body |
| `js` | The same client in plain JavaScript (ES modules, JSDoc summaries) |
| `py` | Python client using only the standard library (`urllib`), snake_case methods, type hints |
| `openapi` | OpenAPI 3.1 document with paths, parameters, request bodies and response schemas |
| `md` | Markdown API reference with an endpoint table and placeholder cURL examples |

Generated methods follow REST naming (`listProjects`, `getProject`,
`createProject`, `updateProject`, `deleteProject`), encode path
parameters, omit unset optional query parameters, and throw on non-2xx
responses with the status and a body excerpt.

## How analysis works

- **Endpoint grouping.** Requests are grouped by method and templated
  path. Numeric, UUID, long-hex and date-like segments become named
  parameters (`{projectId}`, `{userUuid}`).
- **Filtering.** By default only API-like traffic counts: XHR/fetch
  entries, JSON request/response bodies, `/api/` paths and non-GET
  requests. Static assets are skipped; `--all` includes everything.
- **Schema inference.** JSON bodies are merged across captures: types
  widen (`integer` + `number` → `number`, anything + `null` → nullable),
  a field is required only if present in every observation, and string
  formats (uuid, date-time, date, email, uri) are recorded. Values are
  never stored, only shapes.
- **Query parameters** are required only when present in every capture
  of the endpoint; their types are inferred from observed values.
- **Auth detection.** Bearer/authorization headers, cookies and API-key
  headers are recognised by name. The generated client sends your token
  the same way; cookie auth is reported but not reproduced, because
  replaying session cookies from generated code is a bad idea.

## MCP server for AI agents

```bash
node bin/ha9.js mcp
```

Stdio MCP server with five tools: `analyze_har`, `generate_client`,
`redact_har`, `list_endpoints` and `demo_har`. Tools take HAR text
directly and run entirely on your machine, so an agent can turn a
capture into a client without the traffic leaving the device.

## Honest limits

- Shapes come only from what the capture exercised. Endpoints, fields,
  error responses and pagination behaviour you never triggered will not
  be in the output. Capture the flows you need, then review the result.
- Only JSON and form-encoded bodies get schemas. GraphQL, WebSockets,
  multipart uploads and binary payloads are listed as endpoints but
  their payloads are not modelled.
- One base URL per client. If a capture spans several hosts, HA-9 warns
  and you should split the capture per host.
- A HAR of a logged-in session is a secret. Keep it local, redact before
  sharing, and only capture sites you own or have permission to automate.
  Generated clients are for your own integration work, not for bypassing
  a site's access controls or terms.

## Development

```bash
npm test   # node --test, no dependencies
```

## Inspired by

[kalil0321/reverse-api-engineer](https://github.com/kalil0321/reverse-api-engineer),
which turns website traffic into typed clients with the help of a coding
agent. HA-9 takes the same idea in a different direction: a small,
deterministic, offline generator with credential redaction built in.
Original implementation; no code shared.

## License

MIT
