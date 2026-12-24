'use strict';

// Fictional capture used by `ha9 demo`, the studio and the tests. The token
// below is an obvious placeholder; HA-9 must never copy it into output.
function entry(method, url, status, responseBody, options = {}) {
  const headers = [{ name: 'accept', value: 'application/json' }];
  if (options.auth) headers.push({ name: 'authorization', value: 'Bearer example-token-not-real' });
  if (options.body !== undefined) headers.push({ name: 'content-type', value: 'application/json' });
  return {
    startedDateTime: '2026-12-25T03:05:00.000Z',
    time: options.time ?? 42,
    _resourceType: 'fetch',
    request: {
      method,
      url,
      headers,
      queryString: [],
      cookies: options.auth ? [{ name: 'session', value: 'example-session-not-real' }] : [],
      ...(options.body !== undefined
        ? { postData: { mimeType: 'application/json', text: JSON.stringify(options.body) } }
        : {}),
    },
    response: {
      status,
      headers: [{ name: 'content-type', value: 'application/json' }],
      cookies: [],
      content: {
        mimeType: 'application/json',
        text: responseBody === undefined ? '' : JSON.stringify(responseBody),
      },
    },
  };
}

const DEMO_HAR = {
  log: {
    version: '1.2',
    creator: { name: 'HA-9 demo', version: '1.0.0' },
    entries: [
      entry('GET', 'https://api.example.com/api/projects?page=1&limit=20', 200, {
        items: [{ id: 11, name: 'Apollo', archived: false, owner: { id: 7, email: 'ada@example.com' } }],
        total: 1,
      }, { auth: true, time: 88 }),
      entry('GET', 'https://api.example.com/api/projects?page=2', 200, {
        items: [],
        total: 1,
      }, { auth: true, time: 64 }),
      entry('GET', 'https://api.example.com/api/projects/11', 200, {
        id: 11, name: 'Apollo', archived: false, description: null,
        createdAt: '2026-12-01T09:30:00Z', tags: ['web', 'api'],
      }, { auth: true, time: 51 }),
      entry('GET', 'https://api.example.com/api/projects/12', 200, {
        id: 12, name: 'Zephyr', archived: true, description: 'Second project',
        createdAt: '2026-12-02T10:00:00Z', tags: [],
      }, { auth: true, time: 47 }),
      entry('POST', 'https://api.example.com/api/projects', 201, {
        id: 13, name: 'Nova', archived: false,
      }, { auth: true, body: { name: 'Nova', description: 'New project', visibility: 'private' }, time: 120 }),
      entry('PATCH', 'https://api.example.com/api/projects/13', 200, {
        id: 13, name: 'Nova Prime', archived: false,
      }, { auth: true, body: { name: 'Nova Prime' }, time: 73 }),
      entry('DELETE', 'https://api.example.com/api/projects/13', 204, undefined, { auth: true, time: 39 }),
      entry('GET', 'https://api.example.com/api/users/550e8400-e29b-41d4-a716-446655440000', 200, {
        uuid: '550e8400-e29b-41d4-a716-446655440000', displayName: 'Ada', score: 9.5,
      }, { auth: true, time: 58 }),
      entry('GET', 'https://api.example.com/assets/app.js', 200, undefined, { time: 12 }),
    ],
  },
};

module.exports = { DEMO_HAR };
