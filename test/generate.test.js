'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { analyzeHar } = require('../src/har');
const { generate } = require('../src/generate');
const { DEMO_HAR } = require('../src/demo');

const analysis = analyzeHar(DEMO_HAR);

test('TypeScript client has typed methods and interfaces', () => {
  const { code, filename } = generate(analysis, 'ts');
  assert.equal(filename, 'client.ts');
  assert.match(code, /export class ApiClient/);
  assert.match(code, /async listProjects\(query: \{ limit\?: number; page: number \}\)/);
  assert.match(code, /async getProject\(projectId: number\): Promise<GetProjectResponse>/);
  assert.match(code, /export type CreateProjectRequest = \{/);
  assert.match(code, /description: string \| null/);
  assert.match(code, /Bearer \$\{this\.token\}/);
});

test('generated code never contains captured credentials', () => {
  for (const lang of ['ts', 'js', 'py', 'openapi', 'md']) {
    const { code } = generate(analysis, lang);
    assert.ok(!code.includes('example-token-not-real'), lang);
    assert.ok(!code.includes('example-session-not-real'), lang);
  }
});

test('JavaScript client parses as valid ESM', () => {
  const { code } = generate(analysis, 'js');
  assert.match(code, /async getUser\(userUuid\)/);
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ha9-')), 'client.mjs');
  fs.writeFileSync(file, code);
  execFileSync(process.execPath, ['--check', file]);
});

test('Python client compiles and uses snake_case methods', () => {
  const { code, filename } = generate(analysis, 'py');
  assert.equal(filename, 'client.py');
  assert.match(code, /def list_projects\(self, \*, page: int, limit: int \| None = None\)/);
  assert.match(code, /def get_project\(self, project_id: int\)/);
  assert.match(code, /urllib\.request/);
  try {
    execFileSync('python3', ['-c', 'import sys; compile(sys.stdin.read(), "client.py", "exec")'], { input: code });
  } catch (err) {
    if (err.code === 'ENOENT') return; // python3 unavailable in this environment
    throw err;
  }
});

test('OpenAPI document describes paths, parameters and schemas', () => {
  const { code } = generate(analysis, 'openapi');
  const doc = JSON.parse(code);
  assert.equal(doc.openapi, '3.1.0');
  const get = doc.paths['/api/projects/{projectId}'].get;
  assert.equal(get.operationId, 'getProject');
  assert.equal(get.parameters[0].name, 'projectId');
  assert.equal(get.parameters[0].required, true);
  const schema = get.responses['200'].content['application/json'].schema;
  assert.equal(schema.properties.id.type, 'integer');
  assert.ok(schema.required.includes('name'));
  assert.ok(doc.paths['/api/projects'].post.requestBody);
});

test('Markdown docs include a table and placeholder cURL examples', () => {
  const { code } = generate(analysis, 'md');
  assert.match(code, /\| GET \| `\/api\/projects` \|/);
  assert.match(code, /curl -X GET 'https:\/\/api\.example\.com\/api\/projects\?page=<page>'/);
  assert.match(code, /Authorization: Bearer \$TOKEN/);
});

test('unknown language is rejected with the valid list', () => {
  assert.throws(() => generate(analysis, 'rust'), /ts, js, py, openapi, md/);
});

test('empty analysis still generates a usable skeleton', () => {
  const empty = analyzeHar({ log: { entries: [] } });
  assert.ok(empty.warnings.some((w) => /No API-like/.test(w)));
  const { code } = generate(empty, 'ts');
  assert.match(code, /export class ApiClient/);
});
