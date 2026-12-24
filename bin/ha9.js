#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { analyzeHar, redactHar } = require('../src/har');
const { generate, GENERATORS } = require('../src/generate');
const { DEMO_HAR } = require('../src/demo');
const { startServer } = require('../src/server');
const { startMcp } = require('../src/mcp');

const HELP = `HA-9 — turn captured browser traffic (HAR) into a typed API client.
Offline and deterministic: no account, no model, no network calls.
Credentials in the capture are never copied into generated code.

Usage:
  ha9 analyze <file.har> [--all] [--json]     List endpoints and schemas
  ha9 generate <file.har> [--lang ts|js|py|openapi|md] [--out file] [--all]
  ha9 redact <file.har> [--out file]          Strip credentials from a HAR
  ha9 demo [--lang ts]                        Generate a client from the demo capture
  ha9 studio [--port 4179]                    Local web studio on 127.0.0.1
  ha9 mcp                                     MCP stdio server for AI agents

How to capture a HAR: open DevTools -> Network, use the site, then
right-click the request list -> "Save all as HAR with content".
Only capture sites you own or are allowed to automate, and treat HAR
files as secrets until redacted.
`;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      if (['all', 'json'].includes(key)) flags[key] = true;
      else flags[key] = argv[++i];
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function readHarFile(file) {
  if (!file) throw new Error('Missing HAR file path.');
  return fs.readFileSync(file, 'utf8');
}

function printAnalysis(analysis) {
  console.log(`Hosts: ${analysis.hosts.join(', ') || '—'}`);
  console.log(`Entries: ${analysis.stats.entries}, API requests: ${analysis.stats.requests}, skipped: ${analysis.stats.skipped}, endpoints: ${analysis.stats.endpoints}`);
  for (const warning of analysis.warnings) console.log(`Warning: ${warning}`);
  console.log('');
  for (const ep of analysis.endpoints) {
    const query = ep.query.length
      ? ` ?${ep.query.map((q) => `${q.name}${q.required ? '' : '?'}`).join('&')}`
      : '';
    console.log(`${ep.method.padEnd(6)} ${ep.template}${query}`);
    console.log(`       ${ep.name}() · seen ${ep.count}x${ep.avgMs !== null ? ` · avg ${ep.avgMs} ms` : ''} · auth: ${ep.auth || 'none'} · responses: ${ep.responses.map((r) => r.status).join(', ')}`);
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { positional, flags } = parseArgs(rest);

  switch (command) {
    case 'analyze': {
      const analysis = analyzeHar(readHarFile(positional[0]), { all: Boolean(flags.all) });
      if (flags.json) console.log(JSON.stringify(analysis, null, 2));
      else printAnalysis(analysis);
      break;
    }
    case 'generate': {
      const analysis = analyzeHar(readHarFile(positional[0]), { all: Boolean(flags.all) });
      const result = generate(analysis, flags.lang || 'ts');
      for (const warning of analysis.warnings) console.error(`Warning: ${warning}`);
      if (flags.out) {
        fs.writeFileSync(flags.out, result.code);
        console.error(`Wrote ${result.language} client to ${flags.out} (${analysis.stats.endpoints} endpoints).`);
      } else {
        process.stdout.write(result.code);
      }
      break;
    }
    case 'redact': {
      const redacted = JSON.stringify(redactHar(readHarFile(positional[0])), null, 2);
      if (flags.out) {
        fs.writeFileSync(flags.out, `${redacted}\n`);
        console.error(`Wrote redacted HAR to ${flags.out}.`);
      } else {
        console.log(redacted);
      }
      break;
    }
    case 'demo': {
      const analysis = analyzeHar(DEMO_HAR);
      const result = generate(analysis, flags.lang || 'ts');
      process.stdout.write(result.code);
      break;
    }
    case 'studio': {
      const port = Number(flags.port || 4179);
      const server = await startServer(port);
      console.log(`HA-9 studio at http://127.0.0.1:${server.address().port} (local only, Ctrl+C to stop)`);
      break;
    }
    case 'mcp':
      startMcp();
      break;
    case 'help':
    case '--help':
    case '-h':
    case undefined:
      console.log(HELP);
      break;
    default:
      console.error(`Unknown command: ${command}\n`);
      console.error(HELP);
      process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = { HELP, GENERATORS, path };
