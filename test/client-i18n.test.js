import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// 与 client-settings.test.js 相同的加载方式：用能保存并触发重渲染的假 React 加载真实构建产物。
function loadClient() {
  const code = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  const runtime = { renders: [], render: null, hooks: [], effects: [], cursor: 0 };
  // hook 按「组件名 + 本轮第几次出现 + 槽位」记，不按整棵树的全局位置：
  // 表格行数变化时，后面的组件不会拿到别人的状态。
  let cursorValue = 0;
  let currentComponent = 'root';
  const occurrences = new Map();
  // 槽位按组件各自计数：别的组件增删 hook 不会让本组件的 state 串位。
  const slots = new Map();
  const nextSlot = () => { const slot = slots.get(currentComponent) || 0; slots.set(currentComponent, slot + 1); return slot; };
  Object.defineProperty(runtime, 'cursor', {
    get: () => cursorValue,
    set: value => { if (value === 0) { occurrences.clear(); slots.clear(); } cursorValue = value; },
  });
  const React = {
    createElement: (type, props, ...children) => {
      if (typeof type !== 'function') return { type, props: { ...(props || {}) }, children };
      const name = type.name || 'anonymous';
      const count = (occurrences.get(name) || 0) + 1;
      occurrences.set(name, count);
      const previous = currentComponent;
      currentComponent = name + '#' + count;
      try { return type({ ...(props || {}), children }); } finally { currentComponent = previous; }
    },
    useEffect: fn => { runtime.effects.push(fn); },
    useRef: initial => {
      const key = currentComponent + ':r' + nextSlot();
      runtime.refs = runtime.refs || {};
      runtime.refs[key] = runtime.refs[key] || { current: initial };
      return runtime.refs[key];
    },
    useState: initial => {
      const key = currentComponent + ':s' + nextSlot();
      if (runtime.hooks[key] === undefined) runtime.hooks[key] = { value: typeof initial === 'function' ? initial() : initial };
      const entry = runtime.hooks[key];
      const set = next => {
        entry.value = typeof next === 'function' ? next(entry.value) : next;
        runtime.cursor = 0;
        if (runtime.render) runtime.renders.push(runtime.render());
      };
      return [entry.value, set];
    },
  };
  let loaded;
  const previousWindow = globalThis.window;
  globalThis.window = { __ModuleLoader__: { load: options => { loaded = options; } } };
  const require = createRequire(import.meta.url);
  const stub = name => {
    if (name === 'react') return React;
    if (name === 'react/jsx-runtime') return { jsx: React.createElement, jsxs: React.createElement, Fragment: 'Fragment' };
    if (name === 'react-dom') return { createPortal: x => x };
    return require(name);
  };
  new Function('require', code)(stub);
  const exports = loaded.factory(stub, {});
  globalThis.window = previousWindow;
  return { exports, runtime };
}

function walk(node, found = []) {
  if (!node || typeof node !== 'object') return found;
  found.push(node);
  const children = node.children ?? node.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) walk(child, found);
  return found;
}
const textsOf = node => [].concat(node?.children ?? []).map(c => (typeof c === 'string' ? c : textsOf(c))).join('');
const byLabel = (tree, label) => walk(tree).find(n => (n.props || {})['aria-label'] === label);
const buttonByText = (tree, label) => walk(tree).find(n => n.type === 'button' && textsOf(n).includes(label));
const hasCjk = text => /[\u4e00-\u9fff]/.test(text);

// 用 en 字典生成翻译器；中文界面靠组件默认 zhT 回退。
function english(Client) {
  return Client.exports.createT(Client.exports.en);
}

function mountSettings(Client, t, state) {
  const runtime = Client.runtime;
  runtime.cursor = 0;
  runtime.hooks = [];
  runtime.effects = [];
  runtime.refs = {};
  const form = {
    state: { value: state || { connection: { baseURL: 'https://api.minimax.io/v1', timeoutMs: 60000 }, media: {}, modelOverrides: [] }, revision: 5, writable: true },
    mutate: async () => true,
  };
  const remote = { llm: { discoverModels: async () => [] }, credentials: { set: async () => ({ ok: true }) } };
  runtime.render = () => { runtime.cursor = 0; runtime.effects = []; return Client.exports.MinimaxSettings({ view: 'page', form, remote, t }); };
  runtime.renders = [runtime.render()];
  return () => runtime.renders[runtime.renders.length - 1];
}

test('en / zh 字典 key 集合完全一致，值都非空', () => {
  const Client = loadClient();
  const { en, zh } = Client.exports;
  assert.ok(en && typeof en === 'object', 'exports.en 存在');
  assert.ok(zh && typeof zh === 'object', 'exports.zh 存在');
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(), '两种语言的 key 集合必须一致');
  assert.ok(Object.keys(en).length > 80, '字典覆盖全部界面文案');
  for (const [key, value] of Object.entries(en)) {
    assert.equal(typeof value, 'string', key + ' 的英文值是字符串');
    assert.ok(value.trim().length > 0, key + ' 的英文值非空');
    assert.equal(typeof zh[key], 'string', key + ' 的中文值是字符串');
    assert.ok(zh[key].trim().length > 0, key + ' 的中文值非空');
  }
});

test('createT 支持 {param} 插值，缺 key 回显 key', () => {
  const Client = loadClient();
  assert.equal(typeof Client.exports.createT, 'function');
  const t = Client.exports.createT({ greeting: 'Hello {name}', plain: 'Plain' });
  assert.equal(t('greeting', { name: 'DSH' }), 'Hello DSH');
  assert.equal(t('plain'), 'Plain');
  assert.equal(t('missing.key'), 'missing.key');
  assert.equal(t('greeting', {}), 'Hello {name}', '缺少参数时保留占位符');
});

test('英文界面渲染关键标签（设置页）', () => {
  const Client = loadClient();
  const enT = english(Client);
  const current = mountSettings(Client, enT);
  const tree = current();
  const text = textsOf(tree);
  assert.match(text, /Connection/);
  assert.match(text, /API key/);
  assert.match(text, /Get models/);
  assert.match(text, /Save key/);
  assert.match(text, /Text models/);
  assert.doesNotMatch(text, /Image model/, '设置页不再有媒体模型选择器');
  assert.doesNotMatch(text, /Speech model/, '设置页不再有媒体模型选择器');
  assert.doesNotMatch(text, /Video model/, '设置页不再有媒体模型选择器');
  assert.doesNotMatch(text, /minimax_edit_image/);
  assert.doesNotMatch(text, /Access mode/, '接入方式不再可配置');
  assert.doesNotMatch(text, /API address/, '地址不再可配置');
  assert.doesNotMatch(text, /API protocol/, '协议不再可配置');
  assert.equal(byLabel(tree, 'API key').props.type, 'text', '未聚焦时输入框显示掩码文本');
  assert.equal(byLabel(tree, 'API key').props.placeholder, 'Enter API key', '提示写在输入框里');
  assert.equal(hasCjk(text), false, '英文界面不应残留中文：' + text);
  // 文本模型表格始终渲染：表头与操作按钮也走英文。
  const chat = textsOf(current());
  assert.match(chat, /Model ID/);
  assert.match(chat, /Display name/);
  assert.match(chat, /Reasoning effort/);
  assert.match(chat, /Save text models/);
  assert.ok(byLabel(current(), 'Delete row 1'), '删除按钮的 aria-label 也是英文');
  assert.ok(byLabel(current(), 'Context 0'));
  assert.ok(byLabel(current(), 'Max output 0'));
  assert.equal(byLabel(current(), 'Image model'), undefined);
  assert.equal(byLabel(current(), 'Video model'), undefined);
  assert.equal(byLabel(current(), 'Speech model'), undefined);
  assert.equal(byLabel(current(), 'Music generation'), undefined, '退役的音乐模型不出现在设置页');
  assert.equal(hasCjk(chat), false);
});

test('中文回退界面保持原有文案（旧宿主/不传 t）', () => {
  const Client = loadClient();
  const current = mountSettings(Client, undefined);
  const text = textsOf(current());
  assert.match(text, /连接/);
  assert.match(text, /API Key/);
  assert.match(text, /获取模型/);
  assert.match(text, /保存密钥/);
  assert.match(text, /文本模型/);
  assert.doesNotMatch(text, /图片模型/, '设置页不再有媒体模型选择器');
  assert.doesNotMatch(text, /minimax_edit_image/);
  assert.doesNotMatch(text, /接入方式/, '接入方式不再可配置');
  assert.doesNotMatch(text, /API 地址/, '地址不再可配置');
  assert.match(textsOf(current()), /保存文本模型/);
    assert.doesNotMatch(textsOf(current()), /图片模型/);
  assert.doesNotMatch(textsOf(current()), /视频模型/);
  assert.doesNotMatch(textsOf(current()), /语音模型/);
  assert.doesNotMatch(textsOf(current()), /保存媒体模型/);
  assert.doesNotMatch(textsOf(current()), /生成音乐/);
});

test('设置页不再显示说明性小字', () => {
  const Client = loadClient();
  const enT = english(Client);
  const text = textsOf(mountSettings(Client, enT)());
  assert.doesNotMatch(text, /no configuration is needed/, '连接区不再解释固定通道');
  assert.doesNotMatch(text, /appear in the picker/, '文本模型区不再说明用途');
  assert.doesNotMatch(text, /Fetch models first/, '不再单独提示先获取模型');
  assert.doesNotMatch(text, /weekly limits/, '用量区不再重复说明 M Plan');
  assert.doesNotMatch(text, /Every generation record/, '生成记录区不再放长说明');
});

test('接入地址与协议固定在插件内，设置页不再提供这些控件', () => {
  const Client = loadClient();
  const current = mountSettings(Client, undefined, { connection: {}, media: {}, modelOverrides: [] });
  assert.equal(byLabel(current(), '接入方式'), undefined, '不再有接入方式下拉');
  assert.equal(byLabel(current(), 'API 协议'), undefined, '不再有协议下拉');
  assert.equal(byLabel(current(), 'API 地址'), undefined, '不再有地址输入框');
  assert.doesNotMatch(textsOf(current()), /api\.minimaxi\.com\/v1/, '设置页不再显示固定通道说明');
});

test('只读提供商页显示插件内置的固定地址', () => {
  const Client = loadClient();
  const enT = english(Client);
  const view = Client.exports.MinimaxProviderNotice({ view: 'detail', form: { state: { value: { connection: {} } } }, t: enT });
  const text = textsOf(view);
  assert.match(text, /minimax-api/);
  assert.match(text, /api\.minimaxi\.com\/v1/, '地址来自插件内置常量，不随配置变化');
});

test('en / zh 渲染工具卡片与媒体播放器', () => {
  const Client = loadClient();
  const enT = english(Client);

  const running = Client.exports.MinimaxToolCard({ toolName: 'minimax_generate_image', phase: 'running', t: enT });
  assert.match(textsOf(running), /MiniMax · Running minimax_generate_image/);

  const task = { id: 'task-1', kind: 'image', status: 'generating', model: 'image-01', progress: 42 };
  const block = { content: [{ type: 'text', text: JSON.stringify(task) }] };
  const result = Client.exports.MinimaxToolCard({ toolName: 'minimax_generate_image', phase: 'result', block, t: enT });
  const resultText = textsOf(result);
  assert.match(resultText, /Image/);
  assert.match(resultText, /Generating/);
  assert.match(resultText, /Task: task-1/);
  assert.match(resultText, /Progress snapshot: 42%/);
  assert.match(resultText, /minimax_media_status/);
  assert.equal(hasCjk(resultText), false);

  const saved = { id: 'task-2', kind: 'speech', status: 'saved', model: 'speech-02-hd', files: [{ path: 'C:/media/result-1.mp3', mime: 'audio/mpeg', size: 10 }] };
  const savedText = textsOf(Client.exports.MinimaxToolCard({ toolName: 'minimax_speak', phase: 'result', t: enT, block: { content: [{ type: 'text', text: JSON.stringify(saved) }] } }));
  assert.match(savedText, /result-1\.mp3/);
  assert.equal(/Saved|Task:|Progress snapshot|speech-02-hd/.test(savedText), false);

  const music = { id: 'task-3', kind: 'music', status: 'generating', model: 'music-01' };
  const musicText = textsOf(Client.exports.MinimaxToolCard({ toolName: 'minimax_generate_music', phase: 'result', t: enT, block: { content: [{ type: 'text', text: JSON.stringify(music) }] } }));
  assert.match(musicText, /Music/);
  assert.match(musicText, /minimax_media_status/);

  const catalog = Client.exports.MinimaxToolCard({ toolName: 'minimax_models', phase: 'result', t: enT, block: { content: [{ type: 'text', text: JSON.stringify({ models: [{ id: 'MiniMax-M2', category: 'chat' }, { id: 'image-01', category: 'image' }, { id: 'music-01', category: 'music' }] }) }] } });
  const catalogText = textsOf(catalog);
  assert.match(catalogText, /MiniMax model catalog · 3/);
  assert.match(catalogText, /Chat:/);
  assert.match(catalogText, /Images:/);
  assert.match(catalogText, /Music:/);

  const failed = Client.exports.MinimaxToolCard({ toolName: 'minimax_speak', phase: 'result', isError: true, block: { isError: true, content: [] }, t: enT });
  assert.match(textsOf(failed), /Call failed/);

  const zhCard = Client.exports.MinimaxToolCard({ toolName: 'minimax_speak', phase: 'result', block });
  assert.match(textsOf(zhCard), /任务：task-1/);
  assert.match(textsOf(zhCard), /生成中/);

  assert.match(textsOf(Client.exports.MediaPreview({ content: undefined, t: enT })), /Loading media file/);
  assert.match(textsOf(Client.exports.MediaPreview({ content: undefined })), /正在加载媒体文件/);
});

test('只读提供商页与摘要都有英文，provider id 是 minimax-api', () => {
  const Client = loadClient();
  const enT = english(Client);
  const form = { state: { value: { connection: { baseURL: 'https://gateway.example/v1' } } } };
  const detail = textsOf(Client.exports.MinimaxProviderNotice({ view: 'detail', form, t: enT }));
  assert.match(detail, /MiniMax provider/);
  assert.match(detail, /Read-only/);
  assert.match(detail, /API address/);
  assert.match(detail, /API key/);
  assert.match(detail, /Plugins → dsh-minimax-api → MiniMax API Access/);
  assert.match(detail, /minimax-api/, 'provider id 显示 minimax-api');
  assert.match(detail, /Display name\s*MiniMax/, '显示名是 MiniMax');
  assert.doesNotMatch(detail, /xAI-CLIProxyAPI/);
  assert.equal(hasCjk(detail), false);
  assert.match(textsOf(Client.exports.MinimaxProviderNotice({ view: 'summary', t: enT })), /MiniMax provider \(read-only\)/);
  assert.match(textsOf(Client.exports.MinimaxProviderNotice({ view: 'summary' })), /MiniMax 提供商（只读）/);
  assert.match(detail, /https:\/\/api\.minimaxi\.com\/v1/, '地址来自插件内置常量，不随配置变化');
});

test('apply 注册字典并把 locale 传给每个槽位，documentPreview 标题用绑定翻译', () => {
  const Client = loadClient();
  const enT = english(Client);
  const registered = [];
  const dictionaries = [];
  const binds = [];
  let previewOptions;
  const ctx = {
    slots: { inject: (name, fn) => { fn(); return () => {}; }, register: (options, component) => { registered.push({ options, component }); return () => {}; } },
    inject: (deps, cb) => cb({ slots: ctx.slots, modelDirectories: { directoryFor: () => ({ store: { getSnapshot: () => ({ current: null }), subscribe: () => () => {} } }) } }),
    documentPreviews: { register: options => { previewOptions = options; return () => {}; } },
    remote: { marker: true },
    effect: fn => fn(),
    locale: {
      register: (ns, dicts) => { dictionaries.push({ ns, dicts }); return () => {}; },
      bind: ns => { binds.push(ns); return enT; },
    },
  };
  Client.exports.apply(ctx);

  assert.deepEqual(binds, ['minimaxApi'], 'documentPreview 标题绑定 minimaxApi 命名空间');
  assert.equal(dictionaries.length, 1, '字典只注册一次');
  assert.equal(dictionaries[0].ns, 'minimaxApi');
  assert.deepEqual(Object.keys(dictionaries[0].dicts.zh).sort(), Object.keys(Client.exports.zh).sort());
  assert.deepEqual(Object.keys(dictionaries[0].dicts.en).sort(), Object.keys(Client.exports.en).sort());
  assert.ok(Client.exports.inject.includes('locale'), 'inject 声明 locale 服务');

  assert.equal(registered.length, 19, '设置弹窗页签 + 两个组件能力页 + 十三个工具卡片 + 媒体侧栏 + 输入框用量组件 + 模型页插件标签');
  for (const { options } of registered) assert.equal(options.locale, 'minimaxApi', options.name + ' 声明 locale');
  assert.equal(registered.some(entry => entry.options.name === 'plugins.bundle.config'), false, '插件详情页不放设置表单');
  assert.equal(registered.some(entry => entry.options.name === 'sidebar.footer.action'), false, '左侧边栏不再挂用量组件');
  // 输入框工具行是 list 槽位：契约要求 id，用 key 会注册失败并让整个客户端条目卡在 loading。
  const chip = registered.find(entry => entry.options.name === 'conversation.input.right');
  assert.ok(chip, '注册了输入框里的用量组件');
  assert.equal(chip.options.id, 'dsh-minimax-api/quota', 'list 槽位按契约用 id 注册');
  assert.equal('key' in chip.options, false, 'list 槽位不接受 key');
  // 设置弹窗页签同样是 list 槽位：id、order 与可本地化的 label 都是契约要求。
  const section = registered.find(entry => entry.options.name === 'settings.section');
  assert.ok(section, '注册了设置弹窗的 MiniMax 页签');
  assert.equal(section.options.id, 'dsh-minimax-api', '设置页签用 id 标识');
  assert.equal(section.options.order, 27);
  assert.equal(section.options.label(), 'MiniMax API', '页签文案跟随 locale');
  const providerCard = registered.find(entry => entry.options.name === 'settings.models.provider-card');
  assert.ok(providerCard, '注册了模型页 provider-card 槽位');
  assert.equal(providerCard.options.key, 'minimax-api', '按 settingsNs 分发 MiniMax 行');
  // 其余槽位是 keyed 槽位，仍用 key。
  for (const entry of registered) {
    if (entry.options.name === 'conversation.input.right' || entry.options.name === 'settings.section') continue;
    assert.equal('id' in entry.options, false, entry.options.name + ' 是 keyed 槽位');
  }
  assert.equal(previewOptions.title(), 'MiniMax media player');
});

test('旧宿主没有 ctx.locale 时 apply 不崩，槽位不带 locale 且标题回退中文', () => {
  const Client = loadClient();
  const registered = [];
  let previewOptions;
  const ctx = {
    slots: { inject: (name, fn) => { fn(); return () => {}; }, register: (options, component) => { registered.push(options); return () => {}; } },
    inject: (deps, cb) => cb({ slots: ctx.slots, modelDirectories: { directoryFor: () => ({ store: { getSnapshot: () => ({ current: null }), subscribe: () => () => {} } }) } }),
    documentPreviews: { register: options => { previewOptions = options; return () => {}; } },
    remote: {},
    effect: fn => fn(),
  };
  assert.doesNotThrow(() => Client.exports.apply(ctx));
  assert.equal(registered.length, 19);
  for (const options of registered) assert.equal('locale' in options, false, '旧宿主不传 locale');
  assert.equal(previewOptions.title(), 'MiniMax 媒体播放');
});
