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
const buttonByText = (tree, text) => walk(tree).find(n => n.type === 'button' && textsOf(n).includes(text));

/**
 * 挂载一个用量组件：伪造一次宿主接口应答，跑完 effect 后返回最新渲染结果与请求记录。
 */
async function mount(Client, t, answer, component, extra) {
  const runtime = Client.runtime;
  runtime.cursor = 0;
  runtime.hooks = [];
  runtime.effects = [];
  runtime.refs = {};
  const calls = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ type: 'server-response', rpcId: 'x', result: { ok: true, value: answer } }) };
  };
  runtime.render = () => { runtime.cursor = 0; runtime.effects = []; return component({ t, ...(extra || {}) }); };
  runtime.renders = [runtime.render()];
  // effect 的返回值是清理函数：组件里有每分钟刷新一次的定时器，不清理会让测试进程一直挂着。
  const cleanups = [];
  for (const effect of runtime.effects.slice()) {
    const dispose = effect();
    if (typeof dispose === 'function') cleanups.push(dispose);
  }
  await new Promise(resolve => setTimeout(resolve, 0));
  const tree = runtime.renders[runtime.renders.length - 1];
  for (const dispose of cleanups) dispose();
  globalThis.fetch = previousFetch;
  return { tree, calls, runtime };
}

/**
 * 假的模型目录 store：只提供模型选择器读的两个接口（当前选择 + 订阅）。
 */
function fakeDirectory(provider) {
  return {
    snapshot: { current: provider === null ? null : { provider, model: 'MiniMax-M4' } },
    getSnapshot() { return this.snapshot; },
    subscribe() { return () => {}; },
  };
}

const SAMPLE = {
  ok: true,
  host: 'www.minimax.cn',
  interval5h: { total: 100, remaining: 25, used: 75, percentRemaining: 25, resetAt: '2026-11-05T21:00:00+08:00' },
  weekly: { total: 400, remaining: 300, used: 100, percentRemaining: 75, resetAt: '2026-11-09T00:00:00+08:00' },
};

test('输入框里的用量胶囊向宿主接口要额度，摘要同时给出 5 小时与周窗口的已用百分比', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.en);
  const { tree, calls } = await mount(Client, t, SAMPLE, props => Client.exports.MinimaxQuotaChip(props), { directory: fakeDirectory('minimax-api') });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/minimaxQuota\/quota$/);
  assert.equal(calls[0].body.method, 'minimaxQuota/quota');
  const text = textsOf(tree);
  assert.match(text, /5h 75%/, '剩余 25% 即已用 75%');
  assert.match(text, /w 25%/, '剩余 75% 即已用 25%');
  const button = walk(tree).find(n => n.type === 'button');
  assert.match(button.props['aria-label'], /MiniMax usage/);
  assert.match(button.props['aria-label'], /5h 75% · w 25%/);
  assert.equal(button.props['aria-expanded'], 'false', '默认不展开明细浮层');
  assert.equal(walk(tree).some(n => n.props?.role === 'dialog'), false, '默认不展开明细浮层');
});

test('点开胶囊弹出局部用量浮层，两个限额都列出来', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.en);
  const { tree, runtime } = await mount(Client, t, SAMPLE, props => Client.exports.MinimaxQuotaChip(props), { directory: fakeDirectory('minimax-api') });
  walk(tree).find(n => n.type === 'button').props.onClick();
  await new Promise(resolve => setTimeout(resolve, 0));
  const rendered = runtime.renders[runtime.renders.length - 1];
  const dialog = walk(rendered).find(n => n.props?.role === 'dialog');
  assert.ok(dialog, '点开后渲染浮层');
  const text = textsOf(dialog);
  assert.match(text, /5-hour limit/);
  assert.match(text, /Weekly limit/);
  assert.match(text, /75% used/, '5 小时窗口按已用显示');
  assert.match(text, /25% used/, '周窗口按已用显示');
  assert.equal(dialog.props.style.position, 'fixed');
  assert.equal(dialog.props.style.boxSizing, 'border-box');
  assert.equal(dialog.props.style.width, 264);
  assert.ok(buttonByText(dialog, 'Refresh'), '浮层里有刷新按钮');
});

test('设置页的用量卡片列出两个限额并能刷新', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.en);
  const { tree, calls } = await mount(Client, t, SAMPLE, props => Client.exports.MinimaxQuotaSection(props));
  assert.equal(calls.length, 1);
  const text = textsOf(tree);
  assert.match(text, /MiniMax usage/, '卡片标题是用量');
  assert.match(text, /5-hour limit/);
  assert.match(text, /Weekly limit/);
  assert.match(text, /75% used/);
  assert.ok(buttonByText(tree, 'Refresh'), '卡片里有刷新按钮');
});

test('按量付费 Key 没有 M Plan 额度时输入框胶囊不渲染', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.en);
  const { tree } = await mount(Client, t, { ok: false, code: 'subscription-required', message: '查询 M Plan 额度需要订阅 Key' }, props => Client.exports.MinimaxQuotaChip(props), { directory: fakeDirectory('minimax-api') });
  assert.equal(tree, null, '组件返回 null，不渲染任何内容');
});

test('设置页在按量付费 Key 下说明一句，不留空白卡片', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.en);
  const { tree } = await mount(Client, t, { ok: false, code: 'subscription-required', message: '查询 M Plan 额度需要订阅 Key' }, props => Client.exports.MinimaxQuotaSection(props));
  const text = textsOf(tree);
  assert.match(text, /MiniMax usage/);
  assert.match(text, /no M Plan quota/);
});

test('宿主接口报错时胶囊显示为不可用，而不是空白', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.en);
  const { tree } = await mount(Client, t, { ok: false, code: 'error', message: 'fetch failed' }, props => Client.exports.MinimaxQuotaChip(props), { directory: fakeDirectory('minimax-api') });
  const button = walk(tree).find(n => n.type === 'button');
  assert.match(button.props['aria-label'], /Quota unavailable/, '读屏名称里写明额度不可用');
  assert.equal(button.props.title, 'fetch failed', '悬停提示是宿主给的错误原因');
});

test('选的不是 MiniMax 模型时胶囊不出现，也不查额度', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.en);
  const calls = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ type: 'server-response', rpcId: 'x', result: { ok: true, value: SAMPLE } }) }; };
  try {
    const other = await mount(Client, t, SAMPLE, props => Client.exports.MinimaxQuotaChip(props), { directory: fakeDirectory('deepseek-account') });
    assert.equal(other.tree, null, '别的厂商模型时不渲染胶囊');
    assert.equal(calls.length, 0, '也不发起额度查询');
    const none = await mount(Client, t, SAMPLE, props => Client.exports.MinimaxQuotaChip(props), { directory: fakeDirectory(null) });
    assert.equal(none.tree, null, '没有选中模型时不渲染胶囊');
    const missing = await mount(Client, t, SAMPLE, props => Client.exports.MinimaxQuotaChip(props));
    assert.equal(missing.tree, null, '拿不到模型目录时不渲染胶囊');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('浮层用视口坐标展开，宽高按视口夹取', () => {
  const Client = loadClient();
  const previousWindow = globalThis.window;
  try {
    globalThis.window = { innerWidth: 400, innerHeight: 800 };
    const nearEdge = Client.exports.quotaPanelPosition({ getBoundingClientRect: () => ({ left: 380, top: 700 }) });
    assert.deepEqual(nearEdge, { left: 128, bottom: 106, width: 264, maxHeight: 688 }, '靠右时左移，底边贴着按钮上沿');
    globalThis.window = { innerWidth: 200, innerHeight: 800 };
    const narrow = Client.exports.quotaPanelPosition({ getBoundingClientRect: () => ({ left: 40, top: 700 }) });
    assert.equal(narrow.width, 184, '窄窗口里浮层跟着收窄，不出视口');
    assert.equal(narrow.left, 8);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('重置时间按剩余时长显示，最多两个单位，临近或已过期时提示即将重置', () => {
  const Client = loadClient();
  const en = Client.exports.createT(Client.exports.en);
  const zh = Client.exports.createT(Client.exports.zh);
  const now = Date.parse('2026-11-12T10:00:00Z');
  const at = ms => new Date(now + ms).toISOString();
  assert.equal(Client.exports.quotaResetIn(at(2 * 86400000 + 5 * 3600000), now, en), 'Resets in 2d 5h');
  assert.equal(Client.exports.quotaResetIn(at(3 * 3600000 + 20 * 60000), now, en), 'Resets in 3h 20m');
  assert.equal(Client.exports.quotaResetIn(at(12 * 60000), now, en), 'Resets in 12m');
  assert.equal(Client.exports.quotaResetIn(at(2 * 86400000 + 5 * 3600000), now, zh), '2 天 5 小时后重置');
  assert.equal(Client.exports.quotaResetIn(at(3600000), now, zh), '1 小时后重置');
  assert.equal(Client.exports.quotaResetIn(at(30000), now, en), 'Resets soon');
  assert.equal(Client.exports.quotaResetIn(at(-60000), now, en), 'Resets soon');
  assert.equal(Client.exports.quotaResetIn('', now, en), '');
  assert.equal(Client.exports.quotaResetIn(undefined, now, en), '');
  assert.equal(Client.exports.quotaResetIn('not-a-date', now, en), '');
});

test('中文浮层把窗口叫限额，分钟写作分', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.zh);
  const { tree, runtime } = await mount(Client, t, {
    ok: true,
    interval5h: { percentRemaining: 25, resetAt: new Date(Date.now() + 2 * 3600000 + 5 * 60000 + 30000).toISOString() },
  }, props => Client.exports.MinimaxQuotaChip(props), { directory: fakeDirectory('minimax-api') });
  walk(tree).find(n => n.type === 'button').props.onClick();
  await new Promise(resolve => setTimeout(resolve, 0));
  const rendered = runtime.renders[runtime.renders.length - 1];
  const dialog = walk(rendered).find(n => n.props?.role === 'dialog');
  const text = textsOf(dialog);
  assert.match(text, /5 小时限额/);
  assert.match(text, /周限额/);
  assert.match(text, /2 小时 5 分后重置/);
  assert.match(text, /已用 75%/);
  assert.doesNotMatch(text, /窗口|分钟|剩余/);
});

test('已用百分比优先由剩余反推，缺百分比时用 used / total', () => {
  const Client = loadClient();
  assert.equal(Client.exports.quotaUsedPercent({ percentRemaining: 25 }), 75);
  assert.equal(Client.exports.quotaUsedPercent({ percentRemaining: 100 }), 0);
  assert.equal(Client.exports.quotaUsedPercent({ percentRemaining: 99.5 }), 0.5);
  assert.equal(Client.exports.quotaUsedPercent({ used: 75, total: 100 }), 75);
  assert.equal(Client.exports.quotaUsedPercent({}), null);
  assert.equal(Client.exports.quotaUsedPercent({ used: 1 }), null);
});

test('额度数据每分钟联网刷新一次，不再起 30 秒本地计时器', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.en);
  const delays = [];
  const realSetInterval = globalThis.setInterval;
  globalThis.setInterval = (fn, delay) => { delays.push(delay); return realSetInterval(fn, delay); };
  try {
    await mount(Client, t, SAMPLE, props => Client.exports.MinimaxQuotaChip(props), { directory: fakeDirectory('minimax-api') });
  } finally {
    globalThis.setInterval = realSetInterval;
  }
  assert.ok(delays.includes(60 * 1000), '每分钟联网刷新一次');
  assert.equal(delays.includes(30 * 1000), false, '不再由前端自己走倒计时');
});

test('用量区块的刷新按钮：点击后进入刷新状态（图标旋转、按钮禁用），完成后恢复', async () => {
  const Client = loadClient();
  const t = Client.exports.createT(Client.exports.en);
  const runtime = Client.runtime;
  runtime.cursor = 0; runtime.hooks = []; runtime.effects = []; runtime.refs = {};
  let requests = 0;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => { requests++; return { ok: true, status: 200, json: async () => ({ type: 'server-response', rpcId: 'x', result: { ok: true, value: SAMPLE } }) }; };
  try {
    runtime.render = () => { runtime.cursor = 0; runtime.effects = []; return Client.exports.MinimaxQuotaSection({ t }); };
    runtime.renders = [runtime.render()];
    const cleanups = [];
    for (const effect of runtime.effects.slice()) { const dispose = effect(); if (typeof dispose === 'function') cleanups.push(dispose); }
    await new Promise(resolve => setTimeout(resolve, 0));
    const refresh = () => buttonByText(runtime.renders[runtime.renders.length - 1], 'Refresh');
    assert.ok(refresh());
    assert.equal(refresh().props.disabled, false);
    const before = requests;
    refresh().props.onClick();
    assert.equal(refresh().props.disabled, true, '刷新中按钮禁用');
    assert.equal(refresh().props['aria-busy'], 'true');
    await new Promise(resolve => setTimeout(resolve, 700));
    assert.equal(refresh().props.disabled, false);
    assert.equal(refresh().props['aria-busy'], undefined);
    assert.equal(requests, before + 1, '重新查询了一次');
    for (const dispose of cleanups) dispose();
  } finally {
    globalThis.fetch = previousFetch;
  }
});
