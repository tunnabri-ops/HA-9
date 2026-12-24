'use strict';

const { inferSchema, mergeSchema, UUID_RE } = require('./schema');

const SENSITIVE_NAME = /(token|secret|password|passwd|api[-_]?key|auth|session|cookie|signature|credential|private)/i;
const SENSITIVE_HEADERS = new Set([
  'authorization', 'cookie', 'set-cookie', 'x-api-key', 'api-key',
  'x-auth-token', 'proxy-authorization',
]);
const STATIC_EXT = /\.(js|mjs|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|map|mp4|mp3|pdf)$/i;
const REDACTED = '[redacted]';

function parseHar(input) {
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch (err) {
      throw new Error(`Not valid JSON: ${err.message}`);
    }
  }
  if (Array.isArray(data)) return { log: { entries: data } };
  if (data && data.log && Array.isArray(data.log.entries)) return data;
  if (data && Array.isArray(data.entries)) return { log: { entries: data.entries } };
  throw new Error('Expected a HAR file (log.entries array). Export one from your browser DevTools Network tab.');
}

function isSensitiveName(name) {
  return SENSITIVE_NAME.test(String(name));
}

function redactValue(name, value) {
  return isSensitiveName(name) ? REDACTED : value;
}

// Returns a deep copy of the HAR with credentials removed: sensitive
// headers, cookies, query parameters and JSON/form body fields. Safe to
// share or feed to other tools; the original is never modified.
function redactHar(input) {
  const har = parseHar(input);
  const copy = JSON.parse(JSON.stringify(har));
  for (const entry of copy.log.entries) {
    for (const side of ['request', 'response']) {
      const part = entry[side];
      if (!part) continue;
      if (Array.isArray(part.headers)) {
        for (const header of part.headers) {
          if (SENSITIVE_HEADERS.has(String(header.name).toLowerCase()) || isSensitiveName(header.name)) {
            header.value = REDACTED;
          }
        }
      }
      if (Array.isArray(part.cookies)) {
        for (const cookie of part.cookies) cookie.value = REDACTED;
      }
    }
    const req = entry.request;
    if (req) {
      if (Array.isArray(req.queryString)) {
        for (const q of req.queryString) q.value = redactValue(q.name, q.value);
      }
      if (typeof req.url === 'string') req.url = redactUrl(req.url);
      if (req.postData && typeof req.postData.text === 'string') {
        req.postData.text = redactBodyText(req.postData.text, req.postData.mimeType);
      }
      if (req.postData && Array.isArray(req.postData.params)) {
        for (const p of req.postData.params) p.value = redactValue(p.name, p.value);
      }
    }
    const res = entry.response;
    if (res && res.content && typeof res.content.text === 'string') {
      res.content.text = redactBodyText(res.content.text, res.content.mimeType);
    }
  }
  return copy;
}

function redactUrl(url) {
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (isSensitiveName(key)) parsed.searchParams.set(key, REDACTED);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

function redactObject(value) {
  if (Array.isArray(value)) return value.map(redactObject);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      out[key] = isSensitiveName(key) ? REDACTED : redactObject(val);
    }
    return out;
  }
  return value;
}

function redactBodyText(text, mimeType) {
  if (mimeType && mimeType.includes('json')) {
    try {
      return JSON.stringify(redactObject(JSON.parse(text)));
    } catch {
      return text;
    }
  }
  if (mimeType && mimeType.includes('x-www-form-urlencoded')) {
    const params = new URLSearchParams(text);
    for (const key of [...params.keys()]) {
      if (isSensitiveName(key)) params.set(key, REDACTED);
    }
    return params.toString();
  }
  return text;
}

// --- Endpoint templating ---------------------------------------------------

function classifySegment(segment) {
  if (UUID_RE.test(segment)) return 'uuid';
  if (/^\d+$/.test(segment)) return 'integer';
  if (/^[0-9a-f]{16,}$/i.test(segment)) return 'id';
  if (/^\d{4}-\d{2}-\d{2}$/.test(segment)) return 'date';
  if (segment.length >= 24 && /^[A-Za-z0-9_-]+$/.test(segment) && /\d/.test(segment)) return 'id';
  return null;
}

function singular(word) {
  if (/ies$/.test(word)) return `${word.slice(0, -3)}y`;
  if (/(ses|xes|zes|ches|shes)$/.test(word)) return word.slice(0, -2);
  if (/s$/.test(word) && !/ss$/.test(word)) return word.slice(0, -1);
  return word;
}

function camel(words) {
  return words
    .map((w, i) => {
      const clean = w.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''));
      return i === 0 ? clean.charAt(0).toLowerCase() + clean.slice(1)
        : clean.charAt(0).toUpperCase() + clean.slice(1);
    })
    .join('');
}

function templatePath(pathname) {
  const segments = pathname.split('/').filter(Boolean);
  const params = [];
  const used = new Set();
  const templated = segments.map((segment, i) => {
    const kind = classifySegment(decodeURIComponent(segment));
    if (!kind) return segment;
    const prev = segments[i - 1] && !classifySegment(segments[i - 1])
      ? singular(decodeURIComponent(segments[i - 1]))
      : 'item';
    let name = camel([prev, kind === 'uuid' ? 'uuid' : 'id']);
    let n = 2;
    while (used.has(name)) name = `${camel([prev, 'id'])}${n++}`;
    used.add(name);
    params.push({ name, type: kind === 'integer' ? 'integer' : 'string', format: kind === 'uuid' ? 'uuid' : null });
    return `{${name}}`;
  });
  return { template: `/${templated.join('/')}`, params, segments };
}

function endpointName(method, template) {
  const parts = template.split('/').filter(Boolean)
    .filter((s) => !s.startsWith('{') && !/^(api|v\d+)$/i.test(s));
  const segments = template.split('/').filter(Boolean);
  const endsWithParam = segments.length > 0 && segments[segments.length - 1].startsWith('{');
  const resource = parts.length ? parts[parts.length - 1] : 'root';
  const prefixParts = parts.slice(0, -1).map(singular);
  const verbs = { POST: 'create', PUT: 'update', PATCH: 'update', DELETE: 'delete' };
  let verb;
  if (method === 'GET') verb = endsWithParam ? 'get' : 'list';
  else verb = verbs[method] || method.toLowerCase();
  const noun = verb === 'list' ? resource : singular(resource);
  return camel([verb, ...prefixParts, noun]);
}

// --- Analysis ---------------------------------------------------------------

function headerMap(headers) {
  const map = {};
  for (const h of headers || []) map[String(h.name).toLowerCase()] = h.value;
  return map;
}

function parseBody(text, mimeType) {
  if (!text) return undefined;
  if (mimeType && mimeType.includes('json')) {
    try { return JSON.parse(text); } catch { return undefined; }
  }
  if (mimeType && mimeType.includes('x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(text));
  }
  try { return JSON.parse(text); } catch { return undefined; }
}

function isApiLike(entry, url) {
  const req = entry.request || {};
  const res = entry.response || {};
  const mime = ((res.content && res.content.mimeType) || '').toLowerCase();
  const reqMime = ((req.postData && req.postData.mimeType) || '').toLowerCase();
  if (STATIC_EXT.test(url.pathname)) return false;
  if (entry._resourceType === 'xhr' || entry._resourceType === 'fetch') return true;
  if (mime.includes('json') || reqMime.includes('json')) return true;
  if (/(^|\/)api(\/|$)/.test(url.pathname)) return true;
  if (req.method && req.method.toUpperCase() !== 'GET') return true;
  return false;
}

function analyzeHar(input, options = {}) {
  const har = parseHar(input);
  const entries = har.log.entries;
  const byKey = new Map();
  const warnings = [];
  let skipped = 0;
  let sensitiveSeen = 0;

  for (const entry of entries) {
    const req = entry.request;
    if (!req || !req.url || !req.method) { skipped++; continue; }
    let url;
    try {
      url = new URL(req.url);
    } catch {
      skipped++;
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) { skipped++; continue; }
    if (!options.all && !isApiLike(entry, url)) { skipped++; continue; }

    const method = req.method.toUpperCase();
    const { template, params } = templatePath(url.pathname);
    const key = `${method} ${url.host}${template}`;
    let ep = byKey.get(key);
    if (!ep) {
      ep = {
        method,
        host: url.host,
        origin: url.origin,
        template,
        pathParams: params,
        query: new Map(),
        requestHeaders: new Set(),
        auth: null,
        requestBody: null,
        requestContentType: null,
        responses: new Map(),
        count: 0,
        totalMs: 0,
        timedCount: 0,
      };
      byKey.set(key, ep);
    }
    ep.count++;
    if (typeof entry.time === 'number' && entry.time >= 0) {
      ep.totalMs += entry.time;
      ep.timedCount++;
    }

    for (const [name, value] of url.searchParams) {
      if (isSensitiveName(name)) { sensitiveSeen++; continue; }
      const existing = ep.query.get(name);
      const schema = inferSchema(coerceQueryValue(value));
      if (existing) {
        existing.seen++;
        existing.schema = mergeSchema(existing.schema, schema);
      } else {
        ep.query.set(name, { name, seen: 1, schema });
      }
    }

    const reqHeaders = headerMap(req.headers);
    for (const name of Object.keys(reqHeaders)) {
      if (SENSITIVE_HEADERS.has(name) || isSensitiveName(name)) {
        sensitiveSeen++;
        if (name === 'authorization') {
          ep.auth = /^bearer\s/i.test(reqHeaders[name] || '') ? 'bearer' : 'authorization';
        } else if (name === 'cookie') {
          if (!ep.auth) ep.auth = 'cookie';
        } else if (!ep.auth) {
          ep.auth = 'api-key';
          ep.authHeader = name;
        }
      } else if (name.startsWith('x-') || name === 'content-type' || name === 'accept') {
        ep.requestHeaders.add(name);
      }
    }

    if (req.postData && req.postData.text) {
      const body = parseBody(req.postData.text, req.postData.mimeType);
      if (body !== undefined) {
        const schema = inferSchema(stripSensitive(body));
        ep.requestBody = ep.requestBody ? mergeSchema(ep.requestBody, schema) : schema;
        ep.requestContentType = (req.postData.mimeType || 'application/json').split(';')[0];
      }
    } else if (req.postData && Array.isArray(req.postData.params) && req.postData.params.length) {
      const body = {};
      for (const p of req.postData.params) if (!isSensitiveName(p.name)) body[p.name] = p.value;
      const schema = inferSchema(body);
      ep.requestBody = ep.requestBody ? mergeSchema(ep.requestBody, schema) : schema;
      ep.requestContentType = (req.postData.mimeType || 'application/x-www-form-urlencoded').split(';')[0];
    }

    const res = entry.response || {};
    const status = res.status || 0;
    let resp = ep.responses.get(status);
    if (!resp) {
      resp = { status, count: 0, schema: null, contentType: null };
      ep.responses.set(status, resp);
    }
    resp.count++;
    if (res.content) {
      resp.contentType = (res.content.mimeType || '').split(';')[0] || null;
      if (res.content.text && res.content.encoding !== 'base64') {
        const body = parseBody(res.content.text, res.content.mimeType);
        if (body !== undefined) {
          const schema = inferSchema(stripSensitive(body));
          resp.schema = resp.schema ? mergeSchema(resp.schema, schema) : schema;
        }
      }
    }
  }

  const endpoints = [...byKey.values()]
    .sort((a, b) => a.template.localeCompare(b.template) || a.method.localeCompare(b.method))
    .map((ep) => finalizeEndpoint(ep));

  const usedNames = new Set();
  for (const ep of endpoints) {
    let name = endpointName(ep.method, ep.template);
    let n = 2;
    while (usedNames.has(name)) name = `${endpointName(ep.method, ep.template)}${n++}`;
    usedNames.add(name);
    ep.name = name;
  }

  const hosts = [...new Set(endpoints.map((e) => e.host))];
  if (hosts.length > 1) warnings.push(`Traffic spans ${hosts.length} hosts; generated clients use one base URL, so split captures per host if needed.`);
  if (sensitiveSeen > 0) warnings.push(`${sensitiveSeen} credential-bearing field(s) were seen and excluded; generated clients read credentials from configuration, never from the capture.`);
  if (endpoints.length === 0) warnings.push('No API-like requests found. Re-export the HAR after using the site, or pass --all to include every request.');

  return {
    hosts,
    endpoints,
    warnings,
    stats: {
      entries: entries.length,
      skipped,
      endpoints: endpoints.length,
      requests: endpoints.reduce((sum, e) => sum + e.count, 0),
    },
  };
}

function coerceQueryValue(value) {
  if (/^-?\d+$/.test(value)) return parseInt(value, 10);
  if (/^-?\d+\.\d+$/.test(value)) return parseFloat(value);
  if (value === 'true' || value === 'false') return value === 'true';
  return value;
}

// Removes sensitive fields before schema inference so even their names in
// generated types cannot leak credential shapes. Returns a new value.
function stripSensitive(value) {
  if (Array.isArray(value)) return value.map(stripSensitive);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (!isSensitiveName(key)) out[key] = stripSensitive(val);
    }
    return out;
  }
  return value;
}

function finalizeEndpoint(ep) {
  return {
    method: ep.method,
    host: ep.host,
    origin: ep.origin,
    template: ep.template,
    pathParams: ep.pathParams,
    query: [...ep.query.values()]
      .map((q) => ({
        name: q.name,
        required: q.seen === ep.count,
        seen: q.seen,
        schema: q.schema,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    requestHeaders: [...ep.requestHeaders].sort(),
    auth: ep.auth,
    authHeader: ep.authHeader || null,
    requestBody: ep.requestBody,
    requestContentType: ep.requestContentType,
    responses: [...ep.responses.values()].sort((a, b) => a.status - b.status),
    count: ep.count,
    avgMs: ep.timedCount ? Math.round(ep.totalMs / ep.timedCount) : null,
  };
}

module.exports = {
  parseHar, redactHar, analyzeHar, templatePath, endpointName,
  isSensitiveName, REDACTED,
};
