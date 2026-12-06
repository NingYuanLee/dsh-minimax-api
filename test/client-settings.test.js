import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// 用能保存并触发重渲染的假 React 加载真实构建产物，验证「获取模型 → 添加行 → 保存」、只读页与槽位注册。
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
const statusText = tree => walk(tree).filter(n => n.props?.role === 'status').map(textsOf).join(' ');
const TOOL_KEYS = ['minimax_models', 'minimax_quota', 'minimax_generate_image', 'minimax_edit_image', 'minimax_generate_video', 'minimax_list_voices', 'minimax_speak', 'minimax_speak_long', 'minimax_generate_music', 'minimax_transcribe', 'minimax_media_status', 'minimax_media_retry_download', 'minimax_media_list'];
const BASE_URL = 'https://api.minimax.io/v1';

const DISCOVERED = [
  { id: 'MiniMax-M2', name: 'MiniMax-M2', contextWindow: 204800, maxTokens: 32768, inputModalities: ['text'] },
  { id: 'MiniMax-M1', name: 'MiniMax-M1', contextWindow: 1000000, maxTokens: 32768, inputModalities: ['text'] },
  { id: 'image-01', name: 'image-01', contextWindow: 131072, maxTokens: 8192, inputModalities: ['text'] },
  { id: 'video-01', name: 'video-01', contextWindow: 131072, maxTokens: 8192, inputModalities: ['text'] },
  { id: 'speech-02-hd', name: 'speech-02-hd', contextWindow: 131072, maxTokens: 8192, inputModalities: ['text'] },
  { id: 'music-01', name: 'music-01', contextWindow: 131072, maxTokens: 8192, inputModalities: ['text'] },
];

function mount(Client, options = {}) {
  const runtime = Client.runtime;
  runtime.cursor = 0;
  runtime.hooks = [];
  runtime.effects = [];
  runtime.refs = {};
  const seen = [];
  const form = {
    state: { value: options.state || { connection: { baseURL: BASE_URL, timeoutMs: 60000 }, media: {}, modelOverrides: [] }, revision: 5, writable: true },
    mutate: options.mutate || (async () => true),
  };
  const remote = { llm: { discoverModels: options.discover || (async (_ns, request) => { seen.push(request); return DISCOVERED; }) }, credentials: { set: options.setCredential || (async () => ({ ok: true })), describe: options.describeCredential } };
  runtime.render = () => { runtime.cursor = 0; runtime.effects = []; return Client.exports.MinimaxSettings({ view: 'page', form, remote }); };
  runtime.renders = [runtime.render()];
  const current = () => runtime.renders[runtime.renders.length - 1];
  current.seen = seen;
  return current;
}

function openChat() {
  // 文本模型区不再折叠，表格始终渲染。
}
async function discoveredTree(Client, mutate) {
  const current = mount(Client, { mutate });
  openChat(current);
  await buttonByText(current(), '获取模型').props.onClick();
  return current;
}

const chatSelects = tree => walk(tree).filter(n => n.type === 'select' && String(n.props?.['aria-label'] || '').startsWith('模型 ID'));
const chatSelect = tree => chatSelects(tree).at(-1);

test('远程发现结果包在 ok/value 里时仍能列出模型', async () => {
  const Client = loadClient();
  const current = mount(Client, { discover: async () => ({ ok: true, value: DISCOVERED }) });
  await buttonByText(current(), '获取模型').props.onClick();
  assert.match(statusText(current()), /发现 6 个模型/);
});

test('点获取模型后提示数量，设置页不再有媒体模型选择器', async () => {
  const Client = loadClient();
  const current = await discoveredTree(Client);
    const tree = current();
  assert.match(statusText(tree), /发现 6 个模型/);
  assert.equal(current.seen[0].provider, 'minimax-api');
  assert.equal(current.seen[0].baseURL, undefined);
  assert.equal(current.seen[0].apiKey, undefined);
  for (const label of ['图片模型', '视频模型', '语音模型']) assert.equal(byLabel(tree, label), undefined);
  assert.equal(walk(tree).some(n => n.props?.['data-picker'] !== undefined), false, '不再有媒体模型下拉');
  assert.equal(buttonByText(tree, '保存媒体模型'), undefined, '不再有保存媒体模型的按钮');
  assert.equal(byLabel(tree, '启用生成图片'), undefined);
});

test('获取模型把草稿密钥发给发现接口，不写进配置', async () => {
  const Client = loadClient();
  const current = mount(Client);
  byLabel(current(), 'API Key').props.onChange({ target: { value: 'draft-key' } });
  await buttonByText(current(), '获取模型').props.onClick();
  assert.equal(current.seen.at(-1).apiKey, 'draft-key');
});

test('已保存的模型在未获取清单时也能回显，获取后去重', async () => {
  const Client = loadClient();
  const current = mount(Client, { state: {
    connection: { baseURL: BASE_URL, timeoutMs: 60000 },
    modelOverrides: [{ id: 'MiniMax-M2', displayName: 'MiniMax M2', imageSupported: false, contextWindow: 204800, maxTokens: 32768, reasoningEfforts: [] }],
  } });
  openChat(current);
    const before = walk(chatSelect(current())).filter(n => n.type === 'option').map(n => n.props.value);
  assert.deepEqual(before, ['', 'MiniMax-M2']);
  await buttonByText(current(), '获取模型').props.onClick();
  const after = walk(chatSelect(current())).filter(n => n.type === 'option').map(n => n.props.value);
  assert.equal(after.filter(id => id === 'MiniMax-M2').length, 1);
  assert.ok(after.includes('MiniMax-M1'));
});

test('设置页里有 MiniMax 用量卡片，两个限额都列出来', async () => {
  const Client = loadClient();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    json: async () => ({
      type: 'server-response', rpcId: 'x',
      result: { ok: true, value: { ok: true, interval5h: { percentRemaining: 25 }, weekly: { percentRemaining: 75 } } },
    }),
  });
  try {
    const current = mount(Client);
    const cleanups = [];
    for (const effect of Client.runtime.effects.slice()) {
      const dispose = effect();
      if (typeof dispose === 'function') cleanups.push(dispose);
    }
    await new Promise(resolve => setTimeout(resolve, 0));
    const section = walk(current()).find(n => n.type === 'section' && textsOf(n).includes('MiniMax 用量'));
    assert.ok(section, '设置页顶部有用量卡片');
    assert.match(textsOf(section), /5 小时限额/);
    assert.match(textsOf(section), /周限额/);
    assert.match(textsOf(section), /已用 75%/);
    for (const dispose of cleanups) dispose();
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('客户端声明凭据命名空间，否则设置页一读密钥就整页崩溃', () => {
  const Client = loadClient();
  assert.ok(Client.exports.inject.includes('remote.credentials'));
});

test('已配置密钥时按引用名数组查询并自动展开模型', async () => {
  const Client = loadClient();
  const described = [];
  const current = mount(Client, {
    describeCredential: async refs => {
      described.push(refs);
      return { ok: true, value: { MINIMAX_API_KEY: { configured: true, writable: true } } };
    },
  });
  for (const effect of Client.runtime.effects) effect();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(described, [['MINIMAX_API_KEY']]);
  assert.match(statusText(current()), /发现 6 个模型/);
  assert.ok(byLabel(current(), '模型 ID 0'), '文本模型表始终渲染');
  assert.ok(walk(chatSelect(current())).some(n => n.props?.value === 'MiniMax-M2'));
});

test('获取模型按路由名发现，不带地址与协议', async () => {
  const Client = loadClient();
  const current = mount(Client, { state: { connection: { baseURL: '' }, media: {}, modelOverrides: [] } });
  await buttonByText(current(), '获取模型').props.onClick();
  assert.equal(current.seen[0].provider, 'minimax-api', '宿主要求 provider 路由名或 baseURL 之一，这里传路由名');
  assert.equal(current.seen[0].baseURL, undefined, '地址由插件后端固定，不再随请求传递');
  assert.equal(current.seen[0].api, undefined, '协议由插件后端固定，不再随请求传递');
});

test('插件详情页等配置读完再自动获取，不用空地址', async () => {
  const Client = loadClient();
  const runtime = Client.runtime;
  runtime.cursor = 0;
  runtime.hooks = [];
  runtime.refs = {};
  runtime.effects = [];
  const seen = [];
  let release;
  const described = new Promise(resolve => { release = resolve; });
  const value = { connection: { baseURL: 'https://gateway.example/v1', api: 'anthropic-messages' }, media: {}, modelOverrides: [] };
  const remote = {
    settings: { describe: () => described.then(() => ({ ok: true, value: { namespaces: [{ ns: 'minimax-api', value, revision: 3 }] } })) },
    credentials: { describe: async () => ({ ok: true, value: { MINIMAX_API_KEY: { configured: true } } }) },
    llm: { discoverModels: async (_ns, request) => { seen.push(request); return { ok: true, value: DISCOVERED }; } },
  };
  runtime.render = () => { runtime.cursor = 0; runtime.effects = []; return Client.exports.MinimaxSettings({ view: 'page', remote }); };
  runtime.renders = [runtime.render()];
  for (const effect of runtime.effects.slice()) effect();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(seen.length, 0, '配置没回来之前不能拿空地址去发现');
  assert.doesNotMatch(statusText(runtime.renders.at(-1)), /provider route|baseURL/);
  release();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].provider, 'minimax-api', '发现请求按路由名发出，地址由插件后端固定');
  assert.equal(seen[0].baseURL, undefined);
  assert.match(statusText(runtime.renders.at(-1)), /发现 6 个模型/);
  assert.doesNotMatch(statusText(runtime.renders.at(-1)), /provider route/);
});

test('详情页保存解包 namespace view，下一次保存用新 revision', async () => {
  const Client = loadClient();
  const runtime = Client.runtime;
  runtime.cursor = 0; runtime.hooks = []; runtime.effects = []; runtime.refs = {};
  const calls = [];
  const baseValue = {
    connection: { baseURL: BASE_URL, api: 'openai-completions', timeoutMs: 60000 },
    modelOverrides: [
      { id: 'MiniMax-M2', displayName: 'MiniMax-M2', imageSupported: false, contextWindow: 204800, maxTokens: 32768, reasoningEfforts: [] },
    ],
  };
  const remote = {
    settings: {
      describe: async () => ({ ok: true, value: { namespaces: [{ ns: 'minimax-api', value: baseValue, revision: 3 }] } }),
      mutate: async (ns, ops, revision) => {
        calls.push({ ns, ops, revision });
        const overrides = ops.find(op => op.path[0] === 'modelOverrides');
        const nextValue = { ...baseValue, modelOverrides: overrides ? overrides.value : baseValue.modelOverrides };
        return { ok: true, value: { ns, value: nextValue, revision: revision + 1 } };
      },
    },
    credentials: { describe: async () => ({ ok: true, value: { MINIMAX_API_KEY: { configured: true } } }), set: async () => ({ ok: true }) },
    llm: { discoverModels: async () => ({ ok: true, value: DISCOVERED }) },
  };
  runtime.render = () => { runtime.cursor = 0; runtime.effects = []; return Client.exports.MinimaxSettings({ view: 'page', remote }); };
  runtime.renders = [runtime.render()];
  for (const effect of runtime.effects.slice()) effect();
  await new Promise(resolve => setTimeout(resolve, 20));
  const current = () => runtime.renders.at(-1);
  openChat(current);
  byLabel(current(), '删除第 1 行').props.onClick();
  await buttonByText(current(), '保存文本模型').props.onClick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].revision, 3);
  assert.deepEqual(calls[0].ops.find(op => op.path[0] === 'modelOverrides').value, []);
  assert.match(statusText(current()), /已保存 0 条文本模型/);
  await buttonByText(current(), '保存文本模型').props.onClick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].revision, 4, '第二次保存必须用保存后返回的 revision');
});

test('宿主拒绝空地址时不把英文原文露出来', async () => {
  const Client = loadClient();
  const current = mount(Client, { discover: async () => ({ ok: false, error: { message: 'model discovery needs a provider route or a baseURL' } }) });
  await buttonByText(current(), '获取模型').props.onClick();
  assert.match(statusText(current()), /没有可用的 API 地址/);
  assert.doesNotMatch(statusText(current()), /provider route/);
});

test('打开页面就有一行空的聊天模型', () => {
  const Client = loadClient();
  const current = mount(Client);
  openChat(current);
    const tree = current();
  const model = chatSelect(tree);
  assert.equal(model.props.value, '');
  assert.deepEqual(walk(model).filter(n => n.type === 'option').map(n => n.props.value), ['']);
  assert.equal(byLabel(tree, '生成音乐'), undefined, '退役的生成音乐不再出现在设置页');
  assert.equal(byLabel(tree, '启用生成图片'), undefined);
  assert.equal(walk(tree).some(n => n.props?.type === 'radio'), false);
});

test('聊天模型下拉不含图片/视频/语音/音乐模型', async () => {
  const Client = loadClient();
  const current = await discoveredTree(Client);
  await buttonByText(current(), '添加').props.onClick();
  const options = walk(chatSelect(current())).filter(n => n.type === 'option').map(n => n.props.value);
  assert.ok(options.includes('MiniMax-M2'));
  assert.ok(!options.includes('video-01'));
  assert.ok(!options.includes('speech-02-hd'));
  assert.ok(!options.includes('music-01'));
});

test('保存对话模型只提交覆盖，并清掉已无用的默认模型', async () => {
  const Client = loadClient();
  const calls = [];
  const current = await discoveredTree(Client, async (ops, revision) => { calls.push({ ops, revision }); return true; });
  await buttonByText(current(), '添加').props.onClick();
  chatSelect(current()).props.onChange({ target: { value: 'MiniMax-M2' } });
  await buttonByText(current(), '保存文本模型').props.onClick();
  assert.equal(calls.length, 1);
  const ops = calls[0].ops;
  const overrides = ops.find(o => o.path[0] === 'modelOverrides').value;
  assert.equal(overrides.length, 1);
  assert.equal(overrides[0].id, 'MiniMax-M2');
  assert.equal(overrides[0].contextWindow, 204800);
  assert.equal(ops.some(o => o.op === 'set' && o.path[0] === 'media' && o.path[1] === 'defaultModel'), false);
  assert.deepEqual(ops.find(o => o.op === 'unset' && o.path[1] === 'defaultModel'), { op: 'unset', path: ['media', 'defaultModel'] });
});

test('删掉的对话模型不会在保存时被加回', async () => {
  const Client = loadClient();
  const calls = [];
  const withTwo = {
    connection: { baseURL: BASE_URL, timeoutMs: 60000 },
    media: { defaultModel: 'MiniMax-M2' },
    modelOverrides: [
      { id: 'MiniMax-M2', displayName: 'MiniMax M2', imageSupported: false, contextWindow: 204800, maxTokens: 32768, reasoningEfforts: [] },
      { id: 'MiniMax-M1', displayName: 'MiniMax M1', imageSupported: false, contextWindow: 1000000, maxTokens: 32768, reasoningEfforts: [] },
    ],
  };
  const current = mount(Client, { state: withTwo, mutate: async (ops) => { calls.push(ops); return true; } });
  openChat(current);
  await buttonByText(current(), '获取模型').props.onClick();
  byLabel(current(), '删除第 1 行').props.onClick();
  await buttonByText(current(), '保存文本模型').props.onClick();
  const overrides = calls[0].find(o => o.path[0] === 'modelOverrides').value;
  assert.deepEqual(overrides.map(row => row.id), ['MiniMax-M1']);
});

test('删除按钮在每行最前，尺寸与添加一致，红字红边', () => {
  const Client = loadClient();
  const current = mount(Client, { state: {
    connection: { baseURL: BASE_URL },
    media: {},
    modelOverrides: [
      { id: 'MiniMax-M2', displayName: 'MiniMax M2', imageSupported: false, contextWindow: 204800, maxTokens: 32768, reasoningEfforts: [] },
      { id: 'MiniMax-M1', displayName: 'MiniMax M1', imageSupported: false, contextWindow: 1000000, maxTokens: 32768, reasoningEfforts: [] },
    ],
  } });
  openChat(current);
  const tree = current();
  const row = walk(tree).find(n => n.type === 'tr' && walk(n).some(c => c.props?.['aria-label'] === '删除第 1 行'));
  const cells = [].concat(row.children).filter(n => n?.type === 'td');
  assert.equal(cells[0].children[0].props['aria-label'], '删除第 1 行');
  assert.equal(cells[1].children[0].props['aria-label'], '模型 ID 0');
  const del = cells[0].children[0];
  assert.ok(walk(del).some(n => n.type === 'svg'), '删除按钮用图标代替文字');
  assert.equal(textsOf(del).trim(), '', '删除按钮不显示文字');
  assert.equal(del.props.style.width, 28);
  assert.equal(del.props.style.height, 28);
  assert.equal(del.props.style.padding, 0);
  assert.match(String(del.props.style.color), /error-primary/);
  assert.match(String(del.props.style.border), /error-primary/);
  assert.equal(walk(tree).some(n => n.props?.type === 'radio'), false);
  assert.equal(byLabel(tree, '删除第 1 行').props.disabled, false);
  assert.equal(byLabel(tree, '删除第 2 行').props.disabled, false);
  assert.equal(byLabel(tree, '上下文 0').props.style.width, 64);
  assert.equal(byLabel(tree, '最大输出 0').props.style.width, 64);
  byLabel(tree, '删除第 2 行').props.onClick();
  assert.equal(byLabel(current(), '删除第 2 行'), undefined);
  assert.equal(byLabel(current(), '模型 ID 0').props.value, 'MiniMax-M2');
});

test('上下文/最大输出接受 M 与 K 后缀', async () => {
  const Client = loadClient();
  const calls = [];
  const current = await discoveredTree(Client, async ops => { calls.push(ops); return true; });
  await buttonByText(current(), '添加').props.onClick();
  chatSelect(current()).props.onChange({ target: { value: 'MiniMax-M2' } });
  byLabel(current(), '上下文 1').props.onChange({ target: { value: '1M' } });
  byLabel(current(), '最大输出 1').props.onChange({ target: { value: '64K' } });
  await buttonByText(current(), '保存文本模型').props.onClick();
  const overrides = calls[0].find(o => o.path[0] === 'modelOverrides').value;
  assert.equal(overrides.at(-1).contextWindow, 1000000);
  assert.equal(overrides.at(-1).maxTokens, 64000); // K = 1000，与界面提示一致
});

test('非法大小被拦下且不提交', async () => {
  const Client = loadClient();
  const calls = [];
  const current = await discoveredTree(Client, async ops => { calls.push(ops); return true; });
  await buttonByText(current(), '添加').props.onClick();
  chatSelect(current()).props.onChange({ target: { value: 'MiniMax-M2' } });
  byLabel(current(), '最大输出 1').props.onChange({ target: { value: 'abc' } });
  await buttonByText(current(), '保存文本模型').props.onClick();
  assert.equal(calls.length, 0);
  assert.match(statusText(current()), /最大输出/);
});

test('思考强度是多选选项', async () => {
  const Client = loadClient();
  const current = await discoveredTree(Client);
  await buttonByText(current(), '添加').props.onClick();
  chatSelect(current()).props.onChange({ target: { value: 'MiniMax-M2' } });
  const effort = byLabel(current(), '思考强度 1');
  assert.equal(effort.props.style.whiteSpace, 'nowrap');
  assert.equal(effort.props.style.fontSize, 11);
  assert.equal(textsOf(effort), '未设置', 'MiniMax 没有公开的思考强度分档，默认不勾选');
  effort.props.onClick();
  const menu = walk(current()).find(n => n.props?.role === 'group' && String(n.props['aria-label'] || '').startsWith('思考强度选项'));
  assert.ok(menu, '打开思考强度菜单');
  assert.equal(menu.props.style.position, 'fixed', '菜单用视口浮层，避免被表格裁掉');
  const efforts = walk(current()).filter(n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('思考强度 '));
  assert.deepEqual(efforts.map(n => n.props['aria-label']), ['思考强度 none 1', '思考强度 low 1', '思考强度 medium 1', '思考强度 high 1', '思考强度 xhigh 1', '思考强度 max 1']);
  efforts.find(n => n.props['aria-label'] === '思考强度 low 1').props.onChange({ target: { checked: true } });
  assert.equal(textsOf(byLabel(current(), '思考强度 1')), 'low', '勾选后摘要显示已选档位');
});

test('API Key 输入框默认留空，提示写在框里，框下没有小字', async () => {
  const Client = loadClient();
  const current = await discoveredTree(Client);
  const key = byLabel(current(), 'API Key');
  assert.equal(key.props.value, '');
  assert.equal(key.props.placeholder, '输入 API Key', '没有已存密钥时提示直接显示在输入框里');
  assert.doesNotMatch(textsOf(current()), /凭据库/, '输入框下方不再有小字说明');
});

test('提供商信息是只读的，并指向真正的配置位置', () => {
  const Client = loadClient();
  const tree = Client.exports.MinimaxProviderNotice({ view: 'detail', form: { state: { value: { connection: { baseURL: BASE_URL } } } } });
  assert.equal(walk(tree).some(n => n.type === 'input'), false, '只读页不应有任何输入控件');
  const text = textsOf(tree);
  assert.match(text, /minimax-api/);
  assert.match(text, /插件 → dsh-minimax-api → MiniMax API接入/);
  assert.match(text, /只读/);
});

test('MiniMax 官方媒体模型名不会出现在文本模型下拉里', async () => {
  const Client = loadClient();
  const real = [
    { id: 'MiniMax-M3.1-Flash', name: 'MiniMax M3.1 Flash', contextWindow: 1000000, maxTokens: 131072, inputModalities: ['text', 'image'] },
    { id: 'image-01', name: 'image-01', contextWindow: 131072, maxTokens: 8192, inputModalities: ['text'] },
    { id: 'MiniMax-H3', name: 'MiniMax H3', contextWindow: 131072, maxTokens: 8192, inputModalities: ['text'] },
    { id: 'speech-2.8-hd', name: 'speech-2.8-hd', contextWindow: 131072, maxTokens: 8192, inputModalities: ['text'] },
    { id: 'music-3.0', name: 'music-3.0', contextWindow: 131072, maxTokens: 8192, inputModalities: ['text'] },
  ];
  const current = mount(Client, { discover: async () => real });
  await buttonByText(current(), '获取模型').props.onClick();
  await buttonByText(current(), '添加').props.onClick();
  const options = walk(chatSelect(current())).filter(n => n.type === 'option').map(n => n.props.value);
  assert.ok(options.includes('MiniMax-M3.1-Flash'));
  for (const id of ['image-01', 'MiniMax-H3', 'speech-2.8-hd', 'music-3.0']) {
    assert.ok(!options.includes(id), id + ' 不应出现在文本模型下拉');
  }
});

test('设置只在设置弹窗里，每个媒体工具都有结果卡片', () => {
  const Client = loadClient();
  const registered = [];
  const ctx = {
    slots: { inject: (name, fn) => { fn(); }, register: (options, component) => { registered.push({ name: options.name, key: options.key, component }); return () => {}; } },
    inject: (deps, cb) => cb({ slots: ctx.slots, modelDirectories: { directoryFor: () => ({ store: { getSnapshot: () => ({ current: null }), subscribe: () => () => {} } }) } }),
    documentPreviews: { register: () => () => {} },
    remote: { marker: true },
    effect: fn => fn(),
  };
  Client.exports.apply(ctx);
  assert.equal(registered.filter(r => r.name === 'plugins.bundle.config').length, 0, '插件详情页不放设置表单');
  assert.equal(registered.filter(r => r.name === 'settings.section').length, 1, '设置弹窗里有 MiniMax 页签');
  const rows = registered.filter(r => r.name === 'plugins.row.config');
  assert.deepEqual(rows.map(r => r.key).sort(), ['dsh-minimax-api#dsh-minimax-media', 'dsh-minimax-api#minimax-api']);
  const chat = rows.find(row => row.key.endsWith('#minimax-api'));
  const media = rows.find(row => row.key.endsWith('#dsh-minimax-media'));
  const chatText = textsOf(chat.component({ view: 'page' }));
  const mediaText = textsOf(media.component({ view: 'page' }));
  assert.match(chatText, /minimax_models/);
  assert.match(chatText, /刷新模型清单/);
  assert.match(chatText, /M Plan 的 5 小时与周限额/);
  assert.match(chatText, /dsh-minimax-media/);
  assert.doesNotMatch(chatText, /minimax_edit_image/);
  assert.match(mediaText, /按参考图编辑/);
  assert.match(mediaText, /提交视频任务/);
  assert.match(mediaText, /minimax_generate_music/);
  assert.match(mediaText, /minimax_transcribe/);
  assert.match(mediaText, /已退役，仅存量付费账号/);
  assert.match(mediaText, /不提供实时语音/);
  assert.doesNotMatch(mediaText, /不提供：语音识别/);
  assert.match(mediaText, /minimax-api/);
  assert.doesNotMatch(mediaText, /刷新模型目录/);
  assert.equal(walk(chat.component({ view: 'page' })).some(n => n.type === 'input'), false);
  assert.equal(walk(media.component({ view: 'page' })).some(n => n.type === 'input'), false);
  const toolviews = registered.filter(r => r.name === 'tool.call.toolview').map(r => r.key);
  assert.deepEqual(toolviews.sort(), [...TOOL_KEYS].sort(), '每个已注册工具都要有结果卡片');
});

test('插件详情页自己读取设置，不依赖页面传入的表单', async () => {
  const Client = loadClient();
  const runtime = Client.runtime;
  runtime.cursor = 0;
  runtime.hooks = [];
  const value = { connection: { baseURL: BASE_URL }, media: {}, modelOverrides: [] };
  const seen = [];
  runtime.render = () => { runtime.cursor = 0; runtime.effects = []; return Client.exports.MinimaxSettings({ view: 'page', remote: { settings: { describe: async () => { seen.push('describe'); return { ok: true, value: { namespaces: [{ ns: 'minimax-api', value, revision: 3 }] } }; } } } }); };
  runtime.renders = [runtime.render()];
  const before = runtime.renders.length;
  for (const effect of runtime.effects.slice()) effect();
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(seen, ['describe']);
});

test('首次挂载（还没获取模型）不抛错：effect 不能解引用 null', async () => {
  const Client = loadClient();
  const runtime = Client.runtime;
  runtime.cursor = 0;
  runtime.hooks = [];
  runtime.effects = [];
  const form = { state: { value: { connection: { baseURL: BASE_URL }, media: {}, modelOverrides: [] }, revision: 1, writable: true }, mutate: async () => true };
  runtime.render = () => { runtime.cursor = 0; runtime.effects = []; return Client.exports.MinimaxSettings({ view: 'page', form, remote: { llm: { discoverModels: async () => DISCOVERED } } }); };
  runtime.renders = [runtime.render()];
  // 只跑挂载时注册的那批 effect：runtime.hooks 会随渲染增长，用 for...of 会无限循环。
  for (const effect of runtime.effects.slice()) await effect();
  await new Promise(r => setTimeout(r, 0));
  const text = textsOf(runtime.renders[runtime.renders.length - 1]) || '';
  assert.match(text, /文本模型/, '面板应完整渲染');
  assert.match(text, /获取模型/);
});

test('摘要视图返回一句话', () => {
  const Client = loadClient();
  assert.match(textsOf(Client.exports.MinimaxSettings({ view: 'summary' })), /MiniMax 连接与模型参数/);
});

test('保存时把密钥写入凭据库，配置里不留明文', async () => {
  const Client = loadClient();
  const stored = [];
  const current = mount(Client, { setCredential: async (ref, value) => { stored.push({ ref, value }); return { ok: true }; } });
  byLabel(current(), 'API Key').props.onChange({ target: { value: 'saved-key' } });
  await buttonByText(current(), '保存密钥').props.onClick();
  assert.deepEqual(stored, [{ ref: 'MINIMAX_API_KEY', value: 'saved-key' }]);
  assert.equal(byLabel(current(), 'API Key').props.value, '');
});

test('保存连接只写密钥引用，不写地址与协议', async () => {
  const Client = loadClient();
  const calls = [];
  const current = mount(Client, {
    state: { connection: { baseURL: '' }, media: {}, modelOverrides: [] },
    mutate: async ops => { calls.push(ops); return true; },
  });
  await buttonByText(current(), '保存密钥').props.onClick();
  const connection = calls[0].find(op => op.path[0] === 'connection').value;
  assert.equal(connection.apiKey, '');
  assert.equal(connection.apiKeyEnv, 'MINIMAX_API_KEY');
  assert.equal(connection.baseURL, undefined, '地址不再写入配置');
  assert.equal(connection.plan, undefined, '接入方式不再写入配置');
  assert.equal(connection.api, undefined, '协议不再写入配置');
});

test('保存时清掉旧配置里残留的地址与协议字段', async () => {
  const Client = loadClient();
  const calls = [];
  const current = mount(Client, {
    state: { connection: { baseURL: 'https://gateway.example/v1', plan: 'custom', api: 'anthropic-messages' }, media: {}, modelOverrides: [] },
    mutate: async ops => { calls.push(ops); return true; },
  });
  await buttonByText(current(), '保存密钥').props.onClick();
  const connection = calls[0].find(op => op.path[0] === 'connection').value;
  assert.equal('baseURL' in connection, false, '旧的地址字段被删除');
  assert.equal('plan' in connection, false, '旧的接入方式字段被删除');
  assert.equal('api' in connection, false, '旧的协议字段被删除');
});

test('设置页不再提供地址与协议控件', () => {
  const Client = loadClient();
  const current = mount(Client, { state: { connection: {}, media: {}, modelOverrides: [] } });
  assert.equal(byLabel(current(), 'API 地址'), undefined);
  assert.equal(byLabel(current(), 'API 协议'), undefined);
  assert.equal(byLabel(current(), '接入方式'), undefined);
});

test('文本模型区常展开，标题带图标', () => {
  const Client = loadClient();
  const tree = mount(Client)();
  const headings = walk(tree).filter(n => n.type === 'h3');
  const languageHeading = headings.find(n => /文本模型/.test(textsOf(n)));
  assert.ok(languageHeading && walk(languageHeading).some(n => n.type === 'svg'), '文本模型标题带图标');
  assert.equal(headings.filter(n => /(图片模型|视频模型|语音模型)/.test(textsOf(n))).length, 0, '不再有媒体模型卡片');
});

test('已保存配置里的旧地址字段不再回显', () => {
  const Client = loadClient();
  const current = mount(Client, { state: {
    connection: { baseURL: 'https://gateway.example/v1' }, media: {}, modelOverrides: [],
  } });
  assert.equal(byLabel(current(), 'API 地址'), undefined, '地址不再回显，因为它已不可配置');
  assert.doesNotMatch(textsOf(current()), /api\.minimaxi\.com\/v1/, '设置页不再显示固定通道说明');
});

test('设置页不再显示说明性小字', () => {
  const Client = loadClient();
  const current = mount(Client);
  const text = textsOf(current());
  assert.doesNotMatch(text, /接入地址与协议已固定/, '连接区不再解释固定通道');
  assert.doesNotMatch(text, /这些模型会出现在模型选择器/, '文本模型区不再说明用途');
  assert.doesNotMatch(text, /先获取模型。/, '不再单独提示先获取模型');
  assert.doesNotMatch(text, /M Plan 的 5 小时与周限额；只支持订阅 Key/, '用量区不再重复说明 M Plan');
  assert.doesNotMatch(text, /全部生成记录与状态/, '生成记录区不再放长说明');
  assert.doesNotMatch(text, /失效记录指生成失败/, '清理区不再放长说明');
  assert.doesNotMatch(text, /密钥存在 dsh 凭据库/, '密钥信息不再单独占一行');
});

const TASKS = [
  { id: 't1', kind: 'video', model: 'MiniMax-H3', status: 'generating', workspace: 'D:\\work\\beta', createdAt: '2026-12-05T00:00:00.000Z', expiresAt: new Date(Date.now() + (2 * 60 + 30) * 60 * 1000).toISOString(), canDownload: true, canDelete: false, files: [], downloadUrls: ['https://cdn.example/video.mp4?sig=1'], upstreamStatus: 'running' },
  { id: 't2', kind: 'image', model: 'image-01', status: 'saved', workspace: 'D:\\work\\alpha', createdAt: '2026-12-04T00:00:00.000Z', canDownload: true, canDelete: false, files: [{ path: 'C:\\data\\tasks\\t2\\result-1.png', mime: 'image/png', size: 10 }] },
  { id: 't3', kind: 'speech', model: 'speech-2.8-hd', status: 'expired', rawStatus: 'download-failed', workspace: 'D:\\work\\alpha', createdAt: '2026-12-03T00:00:00.000Z', expiresAt: new Date(Date.now() - 1000).toISOString(), canDownload: false, canDelete: true, files: [], error: '结果保存失败' },
];

async function withTasks(Client, rows, run) {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    // 宿主 open-in-app：先取可用应用，再用文件管理器打开目录。
    if (target.endsWith('/open-in-app/apps')) return { ok: true, status: 200, json: async () => ({ apps: ['vscode', 'explorer'] }) };
    if (target.endsWith('/open-in-app/open')) { calls.push({ url: target, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ ok: true }) }; }
    calls.push({ url: target, body: JSON.parse(init.body) });
    const method = target.split('/').pop();
    const value = method === 'list' ? { ok: true, tasks: rows }
      : method === 'download' ? { ok: true, task: { ...rows[0], status: 'saved' } }
        : method === 'remove' ? { ok: true }
          : method === 'removeSavedBefore' ? { ok: true, removed: 1, bytes: 2 * 1024 * 1024 }
            : method === 'retryFailedDownloads' ? { ok: true, retried: 2, saved: 1, failed: 1 }
              : { ok: true, removed: 2 };
    return { ok: true, status: 200, json: async () => ({ type: 'server-response', rpcId: 'x', result: { ok: true, value } }) };
  };
  try {
    const current = mount(Client);
    const cleanups = [];
    for (const effect of Client.runtime.effects.slice()) {
      const dispose = effect();
      if (typeof dispose === 'function') cleanups.push(dispose);
    }
    const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
    await settle();
    await run(current, calls, settle);
    for (const dispose of cleanups) dispose();
  } finally {
    globalThis.fetch = previousFetch;
  }
}

test('多模态生成区块：列表只留必要字段，详情弹窗里有完整信息与下载', async () => {
  const Client = loadClient();
  await withTasks(Client, TASKS, async (current, calls) => {
    const section = walk(current()).find(n => n.type === 'section' && textsOf(n).includes('多模态生成'));
    assert.ok(section, '设置页有多模态生成区块');
    const text = textsOf(section);
    assert.doesNotMatch(text, /MiniMax-H3/, '模型只在详情里');
    assert.match(text, /beta/, '列表显示工作区');
    assert.match(text, /alpha/);
    assert.match(text, /生成中/);
    assert.match(text, /剩 2 小时 \d+ 分/);
    assert.match(text, /已保存/);
    assert.match(text, /任务过期/);
    assert.doesNotMatch(text, /个文件/, '状态列不显示文件数');
    assert.ok(byLabel(section, '详情 t1'), '每行都有详情按钮');
    const savedRow = walk(section).find(n => n.type === 'tr' && textsOf(n).includes('已保存'));
    assert.ok(walk(savedRow).some(n => n.type === 'svg'), '类型列有图标');
    assert.ok(walk(savedRow).some(n => typeof n.props?.style?.color === 'string' && n.props.style.color.includes('state-success')), '已保存用成功色');
    const failedRow = walk(section).find(n => n.type === 'tr' && textsOf(n).includes('任务过期'));
    assert.ok(walk(failedRow).some(n => typeof n.props?.style?.color === 'string' && n.props.style.color.includes('label-tertiary')), '任务过期用弱化色');
    assert.ok(byLabel(section, '详情 t2'));
    assert.equal(byLabel(section, '下载 t1'), undefined, '列表里没有下载按钮');
    assert.equal(byLabel(section, '删除 t1'), undefined, '生成中的任务不能删除');
    assert.ok(byLabel(section, '删除 t3'), '已过期的任务可以删除');
    assert.ok(byLabel(current(), '状态'), '状态筛选里有「任务过期」');
    const list = calls.find(call => call.url.endsWith('/api/minimaxTasks/list'));
    assert.ok(list, '挂载后读取生成记录');
    assert.deepEqual(list.body.payload.args, {});
    byLabel(current(), '详情 t1').props.onClick({});
    const dialog = walk(current()).find(n => n.props?.role === 'dialog');
    assert.ok(dialog, '打开详情弹窗');
    const detailText = textsOf(dialog);
    assert.match(detailText, /t1/);
    assert.match(detailText, /MiniMax-H3/);
    assert.match(detailText, /生成中/);
    assert.equal(buttonByText(dialog, '打开文件夹'), undefined, '没有文件的任务不能打开文件夹');
    assert.match(detailText, /原始下载地址/);
    assert.match(detailText, /上游状态/);
    assert.match(detailText, /running/, '详情里列出上游原始状态');
    assert.match(detailText, /cdn\.example\/video\.mp4\?sig=1/, '详情里列出上游原始下载地址');
    assert.ok(buttonByText(dialog, '下载'), '可下载的任务在弹窗里有下载按钮');
    assert.equal(buttonByText(dialog, '删除'), undefined, '不能删除的任务在弹窗里也没有删除按钮');
    buttonByText(dialog, '关闭').props.onClick();
    assert.equal(walk(current()).find(n => n.props?.role === 'dialog'), undefined, '关闭后弹窗消失');
  });
});

test('多模态生成区块：详情弹窗里手动下载，区块里清理失效记录', async () => {
  const Client = loadClient();
  await withTasks(Client, TASKS, async (current, calls, settle) => {
    byLabel(current(), '详情 t1').props.onClick({});
    const dialog = walk(current()).find(n => n.props?.role === 'dialog');
    buttonByText(dialog, '下载').props.onClick();
    await settle();
    const download = calls.find(call => call.url.endsWith('/api/minimaxTasks/download'));
    assert.ok(download, '点了下载就调用宿主接口');
    assert.deepEqual(download.body.payload.args, { taskId: 't1' });
    assert.match(statusText(current()), /已取回，当前状态：已保存/);
    buttonByText(current(), '清理失效记录').props.onClick();
    await settle();
    assert.ok(calls.some(call => call.url.endsWith('/api/minimaxTasks/clearInvalid')));
    assert.match(statusText(current()), /已清理 2 条失效记录/);
  });
});

test('设置页区块顺序：连接、用量、文本模型、多模态生成', () => {
  const Client = loadClient();
  const headings = walk(mount(Client)()).filter(n => n.type === 'h3').map(textsOf);
  assert.deepEqual(headings, ['连接', 'MiniMax 用量', '文本模型', '多模态生成']);
});

test('思考强度回显：连续的档位写成「最低-最高」，不连续的逐个列出', async () => {
  const Client = loadClient();
  const current = await discoveredTree(Client);
  await buttonByText(current(), '添加').props.onClick();
  chatSelect(current()).props.onChange({ target: { value: 'MiniMax-M2' } });
  byLabel(current(), '思考强度 1').props.onClick();
  const check = level => byLabel(current(), '思考强度 ' + level + ' 1').props.onChange({ target: { checked: true } });
  const summary = () => textsOf(byLabel(current(), '思考强度 1'));
  check('low'); check('medium'); check('high');
  assert.equal(summary(), 'low-high');
  check('max');
  assert.equal(summary(), 'low|medium|high|max', '中间有缺口时不合并');
  check('xhigh');
  assert.equal(summary(), 'low-max');
});

test('详情弹窗：已保存的记录可以打开文件夹、重新下载，确认后删除', async () => {
  const Client = loadClient();
  await withTasks(Client, TASKS, async (current, calls, settle) => {
    byLabel(current(), '详情 t2').props.onClick({});
    let dialog = walk(current()).find(n => n.props?.role === 'dialog');
    assert.ok(buttonByText(dialog, '打开文件夹'));
    assert.ok(buttonByText(dialog, '重新下载'), '有效期内可以重新下载');
    assert.match(textsOf(dialog), /原始下载地址/);
    assert.match(textsOf(dialog), /没有上游地址/, '没有上游地址时写明原因，而不是整行隐藏');
    buttonByText(dialog, '打开文件夹').props.onClick();
    await settle();
    const open = calls.find(call => call.url.endsWith('/open-in-app/open'));
    assert.ok(open, '调用宿主打开文件夹');
    assert.equal(open.body.path, 'C:\\data\\tasks\\t2');
    assert.ok(['explorer', 'finder', 'filemanager'].includes(open.body.app));
    assert.equal(calls.some(call => call.url.endsWith('/open-in-app/apps')), false, '直接打开，不先查应用列表');
    assert.doesNotMatch(statusText(current()), /已在文件管理器中打开/, '打开成功不再弹提示');
    // 删除已保存的记录要弹确认框，因为会删掉文件。
    const confirmDialog = () => walk(current()).find(n => n.props?.role === 'dialog' && n.props?.['aria-label'] === '删除已保存的记录');
    assert.equal(confirmDialog(), undefined);
    buttonByText(dialog, '删除记录和文件').props.onClick();
    await settle();
    assert.equal(calls.some(call => call.url.endsWith('/api/minimaxTasks/remove')), false, '第一次点击只是打开确认框');
    assert.ok(confirmDialog(), '弹出删除确认框');
    assert.match(textsOf(confirmDialog()), /删除后无法恢复/);
    buttonByText(confirmDialog(), '确认删除').props.onClick();
    await settle();
    assert.equal(confirmDialog(), undefined, '确认后关闭');
    const remove = calls.find(call => call.url.endsWith('/api/minimaxTasks/remove'));
    assert.ok(remove, '确认后调用宿主删除');
    assert.deepEqual(remove.body.payload.args, { taskId: 't2', force: true });
  });
});

test('多模态生成区块：按类型、状态、工作区筛选，创建时间用悬浮日历选时间段', async () => {
  const Client = loadClient();
  const now = new Date();
  // 「今天」的两条记录用本地当天中午当基准，不用 now-1h：
  // now-1h 在某些时区（CI 的 UTC 凌晨）会落到前一天，
  // 于是「起始当天起」的筛选结果为空，测试随跑批时间时好时坏。
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const previousMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1, 12);
  // 宿主按创建时间倒序返回，前端不再重排。
  const rows = [
    { id: 'b', kind: 'video', model: 'MiniMax-H3', status: 'generating', prompt: '猫在跳舞', workspace: 'D:\\work\\beta', createdAt: new Date(today.getTime() - 3600 * 1000).toISOString(), canDownload: true, canDelete: false, files: [] },
    { id: 'c', kind: 'speech', model: 'speech-2.8-hd', status: 'failed', prompt: '你好', workspace: 'D:\\work\\alpha', createdAt: new Date(today.getTime() - 2 * 3600 * 1000).toISOString(), canDownload: false, canDelete: true, files: [] },
    { id: 'a', kind: 'image', model: 'image-01', status: 'saved', prompt: '一只猫', params: { n: 1 }, workspace: 'D:\\work\\alpha', createdAt: previousMonth.toISOString(), canDownload: false, canDelete: false, files: [] },
  ];
  await withTasks(Client, rows, async current => {
    const ids = () => walk(current()).map(n => n.props?.['aria-label']).filter(label => typeof label === 'string' && label.startsWith('详情 ')).map(label => label.slice(3));
    const set = (label, value) => byLabel(current(), label).props.onChange({ target: { value } });
    const panel = () => walk(current()).find(n => n.props?.role === 'dialog' && n.props?.['aria-label'] === '选择时间段');
    const dayOf = date => date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    const open = () => byLabel(current(), '创建时间').props.onClick();
    // 面板默认显示当月或已选起始月；按面板上的 data-month 翻到目标月份再点。
    const pick = key => {
      for (let i = 0; i < 12; i++) {
        const current = panel().props['data-month'];
        if (current === key.slice(0, 7)) break;
        const [year, month] = key.split('-').map(Number);
        const [shownYear, shownMonth] = current.split('-').map(Number);
        byLabel(panel(), (year - shownYear) * 12 + (month - shownMonth) > 0 ? '下个月' : '上个月').props.onClick();
      }
      byLabel(panel(), key).props.onClick();
    };
    assert.deepEqual(ids(), ['b', 'c', 'a'], '默认按创建时间倒序');
    assert.match(textsOf(current()), /全部时间/);
    set('类型', 'video');
    assert.deepEqual(ids(), ['b']);
    set('类型', '');
    set('状态', 'failed');
    assert.deepEqual(ids(), ['c']);
    set('状态', '');
    // 时间段：悬浮日历面板，快捷「最近 7 天」
    open();
    assert.ok(panel(), '点开时间段面板');
    buttonByText(panel(), '最近 7 天').props.onClick();
    assert.deepEqual(ids(), ['b', 'c']);
    assert.equal(panel(), undefined, '选完收起');
    // 先点起始（今天），再点结束（上个月 1 号，早于起始则自动交换）
    open();
    pick(dayOf(now));
    assert.deepEqual(ids(), ['b', 'c'], '只选起始：起始当天起');
    pick(dayOf(previousMonth));
    assert.equal(panel(), undefined, '选完结束日期自动收起');
    assert.deepEqual(ids(), ['b', 'c', 'a']);
    // 起止同一天 = 选具体日期
    open();
    pick(dayOf(previousMonth));
    pick(dayOf(previousMonth));
    assert.deepEqual(ids(), ['a'], '只选某一天');
    open();
    buttonByText(panel(), '清除').props.onClick();
    assert.deepEqual(ids(), ['b', 'c', 'a']);
    set('工作区', 'D:\\work\\alpha');
    assert.deepEqual(ids(), ['c', 'a']);
    set('工作区', '');
    assert.deepEqual(ids(), ['b', 'c', 'a']);
    assert.match(textsOf(current()), /共 3 条/);
    assert.ok(byLabel(current(), '刷新'), '筛选行末尾有刷新图标按钮');
    // 提示词、参数与完整工作区路径只在详情弹窗里。
    byLabel(current(), '详情 a').props.onClick({});
    const detailText = textsOf(walk(current()).find(n => n.props?.role === 'dialog'));
    assert.match(detailText, /一只猫/);
    assert.match(detailText, /D:\\work\\alpha/);
    assert.match(detailText, /"n": 1/);
  });
});

test('多模态生成区块：工作区筛选项同名时自动带上父目录', async () => {
  const Client = loadClient();
  const rows = [
    { id: 'a', kind: 'image', model: 'image-01', status: 'saved', workspace: 'D:\\a\\work', createdAt: '2026-12-01T00:00:00.000Z', canDownload: false, canDelete: false, files: [] },
    { id: 'b', kind: 'video', model: 'MiniMax-H3', status: 'saved', workspace: 'D:\\b\\work', createdAt: '2026-12-02T00:00:00.000Z', canDownload: false, canDelete: false, files: [] },
    { id: 'c', kind: 'speech', model: 'speech-2.8-hd', status: 'saved', workspace: 'D:\\c\\other', createdAt: '2026-12-03T00:00:00.000Z', canDownload: false, canDelete: false, files: [] },
    { id: 'd', kind: 'image', model: 'image-01', status: 'saved', workspace: 'D:\\deep\\x\\y\\work', createdAt: '2026-12-04T00:00:00.000Z', canDownload: false, canDelete: false, files: [] },
  ];
  await withTasks(Client, rows, async current => {
    const options = walk(byLabel(current(), '工作区')).filter(n => n.type === 'option').map(textsOf);
    assert.deepEqual(options, ['全部', 'a\\work', 'b\\work', 'other', 'y\\work']);
    // 值仍是完整路径：按完整路径筛选。
    const select = byLabel(current(), '工作区');
    select.props.onChange({ target: { value: 'D:\\b\\work' } });
    const ids = walk(current()).map(n => n.props?.['aria-label']).filter(label => typeof label === 'string' && label.startsWith('详情 ')).map(label => label.slice(3));
    assert.deepEqual(ids, ['b']);
  });
});

test('多模态生成区块：批量清理已保存记录要二次确认，自动清理开关写入配置', async () => {
  const Client = loadClient();
  const now = Date.now();
  const rows = [
    { id: 'a', kind: 'image', model: 'image-01', status: 'saved', createdAt: new Date(now - 60 * 24 * 3600 * 1000).toISOString(), canDownload: false, canDelete: false, files: [{ path: 'C:\\data\\tasks\\a\\result-1.png', mime: 'image/png', size: 2 * 1024 * 1024 }] },
    { id: 'b', kind: 'image', model: 'image-01', status: 'saved', createdAt: new Date(now - 3600 * 1000).toISOString(), canDownload: false, canDelete: false, files: [] },
  ];
  await withTasks(Client, rows, async (current, calls, settle) => {
    // 点「一键批量删除」弹出对话框，在对话框里选保留时间并确认。
    const cleanupDialog = () => walk(current()).find(n => n.props?.role === 'dialog' && n.props?.['aria-label'] === '清理已保存记录');
    assert.equal(cleanupDialog(), undefined);
    assert.equal(byLabel(current(), '保留时间'), undefined, '下拉不在区块里直接显示');
    buttonByText(current(), '一键批量删除').props.onClick();
    assert.ok(cleanupDialog(), '弹出清理对话框');
    assert.match(textsOf(cleanupDialog()), /没有符合条件的已保存记录/, '默认保留 180 天');
    assert.equal(buttonByText(cleanupDialog(), '确认删除').props.disabled, true);
    byLabel(cleanupDialog(), '保留时间').props.onChange({ target: { value: '7' } });
    assert.match(textsOf(cleanupDialog()), /将删除 1 条已保存记录（约 2\.0 MB）/);
    buttonByText(cleanupDialog(), '确认删除').props.onClick();
    await settle();
    assert.equal(cleanupDialog(), undefined, '确认后对话框关闭');
    const request = calls.find(call => call.url.endsWith('/api/minimaxTasks/removeSavedBefore'));
    assert.ok(request, '确认后调用宿主删除');
    assert.deepEqual(request.body.payload.args, { days: 7 });
    assert.match(statusText(current()), /已清理 1 条已保存记录/);
  });
  // 没有符合条件的记录：只提示，确认按钮禁用。
  await withTasks(Client, [{ ...rows[1] }], async current => {
    buttonByText(current(), '一键批量删除').props.onClick();
    const dialog = walk(current()).find(n => n.props?.role === 'dialog' && n.props?.['aria-label'] === '清理已保存记录');
    assert.match(textsOf(dialog), /没有符合条件的已保存记录/);
    assert.equal(buttonByText(dialog, '确认删除').props.disabled, true);
  });
  // 自动清理开关：写进插件配置 media.autoCleanInvalidDays。
  const ops = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ type: 'server-response', rpcId: 'x', result: { ok: true, value: { ok: true, tasks: [] } } }) });
  try {
    const current = mount(Client, { mutate: async (next, revision) => { ops.push({ next, revision }); return true; } });
    const cleanups = [];
    for (const effect of Client.runtime.effects.slice()) { const dispose = effect(); if (typeof dispose === 'function') cleanups.push(dispose); }
    for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0));
    byLabel(current(), '自动清理失效记录').props.onChange({ target: { value: '7' } });
    for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(ops.length, 1);
    assert.deepEqual(ops[0].next, [{ op: 'set', path: ['media', 'autoCleanInvalidDays'], value: 7 }]);
    for (const dispose of cleanups) dispose();
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('多模态生成区块：记录多时分页，改筛选回到第一页', async () => {
  const Client = loadClient();
  const now = Date.now();
  const rows = Array.from({ length: 25 }, (_, index) => ({
    id: 'r' + index, kind: 'image', model: 'image-01', status: 'saved', workspace: index % 2 ? 'D:\\work\\beta' : 'D:\\work\\alpha',
    createdAt: new Date(now - index * 3600 * 1000).toISOString(), canDownload: false, canDelete: false, files: [],
  }));
  await withTasks(Client, rows, async current => {
    const ids = () => walk(current()).map(n => n.props?.['aria-label']).filter(label => typeof label === 'string' && label.startsWith('详情 ')).map(label => label.slice(3));
    assert.equal(ids().length, 20, '默认每页 20 条');
    assert.equal(ids()[0], 'r0');
    assert.match(textsOf(current()), /第 1 \/ 2 页/);
    buttonByText(current(), '下一页').props.onClick();
    assert.deepEqual(ids(), ['r20', 'r21', 'r22', 'r23', 'r24']);
    assert.match(textsOf(current()), /第 2 \/ 2 页/);
    assert.equal(buttonByText(current(), '下一页').props.disabled, true);
    byLabel(current(), '工作区').props.onChange({ target: { value: 'D:\\work\\beta' } });
    assert.match(textsOf(current()), /第 1 \/ 1 页/, '改筛选回到第一页');
    byLabel(current(), '每页条数').props.onChange({ target: { value: '50' } });
    byLabel(current(), '工作区').props.onChange({ target: { value: '' } });
    assert.equal(ids().length, 25);
  });
});

test('多模态生成区块：刷新按钮点击后进入刷新状态，完成后恢复', async () => {
  const Client = loadClient();
  await withTasks(Client, TASKS, async (current, calls) => {
    const before = calls.filter(call => call.url.endsWith('/api/minimaxTasks/list')).length;
    byLabel(current(), '刷新').props.onClick();
    assert.equal(byLabel(current(), '刷新').props.disabled, true, '刷新中按钮禁用');
    assert.equal(byLabel(current(), '刷新').props['aria-busy'], 'true');
    await new Promise(resolve => setTimeout(resolve, 700));
    assert.equal(byLabel(current(), '刷新').props.disabled, false);
    assert.equal(byLabel(current(), '刷新').props['aria-busy'], undefined);
    assert.equal(calls.filter(call => call.url.endsWith('/api/minimaxTasks/list')).length, before + 1, '重新读取了一次');
  });
});

test('已保存密钥的掩码显示在输入框里', async () => {
  const Client = loadClient();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    const value = String(url).endsWith('/api/minimaxProbe/keyHint')
      ? { ok: true, configured: true, hint: 'key-12••••••••ijabcd' }
      : { ok: true, tasks: [] };
    return { ok: true, status: 200, json: async () => ({ type: 'server-response', rpcId: 'x', result: { ok: true, value } }) };
  };
  try {
    const current = mount(Client);
    const cleanups = [];
    for (const effect of Client.runtime.effects.slice()) { const dispose = effect(); if (typeof dispose === 'function') cleanups.push(dispose); }
    for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(byLabel(current(), 'API Key').props.value, 'key-12••••••••ijabcd', '输入框里显示掩码');
    assert.doesNotMatch(textsOf(current()), /当前：/, '掩码不再单独写成一行小字');
    for (const dispose of cleanups) dispose();
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('输入密钥时是密码框，失焦后框里显示左右各 6 位', async () => {
  const Client = loadClient();
  const current = mount(Client);
  assert.equal(byLabel(current(), 'API Key').props.type, 'text', '未聚焦时是普通文本框，用来显示掩码');
  byLabel(current(), 'API Key').props.onFocus();
  const focused = byLabel(current(), 'API Key');
  assert.equal(focused.props.type, 'password', '聚焦时是密码框，输入过程不落屏');
  focused.props.onChange({ target: { value: 'sk-1234567890abcdefghijABCD' } });
  assert.equal(byLabel(current(), 'API Key').props.value, 'sk-1234567890abcdefghijABCD', '输入过程中保留原文');
  byLabel(current(), 'API Key').props.onBlur();
  assert.equal(byLabel(current(), 'API Key').props.value, 'sk-123••••••••ijABCD', '失焦后只显示前后各 6 位');
});

test('多模态生成区块：批量删除失败时对话框保持打开，并提示原因', async () => {
  const Client = loadClient();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).endsWith('/api/minimaxTasks/list')) {
      const row = { id: 'a', kind: 'image', model: 'image-01', status: 'saved', createdAt: new Date(Date.now() - 400 * 24 * 3600 * 1000).toISOString(), canDownload: false, canDelete: false, files: [{ path: 'C:\\data\\tasks\\a\\result-1.png', mime: 'image/png', size: 10 }] };
      return { ok: true, status: 200, json: async () => ({ type: 'server-response', rpcId: 'x', result: { ok: true, value: { ok: true, tasks: [row] } } }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  try {
    const current = mount(Client);
    const cleanups = [];
    for (const effect of Client.runtime.effects.slice()) { const dispose = effect(); if (typeof dispose === 'function') cleanups.push(dispose); }
    for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0));
    const cleanupDialog = () => walk(current()).find(n => n.props?.role === 'dialog' && n.props?.['aria-label'] === '清理已保存记录');
    buttonByText(current(), '一键批量删除').props.onClick();
    assert.ok(cleanupDialog());
    buttonByText(cleanupDialog(), '确认删除').props.onClick();
    for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0));
    assert.ok(cleanupDialog(), '失败时对话框保持打开，可以再试');
    assert.match(statusText(current()), /重启 DSH 后生效/, '宿主还没有接口时明确提示');
    for (const dispose of cleanups) dispose();
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('多模态生成区块：下载失败可以全部重试', async () => {
  const Client = loadClient();
  const rows = [
    { id: 'a', kind: 'speech', model: 'speech-2.8-turbo', status: 'download-failed', createdAt: '2026-12-05T00:00:00.000Z', canDownload: true, canDelete: false, files: [] },
    { id: 'b', kind: 'image', model: 'image-01', status: 'saved', createdAt: '2026-12-04T00:00:00.000Z', canDownload: false, canDelete: false, files: [] },
  ];
  await withTasks(Client, rows, async (current, calls, settle) => {
    buttonByText(current(), '一键批量重试').props.onClick();
    await settle();
    assert.ok(calls.some(call => call.url.endsWith('/api/minimaxTasks/retryFailedDownloads')));
    assert.match(statusText(current()), /重试了 2 条：成功 1 条，仍失败 1 条。/);
  });
});

test('多模态生成区块：没有记录时也显示筛选与表头，表体给空状态', async () => {
  const Client = loadClient();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ type: 'server-response', rpcId: 'x', result: { ok: true, value: { ok: true, tasks: [] } } }) });
  try {
    const current = mount(Client);
    const cleanups = [];
    for (const effect of Client.runtime.effects.slice()) { const dispose = effect(); if (typeof dispose === 'function') cleanups.push(dispose); }
    for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0));
    const tree = current();
    assert.match(textsOf(tree), /还没有生成记录/);
    for (const label of ['类型', '状态', '工作区', '创建时间']) assert.ok(byLabel(tree, label), '筛选：' + label);
    const headers = walk(tree).filter(n => n.type === 'th').map(textsOf);
    assert.deepEqual(headers.slice(-5), ['创建时间', '类型', '状态', '工作区', '操作']);
    const scroller = walk(tree).find(n => n.type === 'div' && n.props?.style?.height === 300);
    assert.ok(scroller, '表格区域固定高度，不随记录多少变化');
    assert.equal(scroller.props.style.overflowY, 'auto');
    assert.match(textsOf(tree), /共 0 条/);
    for (const dispose of cleanups) dispose();
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('多模态生成区块：宿主还没有接口（404）时给出重启提示', async () => {
  const Client = loadClient();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  try {
    const current = mount(Client);
    const cleanups = [];
    for (const effect of Client.runtime.effects.slice()) { const dispose = effect(); if (typeof dispose === 'function') cleanups.push(dispose); }
    for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0));
    assert.match(textsOf(current()), /重启 DSH 后生效/);
    for (const dispose of cleanups) dispose();
  } finally {
    globalThis.fetch = previousFetch;
  }
});
