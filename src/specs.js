// 官方规格层：从文档站拉取 llms.txt 索引与媒体接口的 OpenAPI JSON，缓存到本地，
// 解析出「每个接口支持哪些模型、每个参数的类型 / 枚举 / 范围 / 必填」。
// 工具描述里的模型清单与请求校验都以这里为准；拉不到时退回内置清单，插件照常可用。
//
// 文档站内容是外部数据：只取结构化字段（枚举、类型、范围、必填）和截断后的说明文字，
// 不把任何外部文本当作指令使用；解析失败只影响清单新鲜度，不会触发任何计费请求。
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

// 允许抓取的文档域名（国内站与全球站）；其余域名一律拒绝。
export const SPEC_HOSTS = ['platform.minimaxi.com', 'platform.minimax.cn', 'platform.minimax.io'];
export const DOCS_BASES = ['https://platform.minimaxi.com', 'https://platform.minimax.cn', 'https://platform.minimax.io'];
export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const INDEX_PATH = '/docs/llms.txt';
const MODELS_PATH = '/docs/faq/models.md';
const GROUPS = ['image/', 'video/', 'speech/', 'music/'];
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{1,80}$/;
const INDEX_LIMIT = 2 * 1024 * 1024;
const SPEC_LIMIT = 4 * 1024 * 1024;
const PAGE_LIMIT = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 20000;
const FETCH_CONCURRENCY = 5;

const clip = (value, max) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
};
const messageOf = error => (typeof error?.message === 'string' && error.message ? error.message : String(error));

/** 模型 ID 至少含一个连字符或是 asr-*，用来把 `480P` 这类枚举值挡在模型清单之外。 */
function looksLikeModel(id) {
  return MODEL_ID.test(id) && (id.includes('-') || /^asr/i.test(id));
}

// ── 索引与模型列表页 ────────────────────────────────────────────────────────

/** 解析 llms.txt：返回文档页与 OpenAPI 规格链接（不含 AsyncAPI）。 */
export function parseIndex(text) {
  const pages = [];
  const specs = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = /^\s*-\s*\[([^\]]*)\]\(([^)]+)\)/.exec(line);
    if (!match) continue;
    const title = match[1].trim();
    const link = match[2].trim();
    let pathname;
    try { pathname = link.startsWith('/') ? link : new URL(link).pathname; } catch { continue; }
    if (/\/docs\/api-reference\/.+\.json$/.test(pathname) && !/asyncapi/i.test(pathname)) {
      specs.push({ name: pathname.replace('/docs/api-reference/', ''), path: pathname, url: link });
    } else if (/\.md$/.test(pathname)) {
      pages.push({ title, path: pathname.replace(/^\/docs\//, ''), url: link.startsWith('/') ? pathname : link });
    }
  }
  return { pages, specs };
}

/** 解析模型列表页：返回「可用模型 → 类别」与「已退役模型」两份表。 */
export function parseModelsPage(markdown) {
  const available = new Map();
  const retired = new Set();
  let section = '';
  for (const line of String(markdown || '').split(/\r?\n/)) {
    const heading = /^#{2,3}\s+(.+?)\s*$/.exec(line);
    if (heading) { section = heading[1].toLowerCase(); continue; }
    const row = /^\|\s*\[?([A-Za-z0-9][A-Za-z0-9._-]*)\]?(?:\([^)]*\))?\s*\|/.exec(line);
    if (!row) continue;
    const id = row[1];
    if (!looksLikeModel(id)) continue;
    if (/retired|下线/.test(section)) retired.add(id);
    else if (/video|视频/.test(section)) available.set(id, 'video');
    else if (/image|图片/.test(section)) available.set(id, 'image');
    else if (/speech|audio|voice|语音/.test(section)) available.set(id, 'speech');
    else if (/music|音乐/.test(section)) available.set(id, 'music');
    else if (/llm|language|语言/.test(section)) available.set(id, 'chat');
  }
  return { available, retired };
}

// ── OpenAPI 解析 ────────────────────────────────────────────────────────────

/** 解析本文档内的 $ref；外部引用原样返回。 */
export function resolveRef(spec, node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return node;
  if (typeof node.$ref !== 'string') return node;
  if (!node.$ref.startsWith('#/')) return node;
  let target = spec;
  for (const part of node.$ref.slice(2).split('/')) target = target?.[part];
  return resolveRef(spec, target, depth + 1);
}

function categoryOfSpec(name) {
  const group = String(name || '').split('/')[0];
  return ['image', 'video', 'speech', 'music'].includes(group) ? group : undefined;
}

/** 模型字段的 enum 加上描述里「Currently supported models: `A`, `B`」这类句子。 */
function modelsOf(property) {
  const ids = new Set();
  for (const value of property?.enum || []) if (typeof value === 'string' && looksLikeModel(value)) ids.add(value);
  const description = String(property?.description || '');
  const phrases = description.match(/(?:currently (?:supported|available)(?: models?)?|currently supports|目前支持)[^\n]*/gi) || [];
  for (const phrase of phrases) for (const found of phrase.matchAll(/`([^`]+)`/g)) if (looksLikeModel(found[1])) ids.add(found[1]);
  return [...ids];
}

/** 描述里逐模型的要点：- **`MiniMax-H3-Lite`**：… 或 - `MiniMax-H3`：…。 */
function bulletsOf(description) {
  const out = new Map();
  const text = String(description || '');
  // 说明文字里的强调标记对模型没有意义，去掉再截断。
  const plain = value => clip(String(value).replace(/[*`]/g, ''), 160);
  for (const found of text.matchAll(/-\s*\*\*`([^`]+)`\*\*\s*[:：]\s*([^\n]+)/g)) if (looksLikeModel(found[1])) out.set(found[1], plain(found[2]));
  for (const found of text.matchAll(/-\s*`([^`]+)`\s*[:：]\s*([^\n]+)/g)) if (looksLikeModel(found[1]) && !out.has(found[1])) out.set(found[1], plain(found[2]));
  return out;
}

function mergedBody(specs) {
  // 同一路径在多份规格里各写一部分参数（例如 v1 视频的文生 / 图生 / 首尾帧）：属性取并集，必填取交集。
  const properties = {};
  const requiredSets = [];
  for (const spec of specs) {
    const body = spec?.body;
    if (!body || typeof body !== 'object') continue;
    for (const [key, value] of Object.entries(body.properties || {})) if (!(key in properties)) properties[key] = value;
    if (Array.isArray(body.required)) requiredSets.push(new Set(body.required));
  }
  if (!Object.keys(properties).length) return null;
  const required = requiredSets.length ? [...requiredSets[0]].filter(key => requiredSets.every(set => set.has(key))) : [];
  return { type: 'object', properties, required };
}

/** 把一份 OpenAPI 解析成接口列表。 */
export function parseOperations(name, spec) {
  const category = categoryOfSpec(name);
  const byId = new Map();
  for (const [path, item] of Object.entries(spec?.paths || {})) {
    for (const method of METHODS) {
      const operation = item?.[method];
      if (!operation || typeof operation !== 'object') continue;
      const content = operation.requestBody?.content || {};
      const json = content['application/json']?.schema;
      const form = content['multipart/form-data']?.schema;
      const body = resolveRef(spec, json || form) || null;
      const responseContent = operation.responses?.['200']?.content || {};
      const response = resolveRef(spec, responseContent['application/json']?.schema) || null;
      const properties = body?.properties || {};
      const modelProperty = properties.model ? resolveRef(spec, properties.model) : undefined;
      const models = modelProperty ? modelsOf(modelProperty) : [];
      const notes = new Map();
      if (modelProperty) for (const [id, note] of bulletsOf(modelProperty.description)) notes.set(id, note);
      for (const [key, raw] of Object.entries(properties)) {
        if (key === 'model') continue;
        for (const [id, note] of bulletsOf(resolveRef(spec, raw)?.description)) if (!notes.has(id)) notes.set(id, key + ' ' + note);
      }
      const id = method.toUpperCase() + ' ' + path;
      const entry = {
        id, spec: name, path, method: method.toUpperCase(), category,
        summary: clip(operation.summary, 200),
        requestTypes: Object.keys(content),
        body, response, models, notes,
        multipart: !json && !!form,
        streaming: 'stream' in properties || 'text/event-stream' in responseContent,
        async: !!response?.properties?.task_id,
      };
      const previous = byId.get(id);
      if (!previous) { byId.set(id, entry); continue; }
      mergeOperation(previous, entry);
    }
  }
  return [...byId.values()];
}

/** 同一条接口（路径 + 方法相同）合并模型、说明与参数；参数取并集，必填取交集。 */
function mergeOperation(previous, next) {
  previous.models = [...new Set([...previous.models, ...next.models])];
  for (const [model, note] of next.notes) if (!previous.notes.has(model)) previous.notes.set(model, note);
  previous.body = mergedBody([{ body: previous.body }, { body: next.body }]);
  previous.multipart = previous.multipart && next.multipart;
  previous.streaming = previous.streaming || next.streaming;
  previous.async = previous.async || next.async;
  previous.specs = [...new Set([...(previous.specs || [previous.spec]), next.spec])];
}

// ── 请求体校验（JSON Schema 子集）──────────────────────────────────────────

function typeMatches(type, value) {
  switch (type) {
    case 'string': return typeof value === 'string';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'integer': return Number.isInteger(value);
    case 'boolean': return typeof value === 'boolean';
    case 'null': return value === null;
    case 'array': return Array.isArray(value);
    case 'object': return value !== null && typeof value === 'object' && !Array.isArray(value);
    default: return true;
  }
}

/** 在多份文档里依次解析 $ref：合并后的接口参数可能来自不同文档。 */
function resolveAny(specs, node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return node;
  if (typeof node.$ref !== 'string' || !node.$ref.startsWith('#/')) return node;
  for (const spec of specs) {
    let target = spec;
    for (const part of node.$ref.slice(2).split('/')) target = target?.[part];
    if (target && target !== node) return resolveAny(specs, target, depth + 1);
  }
  return node;
}

function check(specs, rawSchema, value, path, errors, depth) {
  if (errors.length >= 8 || depth > 12) return;
  const schema = resolveAny(specs, rawSchema);
  if (!schema || typeof schema !== 'object') return;
  const branches = schema.oneOf || schema.anyOf;
  if (Array.isArray(branches)) {
    const before = errors.length;
    for (const branch of branches) {
      const trial = [];
      check(specs, branch, value, path, trial, depth + 1);
      if (!trial.length) return;
    }
    if (errors.length === before) errors.push(path + ' 不符合任何允许的形态');
    return;
  }
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length && !types.some(type => typeMatches(type, value))) {
    errors.push(path + ' 必须是 ' + types.join(' 或 '));
    return;
  }
  if (Array.isArray(schema.enum) && !schema.enum.some(item => item === value)) {
    errors.push(path + ' 必须是 ' + schema.enum.map(item => JSON.stringify(item)).join(' / ') + ' 之一');
    return;
  }
  if (schema.const !== undefined && value !== schema.const) {
    errors.push(path + ' 必须是 ' + JSON.stringify(schema.const));
    return;
  }
  if (typeof value === 'string') {
    if (Number.isInteger(schema.minLength) && value.length < schema.minLength) errors.push(path + ' 至少 ' + schema.minLength + ' 个字符');
    if (Number.isInteger(schema.maxLength) && value.length > schema.maxLength) errors.push(path + ' 最多 ' + schema.maxLength + ' 个字符');
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) errors.push(path + ' 不能小于 ' + schema.minimum);
    if (typeof schema.maximum === 'number' && value > schema.maximum) errors.push(path + ' 不能大于 ' + schema.maximum);
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) errors.push(path + ' 必须大于 ' + schema.exclusiveMinimum);
    if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) errors.push(path + ' 必须小于 ' + schema.exclusiveMaximum);
  }
  if (Array.isArray(value)) {
    if (Number.isInteger(schema.minItems) && value.length < schema.minItems) errors.push(path + ' 至少 ' + schema.minItems + ' 项');
    if (Number.isInteger(schema.maxItems) && value.length > schema.maxItems) errors.push(path + ' 最多 ' + schema.maxItems + ' 项');
    if (schema.items) value.forEach((item, index) => check(specs, schema.items, item, path + '[' + index + ']', errors, depth + 1));
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const properties = schema.properties || {};
    for (const key of schema.required || []) if (!(key in value)) errors.push(path + '.' + key + ' 不能缺省');
    for (const [key, item] of Object.entries(value)) {
      if (key in properties) { check(specs, properties[key], item, path + '.' + key, errors, depth + 1); continue; }
      if (schema.additionalProperties === false) errors.push(path + '.' + key + ' 不是该接口的参数');
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') check(specs, schema.additionalProperties, item, path + '.' + key, errors, depth + 1);
    }
  }
}

/**
 * 按接口规格校验请求体。
 * @param {object} operation parseOperations 的结果。
 * @param {object[]} specs 该接口所属的 OpenAPI 文档（用于解析 $ref；合并后的接口可能来自多份）。
 * @param {object} body 待发送的请求体。
 * @returns {string[]} 问题列表；空数组表示通过。
 */
export function validateBody(operation, specs, body) {
  const docs = Array.isArray(specs) ? specs : specs ? [specs] : [];
  if (!operation?.body || !docs.length) return [];
  const errors = [];
  check(docs, operation.body, body, 'body', errors, 0);
  return errors;
}

// ── 清单 ────────────────────────────────────────────────────────────────────

/** 把索引、规格与模型列表页合成一份清单。 */
export function buildCatalog({ index, specs, modelsPage, source = 'live', host = null, fetchedAt = null, error = null } = {}) {
  // 同一接口可能出现在多份规格里（v1 视频的文生 / 图生 / 首尾帧）：按「方法 + 路径」合并。
  const merged = new Map();
  for (const [name, spec] of Object.entries(specs || {})) {
    let parsed = [];
    try { parsed = parseOperations(name, spec); } catch { /* 单份规格解析失败不影响其余 */ }
    for (const operation of parsed) {
      const previous = merged.get(operation.id);
      if (previous) mergeOperation(previous, operation);
      else merged.set(operation.id, { ...operation, specs: [name] });
    }
  }
  const operations = [...merged.values()];
  const page = parseModelsPage(modelsPage);
  const models = new Map();
  for (const operation of operations) {
    for (const id of operation.models) {
      const row = models.get(id) || { id, category: operation.category, operations: [], notes: [], retired: false, documented: false };
      if (!row.operations.includes(operation.id)) row.operations.push(operation.id);
      const note = operation.notes.get(id);
      if (note && !row.notes.includes(note)) row.notes.push(note);
      models.set(id, row);
    }
  }
  for (const row of models.values()) {
    row.retired = page.retired.has(row.id);
    row.documented = page.available.has(row.id);
    row.notes = row.notes.slice(0, 4);
  }
  return { source, host, fetchedAt, error, operations, models: [...models.values()], pages: index?.pages || [], specs: specs || {} };
}

// 内置兜底：拉不到规格时用这份清单，模型与接口路径来自官方文档（核对日期 2026-12-05）。
// 没有请求体 schema，因此只做模型与接口的匹配，不做字段级校验。
const BUILTIN_OPERATIONS = [
  { id: 'POST /v1/images/generations', path: '/v1/images/generations', method: 'POST', category: 'image', models: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'], notes: {} },
  { id: 'POST /v1/images/edits', path: '/v1/images/edits', method: 'POST', category: 'image', models: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'], notes: {} },
  { id: 'POST /v1/image_generation', path: '/v1/image_generation', method: 'POST', category: 'image', models: ['image-01', 'image-01-live'], notes: {} },
  { id: 'POST /v2/video_generation', path: '/v2/video_generation', method: 'POST', category: 'video', models: ['MiniMax-H3', 'MiniMax-H3-Highspeed', 'MiniMax-H3-Lite', 'MiniMax-H3-Max'], notes: {} },
  { id: 'POST /v1/video_generation', path: '/v1/video_generation', method: 'POST', category: 'video', models: ['MiniMax-Hailuo-2.3', 'MiniMax-Hailuo-2.3-Fast', 'MiniMax-Hailuo-02'], notes: {} },
  { id: 'POST /v1/t2a_v2', path: '/v1/t2a_v2', method: 'POST', category: 'speech', models: ['speech-2.8-hd', 'speech-2.8-turbo', 'speech-2.6-hd', 'speech-2.6-turbo', 'speech-02-hd', 'speech-02-turbo'], notes: {} },
  { id: 'POST /v1/t2a_async_v2', path: '/v1/t2a_async_v2', method: 'POST', category: 'speech', models: ['speech-2.8-hd', 'speech-2.8-turbo', 'speech-2.6-hd', 'speech-2.6-turbo', 'speech-02-hd', 'speech-02-turbo'], notes: {} },
  { id: 'POST /v1/speech_to_text', path: '/v1/speech_to_text', method: 'POST', category: 'speech', models: ['asr-1.0'], notes: {} },
  { id: 'POST /v1/get_voice', path: '/v1/get_voice', method: 'POST', category: 'speech', models: [], notes: {} },
  { id: 'POST /v1/music_generation', path: '/v1/music_generation', method: 'POST', category: 'music', models: ['music-3.0', 'music-2.6', 'music-cover'], notes: {} },
].map(operation => ({ ...operation, spec: null, summary: '', requestTypes: [], body: null, response: null, multipart: false, streaming: false, async: false }));
const BUILTIN_RETIRED = new Set(['music-3.0', 'music-2.6', 'music-cover']);
const BUILTIN_PAGES = [
  { title: 'Image Generation Guide', path: 'guides/image-generation.md', url: '/docs/guides/image-generation.md' },
  { title: 'Video Generation', path: 'guides/video-generation.md', url: '/docs/guides/video-generation.md' },
  { title: 'Synchronous Text-to-Speech Guide (WebSocket)', path: 'guides/speech-t2a-websocket.md', url: '/docs/guides/speech-t2a-websocket.md' },
  { title: 'Async Long TTS Guide', path: 'guides/speech-t2a-async.md', url: '/docs/guides/speech-t2a-async.md' },
  { title: 'Speech-to-Text', path: 'guides/speech-to-text.md', url: '/docs/guides/speech-to-text.md' },
  { title: 'Model List', path: 'faq/models.md', url: '/docs/faq/models.md' },
];

/** 内置兜底清单。 */
export function builtinCatalog(error = null) {
  const models = new Map();
  for (const operation of BUILTIN_OPERATIONS) {
    for (const id of operation.models) {
      const row = models.get(id) || { id, category: operation.category, operations: [], notes: [], retired: BUILTIN_RETIRED.has(id), documented: !BUILTIN_RETIRED.has(id) };
      row.operations.push(operation.id);
      models.set(id, row);
    }
  }
  return { source: 'builtin', host: null, fetchedAt: null, error, operations: BUILTIN_OPERATIONS, models: [...models.values()], pages: BUILTIN_PAGES, specs: {} };
}

/** 某个接口在清单里的记录。 */
export function findOperation(catalog, id) {
  return catalog?.operations?.find(operation => operation.id === id) || null;
}

/** 某个模型在清单里的记录。 */
export function findModel(catalog, id) {
  return catalog?.models?.find(model => model.id === id) || null;
}

/** 把一组模型写成「ID（备注）」形式，供工具描述使用。 */
export function describeModels(catalog, ids) {
  const rows = ids.map(id => findModel(catalog, id)).filter(Boolean);
  if (!rows.length) return '（清单里没有可用模型）';
  return rows.map(row => (row.notes.length ? row.id + '（' + row.notes[0] + '）' : row.id)).join('、');
}

// ── 抓取与缓存 ──────────────────────────────────────────────────────────────

const fileOf = name => name.replace(/[^A-Za-z0-9._-]+/g, '__') + '.json';

async function readBounded(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const parts = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new Error('规格文件超过大小限制');
      parts.push(value);
    }
  } finally { try { await reader.cancel(); } catch { /* 已读完 */ } reader.releaseLock(); }
  return Buffer.concat(parts, size).toString('utf8');
}

async function getText(fetchImpl, url, limit, signal) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || !SPEC_HOSTS.includes(target.hostname)) throw new Error('规格来源不在允许的域名内');
  const response = await fetchImpl(target.href, {
    headers: { accept: 'text/plain, application/json' },
    redirect: 'follow',
    signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const final = new URL(response.url || target.href);
  if (final.protocol !== 'https:' || !SPEC_HOSTS.includes(final.hostname)) throw new Error('规格来源跳转到了允许的域名之外');
  return readBounded(response, limit);
}

async function fetchLive(base, fetchImpl, signal) {
  const indexText = await getText(fetchImpl, base + INDEX_PATH, INDEX_LIMIT, signal);
  const index = parseIndex(indexText);
  const wanted = index.specs.filter(item => GROUPS.some(group => item.name.startsWith(group)));
  const fetched = new Map();
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const position = cursor++;
      if (position >= wanted.length) return;
      const item = wanted[position];
      const url = item.url.startsWith('http') ? item.url : base + item.path;
      try { fetched.set(item.name, JSON.parse(await getText(fetchImpl, url, SPEC_LIMIT, signal))); } catch { /* 单份规格失败不影响其余 */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, wanted.length) }, worker));
  // 按索引里的顺序落盘与解析，避免并发完成顺序影响模型清单的排序。
  const specs = {};
  for (const item of wanted) if (fetched.has(item.name)) specs[item.name] = fetched.get(item.name);
  const modelsPage = await getText(fetchImpl, base + MODELS_PATH, PAGE_LIMIT, signal).catch(() => '');
  return { host: base, fetchedAt: Date.now(), indexText, index, specs, modelsPage };
}

async function writeAtomic(file, text) {
  const temp = file + '.' + randomUUID() + '.tmp';
  await writeFile(temp, text, { mode: 0o600 });
  await rename(temp, file);
}

async function readCache(dir) {
  try {
    const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
    if (!manifest || typeof manifest.fetchedAt !== 'number' || !Array.isArray(manifest.specs)) return null;
    const indexText = await readFile(join(dir, 'index.txt'), 'utf8');
    const modelsPage = await readFile(join(dir, 'models.md'), 'utf8').catch(() => '');
    const specs = {};
    for (const name of manifest.specs) {
      try { specs[name] = JSON.parse(await readFile(join(dir, fileOf(name)), 'utf8')); } catch { /* 损坏的缓存文件直接跳过 */ }
    }
    return { host: manifest.host || null, fetchedAt: manifest.fetchedAt, indexText, index: parseIndex(indexText), specs, modelsPage };
  } catch { return null; }
}

async function writeCache(dir, bundle) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const names = Object.keys(bundle.specs);
  for (const name of names) await writeAtomic(join(dir, fileOf(name)), JSON.stringify(bundle.specs[name]));
  await writeAtomic(join(dir, 'index.txt'), bundle.indexText);
  await writeAtomic(join(dir, 'models.md'), bundle.modelsPage);
  await writeAtomic(join(dir, 'manifest.json'), JSON.stringify({ host: bundle.host, fetchedAt: bundle.fetchedAt, specs: names }));
}

/**
 * 取得规格包：优先用未过期的缓存，否则实时拉取；实时失败退回缓存，没有缓存则返回空包。
 * @param {object} options
 * @param {string} options.cacheDir 插件数据目录。
 * @param {Function} [options.fetchImpl]
 * @param {AbortSignal} [options.signal]
 * @param {boolean} [options.force] 忽略缓存有效期，强制实时拉取。
 * @param {number} [options.ttlMs]
 * @param {Function} [options.now]
 * @param {string[]} [options.bases]
 */
export async function loadSpecBundle({ cacheDir, fetchImpl = fetch, signal, force = false, ttlMs = DEFAULT_TTL_MS, now = Date.now, bases = DOCS_BASES } = {}) {
  const dir = join(cacheDir, 'specs');
  const cached = cacheDir ? await readCache(dir) : null;
  if (!force && cached && now() - cached.fetchedAt < ttlMs) return { ...cached, source: 'cache' };
  let lastError = null;
  for (const base of bases) {
    try {
      const bundle = await fetchLive(base, fetchImpl, signal);
      if (cacheDir) await writeCache(dir, bundle).catch(() => {});
      return { ...bundle, source: 'live' };
    } catch (error) {
      lastError = error;
      if (signal?.aborted) break;
    }
  }
  if (cached) return { ...cached, source: 'cache', error: messageOf(lastError) };
  return { source: 'none', host: null, fetchedAt: null, error: messageOf(lastError), indexText: '', index: { pages: [], specs: [] }, specs: {}, modelsPage: '' };
}

/** 由规格包得到清单；没有任何规格时退回内置清单。 */
export function catalogFromBundle(bundle) {
  if (!bundle || !Object.keys(bundle.specs || {}).length) return builtinCatalog(bundle?.error || '没有可用的官方规格');
  const catalog = buildCatalog(bundle);
  if (!catalog.operations.length) return builtinCatalog('官方规格里没有可识别的媒体接口');
  return catalog;
}

/** 取某个文档页的正文（给 minimax_docs 用）；只允许官方域名。 */
export async function fetchDocPage({ path, fetchImpl = fetch, signal, bases = DOCS_BASES, limit = 200000 }) {
  const clean = String(path || '').replace(/^\/+/, '');
  if (!/^docs\/[\w./-]+\.md$/.test(clean) || clean.includes('..')) throw new Error('文档路径必须是 /docs/ 下的 .md 页面');
  let lastError = null;
  for (const base of bases) {
    try { return { base, text: (await getText(fetchImpl, base + '/' + clean, PAGE_LIMIT, signal)).slice(0, limit) }; }
    catch (error) { lastError = error; if (signal?.aborted) break; }
  }
  throw new Error('读取官方文档失败：' + messageOf(lastError));
}
