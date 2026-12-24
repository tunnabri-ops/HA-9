'use strict';

// Schema inference over observed JSON values. Values themselves are never
// stored: only types, property names, optionality and string formats.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function stringFormat(value) {
  if (UUID_RE.test(value)) return 'uuid';
  if (DATE_TIME_RE.test(value)) return 'date-time';
  if (DATE_RE.test(value)) return 'date';
  if (EMAIL_RE.test(value)) return 'email';
  if (/^https?:\/\/\S+$/.test(value)) return 'uri';
  return null;
}

function emptySchema() {
  return { types: [], formats: [], properties: {}, required: [], items: null, count: 0 };
}

function inferSchema(value) {
  const schema = emptySchema();
  schema.count = 1;
  if (value === null || value === undefined) {
    schema.types = ['null'];
  } else if (Array.isArray(value)) {
    schema.types = ['array'];
    for (const item of value) {
      const itemSchema = inferSchema(item);
      schema.items = schema.items ? mergeSchema(schema.items, itemSchema) : itemSchema;
    }
  } else if (typeof value === 'object') {
    schema.types = ['object'];
    for (const [key, val] of Object.entries(value)) {
      schema.properties[key] = inferSchema(val);
      schema.required.push(key);
    }
  } else if (typeof value === 'number') {
    schema.types = [Number.isInteger(value) ? 'integer' : 'number'];
  } else if (typeof value === 'boolean') {
    schema.types = ['boolean'];
  } else {
    schema.types = ['string'];
    const format = stringFormat(String(value));
    if (format) schema.formats = [format];
  }
  return schema;
}

function mergeTypes(a, b) {
  const set = new Set([...a, ...b]);
  if (set.has('integer') && set.has('number')) set.delete('integer');
  return [...set].sort();
}

// Merges b into a copy of a. A property stays required only if it was
// present in every observed object.
function mergeSchema(a, b) {
  if (!a) return b;
  if (!b) return a;
  const out = {
    types: mergeTypes(a.types, b.types),
    formats: a.formats.filter((f) => b.formats.includes(f)),
    properties: {},
    required: [],
    items: null,
    count: a.count + b.count,
  };
  const keys = new Set([...Object.keys(a.properties), ...Object.keys(b.properties)]);
  for (const key of keys) {
    const pa = a.properties[key];
    const pb = b.properties[key];
    out.properties[key] = pa && pb ? mergeSchema(pa, pb) : (pa || pb);
    if (pa && pb && a.required.includes(key) && b.required.includes(key)) {
      out.required.push(key);
    }
  }
  out.items = a.items && b.items ? mergeSchema(a.items, b.items) : (a.items || b.items);
  return out;
}

function isNullable(schema) {
  return schema.types.includes('null');
}

function nonNullTypes(schema) {
  return schema.types.filter((t) => t !== 'null');
}

// --- TypeScript rendering -------------------------------------------------

function tsType(schema, indent = 0) {
  if (!schema) return 'unknown';
  const parts = nonNullTypes(schema).map((type) => {
    switch (type) {
      case 'string': return 'string';
      case 'integer':
      case 'number': return 'number';
      case 'boolean': return 'boolean';
      case 'array': {
        const inner = schema.items ? tsType(schema.items, indent) : 'unknown';
        return inner.includes('|') || inner.includes('{') ? `Array<${inner}>` : `${inner}[]`;
      }
      case 'object': return tsObject(schema, indent);
      default: return 'unknown';
    }
  });
  if (parts.length === 0) return 'null';
  const joined = [...new Set(parts)].join(' | ');
  return isNullable(schema) ? `${joined} | null` : joined;
}

function tsObject(schema, indent) {
  const keys = Object.keys(schema.properties).sort();
  if (keys.length === 0) return 'Record<string, unknown>';
  const pad = '  '.repeat(indent + 1);
  const closePad = '  '.repeat(indent);
  const lines = keys.map((key) => {
    const optional = schema.required.includes(key) ? '' : '?';
    const name = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
    return `${pad}${name}${optional}: ${tsType(schema.properties[key], indent + 1)};`;
  });
  return `{\n${lines.join('\n')}\n${closePad}}`;
}

// --- Python rendering -----------------------------------------------------

function pyType(schema) {
  if (!schema) return 'Any';
  const parts = nonNullTypes(schema).map((type) => {
    switch (type) {
      case 'string': return 'str';
      case 'integer': return 'int';
      case 'number': return 'float';
      case 'boolean': return 'bool';
      case 'array': return `list[${schema.items ? pyType(schema.items) : 'Any'}]`;
      case 'object': return 'dict[str, Any]';
      default: return 'Any';
    }
  });
  if (parts.length === 0) return 'None';
  const joined = [...new Set(parts)].join(' | ');
  return isNullable(schema) ? `${joined} | None` : joined;
}

// --- OpenAPI / JSON Schema rendering --------------------------------------

function jsonSchema(schema) {
  if (!schema) return {};
  const types = nonNullTypes(schema);
  if (types.length > 1) {
    return {
      anyOf: types.map((t) => jsonSchema({ ...schema, types: [t] })),
      ...(isNullable(schema) ? { nullable: true } : {}),
    };
  }
  const type = types[0];
  if (!type) return { type: 'null' };
  const out = { type };
  if (type === 'string' && schema.formats.length === 1) out.format = schema.formats[0];
  if (type === 'array') out.items = schema.items ? jsonSchema(schema.items) : {};
  if (type === 'object') {
    out.properties = {};
    for (const key of Object.keys(schema.properties).sort()) {
      out.properties[key] = jsonSchema(schema.properties[key]);
    }
    if (schema.required.length) out.required = [...schema.required].sort();
    out.additionalProperties = true;
  }
  if (isNullable(schema)) out.nullable = true;
  return out;
}

module.exports = { inferSchema, mergeSchema, tsType, pyType, jsonSchema, stringFormat, UUID_RE };
