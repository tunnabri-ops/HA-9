'use strict';

// Minimal MCP stdio server (newline-delimited JSON-RPC 2.0), zero
// dependencies. Tools accept HAR text directly; nothing leaves the machine.

const readline = require('node:readline');
const { analyzeHar, redactHar } = require('./har');
const { generate, GENERATORS } = require('./generate');
const { DEMO_HAR } = require('./demo');

const TOOLS = [
  {
    name: 'analyze_har',
    description: 'Analyze HAR capture text: endpoints, path/query parameters, request/response schemas, auth shape. Credentials are excluded from the result.',
    inputSchema: {
      type: 'object',
      properties: {
        har: { type: 'string', description: 'HAR JSON text' },
        all: { type: 'boolean', description: 'Include non-API requests too' },
      },
      required: ['har'],
    },
  },
  {
    name: 'generate_client',
    description: 'Generate a typed API client (ts, js, py), OpenAPI 3.1 document (openapi) or Markdown docs (md) from HAR capture text.',
    inputSchema: {
      type: 'object',
      properties: {
        har: { type: 'string', description: 'HAR JSON text' },
        lang: { type: 'string', enum: Object.keys(GENERATORS) },
        all: { type: 'boolean' },
      },
      required: ['har'],
    },
  },
  {
    name: 'redact_har',
    description: 'Return the HAR with credentials removed (auth headers, cookies, token query params, sensitive body fields) so it is safe to share.',
    inputSchema: {
      type: 'object',
      properties: { har: { type: 'string', description: 'HAR JSON text' } },
      required: ['har'],
    },
  },
  {
    name: 'list_endpoints',
    description: 'List just the endpoints found in a HAR capture, one per line.',
    inputSchema: {
      type: 'object',
      properties: {
        har: { type: 'string', description: 'HAR JSON text' },
        all: { type: 'boolean' },
      },
      required: ['har'],
    },
  },
  {
    name: 'demo_har',
    description: 'Return a small fictional HAR capture to try the other tools with.',
    inputSchema: { type: 'object', properties: {} },
  },
];

function callTool(name, args = {}) {
  switch (name) {
    case 'analyze_har':
      return JSON.stringify(analyzeHar(args.har, { all: Boolean(args.all) }), null, 2);
    case 'generate_client': {
      const analysis = analyzeHar(args.har, { all: Boolean(args.all) });
      return generate(analysis, args.lang || 'ts').code;
    }
    case 'redact_har':
      return JSON.stringify(redactHar(args.har), null, 2);
    case 'list_endpoints': {
      const analysis = analyzeHar(args.har, { all: Boolean(args.all) });
      return analysis.endpoints
        .map((ep) => `${ep.method} ${ep.template}  (${ep.count}x, auth: ${ep.auth || 'none'}, method: ${ep.name})`)
        .join('\n') || 'No API-like endpoints found.';
    }
    case 'demo_har':
      return JSON.stringify(DEMO_HAR, null, 2);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function handleMessage(message) {
  const { id, method, params } = message;
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: params && params.protocolVersion ? params.protocolVersion : '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'ha-9', version: '1.0.0' },
      },
    };
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }
  if (method === 'tools/call') {
    try {
      const text = callTool(params.name, params.arguments || {});
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } };
    } catch (err) {
      return {
        jsonrpc: '2.0', id,
        result: { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true },
      };
    }
  }
  if (id === undefined) return null;
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

function startMcp(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const response = handleMessage(message);
    if (response) output.write(`${JSON.stringify(response)}\n`);
  });
  return rl;
}

module.exports = { TOOLS, callTool, handleMessage, startMcp };
