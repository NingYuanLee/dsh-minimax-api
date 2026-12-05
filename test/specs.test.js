import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import {
  parseIndex, parseModelsPage, parseOperations, validateBody, buildCatalog, builtinCatalog,
  loadSpecBundle, catalogFromBundle, fetchDocPage, findOperation, describeModels, SPEC_HOSTS,
} from '../src/specs.js';

const INDEX = [
  '# MiniMax API Docs',
  '- [Image Generation Guide](https://platform.minimaxi.com/docs/guides/image-generation.md): 图片生成',
  '- [Model List](https://platform.minimaxi.com/docs/faq/models.md)',
  '- [v2](/docs/api-reference/video/generation/api/v2-video-generation.json)',
  '- [asyncapi](/docs/api-reference/speech/t2a/api/asyncapi.json)',
  '- [openapi](/docs/api-reference/image/generation/api/h3-image-generations.json)',
].join('\n');

const MODELS_PAGE = [
  '# Model List',
  '## Available Models',
  '### LLM',
  '| Model | Description |',
  '| :- | :- |',
  '| [MiniMax-M4](https://x/m4.md) | flagship |',
  '### Video Models',
  '| [MiniMax-H3](https://x/h3.md) | video |',
  '### Image Models',
  '| [MiniMax-H3-Image](https://x/h3i.md) | image |',
  '## Retired Models',
  '| Model | Type | Status |',
  '| :- | :- | :- |',
  '| music-3.0 | Music | Retired |',
  '| MiniMax-M2.7 | LLM | Retired |',
].join('\n');

const VIDEO_SPEC = {
  openapi: '3.1.0',
  paths: {
    '/v2/video_generation': {
      post: {
        summary: 'Create video generation task',
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Req' } } } },
        responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { task_id: { type: 'string' } } } } } } },
      },
    },
  },
  components: {
    schemas: {
      Req: {
        type: 'object', required: ['model', 'content', 'resolution', 'duration'], additionalProperties: false,
        properties: {
          model: {
            type: 'string', enum: ['MiniMax-H3', 'MiniMax-H3-Lite'],
            description: 'Model name. Currently available: `MiniMax-H3`, `MiniMax-H3-Lite`, `MiniMax-H3-Max-Turbo`.\n\n- **`MiniMax-H3`**: **the variant for high-quality video creation.** Supports `768P` / `2K`.\n- **`MiniMax-H3-Lite`**: **the lightweight variant.** `2K` is not supported.',
          },
          content: { type: 'array', minItems: 1, items: { $ref: '#/components/schemas/Item' } },
          resolution: { type: 'string', enum: ['480P', '768P', '2K'] },
          duration: { type: 'integer', minimum: 4, maximum: 15 },
          ratio: { type: 'string', enum: ['adaptive', '16:9'] },
          generate_audio: { type: 'boolean' },
        },
      },
      Item: {
        type: 'object', required: ['type'], additionalProperties: false,
        properties: { type: { type: 'string', enum: ['text', 'image_url'] }, text: { type: 'string', maxLength: 7000 }, role: { type: 'string', enum: ['first_frame', 'last_frame'] } },
      },
    },
  },
};

test('索引：分出文档页与 OpenAPI 规格，跳过 AsyncAPI', () => {
  const { pages, specs } = parseIndex(INDEX);
  assert.deepEqual(pages.map(page => page.path), ['guides/image-generation.md', 'faq/models.md']);
  assert.deepEqual(specs.map(spec => spec.name), ['video/generation/api/v2-video-generation.json', 'image/generation/api/h3-image-generations.json']);
});

test('模型列表页：可用模型按类别归类，退役模型单独成表', () => {
  const { available, retired } = parseModelsPage(MODELS_PAGE);
  assert.equal(available.get('MiniMax-M4'), 'chat');
  assert.equal(available.get('MiniMax-H3'), 'video');
  assert.equal(available.get('MiniMax-H3-Image'), 'image');
  assert.ok(retired.has('music-3.0')); assert.ok(retired.has('MiniMax-M2.7'));
  assert.ok(!available.has('Model'), '表头不算模型');
});

test('接口解析：模型取 enum 与描述的并集，备注去掉强调标记', () => {
  const [operation] = parseOperations('video/generation/v2.json', VIDEO_SPEC);
  assert.equal(operation.id, 'POST /v2/video_generation');
  assert.deepEqual(operation.models, ['MiniMax-H3', 'MiniMax-H3-Lite', 'MiniMax-H3-Max-Turbo']);
  assert.match(operation.notes.get('MiniMax-H3-Lite'), /lightweight variant/);
  assert.doesNotMatch(operation.notes.get('MiniMax-H3-Lite'), /[*`]/);
  assert.equal(operation.async, true);
  assert.equal(operation.category, 'video');
});

test('请求校验：类型、枚举、范围、必填、未知字段与嵌套数组', () => {
  const [operation] = parseOperations('video/generation/v2.json', VIDEO_SPEC);
  const good = { model: 'MiniMax-H3', content: [{ type: 'text', text: 'hi' }], resolution: '2K', duration: 5, ratio: '16:9', generate_audio: false };
  assert.deepEqual(validateBody(operation, [VIDEO_SPEC], good), []);
  const cases = [
    [{ ...good, resolution: '8K' }, /resolution/],
    [{ ...good, duration: 3 }, /duration/],
    [{ ...good, duration: 5.5 }, /duration/],
    [{ ...good, generate_audio: 'no' }, /generate_audio/],
    [{ ...good, bogus: 1 }, /bogus/],
    [{ ...good, content: [] }, /content/],
    [{ ...good, content: [{ type: 'text', text: 'x'.repeat(7001) }] }, /text/],
    [{ ...good, content: [{ type: 'text', text: 'x', role: 'reference_image' }] }, /role/],
  ];
  for (const [body, pattern] of cases) assert.match(validateBody(operation, [VIDEO_SPEC], body).join('；'), pattern);
  const missing = validateBody(operation, [VIDEO_SPEC], { model: 'MiniMax-H3' });
  assert.equal(missing.length, 3, '三个必填字段各报一次');
  assert.deepEqual(validateBody({ body: null }, [], {}), [], '没有规格时不做校验');
});

test('清单：同一接口跨规格合并，退役与备注落到模型上', () => {
  const legacy = {
    openapi: '3.1.0',
    paths: { '/v1/image_generation': { post: { requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['model', 'prompt'], properties: { model: { type: 'string', enum: ['image-01'] }, prompt: { type: 'string' }, subject_reference: { type: 'array' } } } } } }, responses: { 200: { content: { 'application/json': { schema: { type: 'object' } } } } } } } },
  };
  const catalog = buildCatalog({
    specs: { 'image/generation/a.json': legacy, 'image/generation/b.json': { ...legacy, paths: { '/v1/image_generation': { post: { requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['model', 'prompt'], properties: { model: { type: 'string', enum: ['image-01-live'] }, prompt: { type: 'string' }, style: { type: 'object' } } } } } }, responses: { 200: { content: { 'application/json': { schema: { type: 'object' } } } } } } } } } },
    modelsPage: MODELS_PAGE,
  });
  const operations = catalog.operations.filter(operation => operation.id === 'POST /v1/image_generation');
  assert.equal(operations.length, 1, '同一路径只留一条');
  assert.deepEqual(operations[0].models, ['image-01', 'image-01-live']);
  assert.deepEqual(Object.keys(operations[0].body.properties).sort(), ['model', 'prompt', 'style', 'subject_reference']);
  assert.deepEqual(operations[0].body.required, ['model', 'prompt']);
  assert.deepEqual(findOperation(catalog, 'POST /v1/image_generation').specs, ['image/generation/a.json', 'image/generation/b.json']);
  assert.match(describeModels(catalog, ['image-01']), /image-01/);
  const builtin = builtinCatalog();
  assert.equal(builtin.source, 'builtin');
  assert.ok(builtin.models.find(model => model.id === 'music-3.0').retired);
  assert.ok(findOperation(builtin, 'POST /v2/video_generation').models.includes('MiniMax-H3-Lite'));
});

test('抓取：实时成功写缓存，缓存未过期直接复用，实时失败退回缓存', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-minimax-specs-'));
  t.after(async () => { assert.equal(dirname(resolve(dir)), resolve(tmpdir())); await rm(dir, { recursive: true }); });
  const indexText = INDEX;
  const responses = new Map([
    ['https://platform.minimaxi.com/docs/llms.txt', indexText],
    ['https://platform.minimaxi.com/docs/api-reference/video/generation/api/v2-video-generation.json', JSON.stringify(VIDEO_SPEC)],
    ['https://platform.minimaxi.com/docs/api-reference/image/generation/api/h3-image-generations.json', JSON.stringify(VIDEO_SPEC)],
    ['https://platform.minimaxi.com/docs/faq/models.md', MODELS_PAGE],
  ]);
  let calls = 0;
  const fetchImpl = async url => {
    calls++;
    const body = responses.get(url);
    if (body === undefined) return new Response('{}', { status: 404 });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/plain' } });
  };
  const live = await loadSpecBundle({ cacheDir: dir, fetchImpl, bases: ['https://platform.minimaxi.com'] });
  assert.equal(live.source, 'live'); assert.ok(calls >= 4);
  assert.equal(catalogFromBundle(live).source, 'live');
  const cached = await loadSpecBundle({ cacheDir: dir, fetchImpl: async () => { throw new Error('offline'); }, bases: ['https://platform.minimaxi.com'] });
  assert.equal(cached.source, 'cache');
  assert.equal(catalogFromBundle(cached).models.length, catalogFromBundle(live).models.length);
  let now = Date.now() + 48 * 60 * 60 * 1000;
  const expired = await loadSpecBundle({ cacheDir: dir, fetchImpl: async () => { throw new Error('offline'); }, bases: ['https://platform.minimaxi.com'], now: () => now });
  assert.equal(expired.source, 'cache'); assert.match(expired.error, /offline/);
  const none = await loadSpecBundle({ cacheDir: '', fetchImpl: async () => { throw new Error('offline'); }, bases: ['https://platform.minimaxi.com'] });
  assert.equal(none.source, 'none');
  assert.equal(catalogFromBundle(none).source, 'builtin');
});

test('抓取：只接受官方域名与 HTTPS，文档页路径受限', async () => {
  const fetchImpl = async url => { if (url.includes('allowed')) return new Response('doc', { status: 200 }); return new Response('{}', { status: 404 }); };
  await assert.rejects(fetchDocPage({ path: 'docs/guides/image-generation.md', fetchImpl, bases: ['https://evil.example.com'] }), /允许的域名/);
  await assert.rejects(fetchDocPage({ path: 'docs/../secret.md', fetchImpl, bases: ['https://platform.minimaxi.com'] }), /docs\//);
  await assert.rejects(fetchDocPage({ path: 'https://evil.example.com/x.md', fetchImpl, bases: ['https://platform.minimaxi.com'] }), /docs\//);
  assert.ok(SPEC_HOSTS.includes('platform.minimaxi.com'));
});
