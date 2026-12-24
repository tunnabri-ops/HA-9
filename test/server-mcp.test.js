'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('../src/server');
const { handleMessage, TOOLS } = require('../src/mcp');
const { DEMO_HAR } = require('../src/demo');

test('studio server serves the page, demo and analysis API', async () => {
  const server = await startServer(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /HA-9 Studio/);

    const demo = await (await fetch(`${base}/api/demo`)).json();
    assert.equal(demo.log.entries.length, 9);

    const analyzed = await (await fetch(`${base}/api/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ har: JSON.stringify(DEMO_HAR) }),
    })).json();
    assert.equal(analyzed.stats.endpoints, 6);

    const generated = await (await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ har: DEMO_HAR, lang: 'py' }),
    })).json();
    assert.equal(generated.filename, 'client.py');
    assert.match(generated.code, /class ApiClient/);

    const bad = await fetch(`${base}/api/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ har: 'nope' }),
    });
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});

test('MCP server lists tools and answers calls', () => {
  const init = handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'ha-9');

  const list = handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(list.result.tools.length, TOOLS.length);
  assert.ok(list.result.tools.some((t) => t.name === 'generate_client'));

  const call = handleMessage({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'list_endpoints', arguments: { har: JSON.stringify(DEMO_HAR) } },
  });
  assert.match(call.result.content[0].text, /GET \/api\/projects/);
  assert.ok(!call.result.content[0].text.includes('example-token'));

  const gen = handleMessage({
    jsonrpc: '2.0', id: 4, method: 'tools/call',
    params: { name: 'generate_client', arguments: { har: JSON.stringify(DEMO_HAR), lang: 'openapi' } },
  });
  assert.equal(JSON.parse(gen.result.content[0].text).openapi, '3.1.0');

  const unknown = handleMessage({
    jsonrpc: '2.0', id: 5, method: 'tools/call',
    params: { name: 'nope', arguments: {} },
  });
  assert.equal(unknown.result.isError, true);
});
