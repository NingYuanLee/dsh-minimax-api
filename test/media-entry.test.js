import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Media from '../src/media-entry.js';
import { builtinCatalog } from '../src/specs.js';

const EXPECTED_TOOLS = [
  'minimax_api_call', 'minimax_docs', 'minimax_edit_image', 'minimax_generate_image', 'minimax_generate_music',
  'minimax_generate_video', 'minimax_list_voices', 'minimax_media_list', 'minimax_media_retry_download', 'minimax_media_status',
  'minimax_speak', 'minimax_speak_long', 'minimax_transcribe',
];

function fakeContext({ visible = true } = {}) {
  const registered = new Map();
  const sections = [];
  let refreshListener = null;
  const runtime = {
    abort: new AbortController(),
    mediaCatalog: () => builtinCatalog(),
    onRefreshed: listener => { refreshListener = listener; return () => { refreshListener = null; }; },
    manager: async () => ({}),
  };
  const ctx = {
    'minimax-api': { runtime },
    tools: {
      register: definition => { registered.set(definition.name, definition); return () => registered.delete(definition.name); },
      get: name => (visible ? registered.get(name) : undefined),
    },
    systemPrompt: { section: section => { sections.push(section); return () => { sections.pop(); }; } },
    on: () => {},
    logger: { warn: () => {} },
  };
  return { ctx, registered, sections, refresh: () => refreshListener?.() };
}
// defineTool 会把参数编译成 JSON Schema：{ type, properties, required }。
const requiredOf = definition => definition.parameters?.required || [];
const propertyOf = (definition, name) => definition.parameters?.properties?.[name];

test('工具注册：媒体工具齐全，model 必填，描述带当前模型清单', async () => {
  const f = fakeContext();
  await Media.apply(f.ctx);
  assert.deepEqual([...f.registered.keys()].sort(), EXPECTED_TOOLS);
  const image = f.registered.get('minimax_generate_image');
  assert.match(image.description, /MiniMax-H3-Image/);
  assert.match(image.description, /image-01/);
  assert.ok(requiredOf(image).includes('model'));
  assert.ok(requiredOf(image).includes('prompt'));
  assert.deepEqual(propertyOf(image, 'area').enum, ['1K', '2K', '4K']);
  assert.ok(requiredOf(f.registered.get('minimax_generate_video')).includes('model'));
  // 只有一个模型的识别接口不强制 model。
  assert.ok(!requiredOf(f.registered.get('minimax_transcribe')).includes('model'));
  assert.deepEqual(propertyOf(f.registered.get('minimax_transcribe'), 'model').enum, ['asr-1.0']);
  assert.ok(requiredOf(f.registered.get('minimax_media_status')).includes('task_id'));
  // 上游要求音色：两个语音工具的 voice_id 都是必填，缺省会被上游拒绝。
  assert.ok(requiredOf(f.registered.get('minimax_speak')).includes('voice_id'));
  assert.ok(requiredOf(f.registered.get('minimax_speak_long')).includes('voice_id'));
  assert.match(propertyOf(f.registered.get('minimax_speak'), 'voice_id').description, /minimax_list_voices/);
  assert.deepEqual(requiredOf(f.registered.get('minimax_media_list')), []);
  // 通用调用只列同步 JSON 接口。
  assert.match(f.registered.get('minimax_api_call').description, /可用接口/);
  assert.doesNotMatch(f.registered.get('minimax_api_call').description, /video_generation/);
});

test('系统提示段：工具可见时输出，不可见或查询失败时不输出', async () => {
  const visible = fakeContext();
  await Media.apply(visible.ctx);
  assert.equal(visible.sections.length, 1);
  const section = visible.sections[0];
  assert.equal(section.interpolate, false);
  const text = section.text({ scope: undefined, toolSet: undefined });
  assert.match(text, /没有默认模型/);
  assert.match(text, /用户明确要求/);
  const hidden = fakeContext({ visible: false });
  await Media.apply(hidden.ctx);
  assert.equal(hidden.sections[0].text({}), '');
  const broken = fakeContext();
  broken.ctx.tools.get = () => { throw new Error('no tool set'); };
  await Media.apply(broken.ctx);
  assert.equal(broken.sections[0].text({}), '');
});

test('清单刷新后重建工具定义', async () => {
  const f = fakeContext();
  await Media.apply(f.ctx);
  const before = f.registered.get('minimax_generate_image').description;
  f.refresh();
  assert.equal(f.registered.size, EXPECTED_TOOLS.length);
  assert.equal(f.registered.get('minimax_generate_image').description, before);
});
