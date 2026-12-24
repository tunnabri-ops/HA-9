'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseHar, redactHar, analyzeHar, templatePath, endpointName } = require('../src/har');
const { inferSchema, mergeSchema } = require('../src/schema');
const { DEMO_HAR } = require('../src/demo');

test('parseHar accepts HAR objects, entry arrays and JSON text', () => {
  assert.equal(parseHar(DEMO_HAR).log.entries.length, 9);
  assert.equal(parseHar(DEMO_HAR.log.entries).log.entries.length, 9);
  assert.equal(parseHar(JSON.stringify(DEMO_HAR)).log.entries.length, 9);
});

test('parseHar rejects garbage with a helpful message', () => {
  assert.throws(() => parseHar('not json'), /Not valid JSON/);
  assert.throws(() => parseHar({ hello: 1 }), /log\.entries/);
});

test('templatePath turns ids and uuids into named parameters', () => {
  assert.deepEqual(templatePath('/api/projects/11').template, '/api/projects/{projectId}');
  const uuid = templatePath('/api/users/550e8400-e29b-41d4-a716-446655440000');
  assert.equal(uuid.template, '/api/users/{userUuid}');
  assert.equal(uuid.params[0].format, 'uuid');
  assert.equal(templatePath('/api/projects').template, '/api/projects');
  assert.equal(templatePath('/orgs/3/teams/9/members').template, '/orgs/{orgId}/teams/{teamId}/members');
});

test('endpointName follows REST conventions', () => {
  assert.equal(endpointName('GET', '/api/projects'), 'listProjects');
  assert.equal(endpointName('GET', '/api/projects/{projectId}'), 'getProject');
  assert.equal(endpointName('POST', '/api/projects'), 'createProject');
  assert.equal(endpointName('DELETE', '/api/projects/{projectId}'), 'deleteProject');
  assert.equal(endpointName('GET', '/api/projects/{projectId}/tasks'), 'listProjectTasks');
});

test('schema inference merges types, optionality and nulls', () => {
  const merged = mergeSchema(
    inferSchema({ id: 1, name: 'a', note: null }),
    inferSchema({ id: 2.5, name: 'b', extra: true }),
  );
  assert.deepEqual(merged.properties.id.types, ['number']);
  assert.deepEqual(merged.properties.note.types, ['null']);
  assert.ok(merged.required.includes('id'));
  assert.ok(!merged.required.includes('note'));
  assert.ok(!merged.required.includes('extra'));
});

test('schema inference records string formats without values', () => {
  const schema = inferSchema({ email: 'ada@example.com', at: '2026-12-01T09:30:00Z' });
  assert.deepEqual(schema.properties.email.formats, ['email']);
  assert.deepEqual(schema.properties.at.formats, ['date-time']);
  assert.ok(!JSON.stringify(schema).includes('ada@example.com'));
});

test('analyzeHar groups endpoints and skips static assets', () => {
  const analysis = analyzeHar(DEMO_HAR);
  assert.equal(analysis.stats.entries, 9);
  assert.equal(analysis.stats.skipped, 1);
  assert.equal(analysis.stats.endpoints, 6);
  const list = analysis.endpoints.find((e) => e.name === 'listProjects');
  assert.equal(list.count, 2);
  assert.equal(list.auth, 'bearer');
  assert.ok(list.avgMs > 0);
});

test('analyzeHar marks query params required only when always present', () => {
  const analysis = analyzeHar(DEMO_HAR);
  const list = analysis.endpoints.find((e) => e.name === 'listProjects');
  const page = list.query.find((q) => q.name === 'page');
  const limit = list.query.find((q) => q.name === 'limit');
  assert.equal(page.required, true);
  assert.equal(limit.required, false);
  assert.deepEqual(page.schema.types, ['integer']);
});

test('analyzeHar merges request and response schemas across captures', () => {
  const analysis = analyzeHar(DEMO_HAR);
  const get = analysis.endpoints.find((e) => e.name === 'getProject');
  assert.equal(get.count, 2);
  const schema = get.responses[0].schema;
  assert.ok(schema.required.includes('id'));
  assert.ok(schema.properties.description.types.includes('null'));
  assert.ok(schema.properties.description.types.includes('string'));
  const create = analysis.endpoints.find((e) => e.name === 'createProject');
  assert.ok(create.requestBody.properties.visibility);
  assert.equal(create.responses[0].status, 201);
});

test('analyzeHar warns about credentials and excludes them', () => {
  const analysis = analyzeHar(DEMO_HAR);
  assert.ok(analysis.warnings.some((w) => /credential/i.test(w)));
  const text = JSON.stringify(analysis);
  assert.ok(!text.includes('example-token-not-real'));
  assert.ok(!text.includes('example-session-not-real'));
});

test('analyzeHar with --all includes static assets', () => {
  const analysis = analyzeHar(DEMO_HAR, { all: true });
  assert.equal(analysis.stats.skipped, 0);
  assert.ok(analysis.endpoints.some((e) => e.template.includes('app.js')));
});

test('redactHar removes headers, cookies and sensitive fields only', () => {
  const har = JSON.parse(JSON.stringify(DEMO_HAR));
  har.log.entries[0].request.url += '&access_token=sekrit123';
  har.log.entries[4].request.postData.text = JSON.stringify({ name: 'Nova', password: 'hunter2' });
  const redacted = redactHar(har);
  const text = JSON.stringify(redacted);
  assert.ok(!text.includes('example-token-not-real'));
  assert.ok(!text.includes('example-session-not-real'));
  assert.ok(!text.includes('sekrit123'));
  assert.ok(!text.includes('hunter2'));
  assert.ok(text.includes('Nova'));
  // Original untouched.
  assert.ok(JSON.stringify(har).includes('hunter2'));
});
