import z from '@deepseek-ai/schemastery';
import { credentialRef } from '@deepseek-ai/dsh-credentials';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { normalizeBaseURL, apiRootOf, readCatalog, chatModels, expandPath, FIXED_BASE_URL, FIXED_API } from './catalog.js';
import { buildChatAdapter } from './adapter.js';
import { MediaManager } from './media.js';
import { fetchQuota } from './minimax-api.js';
import { MinimaxQuotaService, QUOTA_NAMESPACE } from './quota-service.js';
import { MinimaxProbeService, PROBE_NAMESPACE } from './probe-service.js';
import { MinimaxTasksService, TASKS_NAMESPACE } from './tasks-service.js';
import { MinimaxRuntime } from './service.js';
import { loadSpecBundle, catalogFromBundle, builtinCatalog } from './specs.js';

// 本路由的模型请求重试策略，形状与官方 dsh-llm 的 RetryPolicyConfig 一致。
// 这里内联而不 import @deepseek-ai/dsh-llm，是为了让插件不新增运行时依赖：
// dsh-llm 是宿主提供的服务包，插件内嵌的副本版本可能与运行时的不同。
const RetryPolicySchema = z.union([
  z.object({
    mode: z.const('normal'),
    maxRetries: z.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER).default(5),
    retryableCodes: z.array(z.string()).default([]),
    backoff: z.object({
      initialDelayMs: z.number().min(1).default(500),
      maxDelayMs: z.number().min(1).default(10000),
      jitterRatio: z.number().min(0).max(1).default(0.1),
    }).default({}),
  }),
  z.object({
    mode: z.const('always'),
    backoff: z.object({
      initialDelayMs: z.number().min(1).default(500),
      maxDelayMs: z.number().min(1).default(10000),
      jitterRatio: z.number().min(0).max(1).default(0.1),
    }).default({}),
  }),
]);

export const name = 'minimax-api';
export const packageName = 'dsh-minimax-api';
export const inject = ['llm', 'credentials', 'tools'];
// 与官方模型配置一致：密钥存在 dsh 凭据库里，配置里只保留这个引用名。
// 设置页写密钥时固定写到该引用，apiKeyEnv 由插件自己维护，用户无需看到。
export const DEFAULT_KEY_REF = 'MINIMAX_API_KEY';
export const Config = z.object({
  connection: z.object({
    // 直接填写调用密钥（优先于凭据引用）。留空才回退到 apiKeyEnv。
    apiKey: z.string().default(''),
    apiKeyEnv: z.string().role('credential-ref').default(DEFAULT_KEY_REF),
    // 保存设置时先用该密钥验证一次模型列表，密钥不对立刻报错。
    verify: z.boolean().default(true),
    timeoutMs: z.number().min(1000).max(600000).default(60000),
  }).default({}).volatile(),
  // 媒体模型没有配置项：模型由 agent 每次调用时从官方接口规格里选。
  // 旧配置里的 imageModel / videoModel / speechModel / musicModel 即使留着也会被忽略。
  media: z.object({
    dataDir: z.string().default(''),
    // 自动清理 N 天前创建的失效记录（生成失败、提交中断、任务过期）；0 表示关闭。
    autoCleanInvalidDays: z.number().min(0).max(3650).step(1).default(0),
  }).default({}).volatile(),
  // 每个模型的显式配置（设置页「获取模型」里改的就是这里）。
  // imageSupported / contextWindow / maxTokens 会覆盖插件自带的已知规则；category 用于纠正分类。
  modelOverrides: z.array(z.object({
    id: z.string().required(),
    category: z.union(['chat', 'image', 'video', 'speech', 'music', 'research', 'unknown']),
    displayName: z.string().default(''),
    imageSupported: z.boolean(),
    contextWindow: z.number().min(1).step(1),
    maxTokens: z.number().min(1).step(1),
    reasoningEfforts: z.array(z.union(['none', 'low', 'medium', 'high', 'xhigh', 'max'])).default([]),
  })).default([]).volatile(),
  // 本路由的模型请求重试策略。MiniMax 会偶发返回不完整的工具调用块（参数 JSON 缺收尾括号），
  // DSH 报 MALFORMED_RESPONSE；该错误码默认不在可重试集合里，这里显式加入，由 dsh-llm-retry 按策略有限重试。
  //
  // 实测（2026-11-18）：截断在 Anthropic 兼容通道与 OpenAI 兼容通道都会出现，与用哪条通道无关，
  // 根因在上游生成侧。切换通道消除的是 Anthropic 通道「流式块不闭合、整轮失败」那类结构缺陷，
  // 参数截断本身只能靠重试兜住：重试会重新发起一次模型请求，重新采样后通常能给出完整参数。
  //
  // 参数取值：
  // - maxRetries 5：默认 3 次在本会话里够用（两次截断都在首次重试即恢复），但截断随调用体量增大
  //   而更频繁，留出更多次重试把「一次失败就废掉一轮」的概率压下去。
  // - initialDelayMs 800：截断多发生在较长的工具调用上，稍长的首次间隔让上游有时间缓冲。
  // - maxDelayMs 20000：五次重试的最坏总等待约 0.8+1.6+3.2+6.4+12.8 ≈ 25s，可接受。
  // - jitterRatio 0.25：加大抖动，避免多个并发会话在同一时刻一起重试撞上上游。
  retryPolicy: RetryPolicySchema.default({
    mode: 'normal',
    maxRetries: 5,
    retryableCodes: ['MALFORMED_RESPONSE', 'EMPTY_RESPONSE', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT'],
    backoff: { initialDelayMs: 800, maxDelayMs: 20000, jitterRatio: 0.25 },
  }).volatile(),
});

const jsonOutput = { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] };

export async function apply(ctx, config) {
  let catalog = [], registration, directory, lastError = null, closed = false, refreshPromise;
  const abort = new AbortController();
  // 设置命名空间 = 本插件实例在 profile 里的 id（cordis.patch.yml 的 - id:）。
  // 模型弹窗用它把「MiniMax」这一行对上本插件的配置。
  const instanceId = () => ctx?.fiber?.entry?.options?.id || 'minimax-api';
  const managers = new Map();
  const connection = () => config.connection.get();
  const mediaConfig = () => config.media.get();
  // 结果保存位置：留空用插件默认目录；~ 与环境变量由 catalog.expandPath 展开。
  const defaultDataDir = () => resolve(process.env.DSH_HOME || resolve(homedir(), '.dsh'), 'plugins', 'dsh-minimax-api');
  const dataDir = () => resolve(expandPath(mediaConfig().dataDir) || defaultDataDir());
  // 解析调用密钥：插件设置里直接填写的 apiKey 优先；留空则回退到凭据引用。
  const readKey = async (configValue) => {
    const direct = configValue?.apiKey;
    if (typeof direct === 'string' && direct.trim()) return direct.trim();
    const refName = typeof configValue?.apiKeyEnv === 'string' && configValue.apiKeyEnv.trim() ? configValue.apiKeyEnv.trim() : DEFAULT_KEY_REF;
    const value = (await ctx.credentials.resolve(credentialRef(refName)))?.value;
    if (typeof value === 'string' && value.trim()) return value.trim();
    throw new Error('MiniMax 调用密钥未配置：请在插件设置里填写「API Key」（会存进 dsh 凭据库，引用名 ' + refName + '）');
  };
  const resolveKey = () => readKey(connection());

  // 模型列表接口固定在同一主机的 OpenAI 兼容路径上，两种订阅方式都能用。
  const modelsURL = (baseURL) => apiRootOf(baseURL) + '/v1/models';

  // 保存设置后的自检：用当前配置请求一次模型列表，密钥不对立刻反馈。
  async function verifyKey() {
    const captured = structuredClone(connection());
    if (!captured.verify) return { verified: false, skipped: true };
    const key = await readKey(captured);
    const baseURL = normalizeBaseURL(FIXED_BASE_URL);
    let response;
    try {
      response = await fetch(modelsURL(baseURL), { headers: { authorization: 'Bearer ' + key, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(Math.min(captured.timeoutMs, 15000)) });
    } catch (error) {
      throw new Error('密钥自检失败：无法连接 ' + baseURL + (error?.name === 'TimeoutError' ? '（超时）' : ''));
    }
    if (response.status === 401 || response.status === 403) throw new Error('密钥自检失败：认证被拒绝（HTTP ' + response.status + '），请核对调用密钥');
    // 有些部署不开放模型列表接口；这不代表密钥错误，如实说明即可。
    if (response.status === 404 || response.status === 405) return { verified: false, skipped: true, note: '该地址没有开放模型列表接口，已跳过自检' };
    if (!response.ok) throw new Error('密钥自检失败：HTTP ' + response.status + '，请检查 API 地址');
    return { verified: true, status: response.status };
  }
  // 设置页「获取模型」走官方发现：请求里带着一次性密钥，地址固定为插件内置通道。
  // 返回值必须是模型数组；运行时会丢掉 category 等额外字段，调用方只靠 id / name / 容量。
  async function discover(request, signal) {
    const baseURL = normalizeBaseURL(FIXED_BASE_URL);
    const key = typeof request?.apiKey === 'string' && request.apiKey.trim() ? request.apiKey.trim() : await resolveKey();
    const signals = [abort.signal, AbortSignal.timeout(connection().timeoutMs)];
    if (signal) signals.push(signal);
    const response = await fetch(modelsURL(baseURL), { headers: { authorization: 'Bearer ' + key, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.any(signals) });
    if (response.status === 401 || response.status === 403) throw new Error('模型发现失败：认证被拒绝（HTTP ' + response.status + '），请核对 API Key');
    if (!response.ok) throw new Error('模型发现失败：HTTP ' + response.status);
    const next = readCatalog(JSON.parse(await readBounded(response)), config.modelOverrides.get());
    return next.map(model => ({
      id: model.id, name: model.name, contextWindow: model.contextWindow, maxTokens: model.maxTokens,
      inputModalities: model.input, category: model.category,
    }));
  }
  async function readBounded(response) {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('模型列表响应为空');
    const pieces = []; let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 2 * 1024 * 1024) throw new Error('模型列表超过限制');
        pieces.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    return Buffer.concat(pieces, size).toString('utf8');
  }
  // 「模型」页的测试连接：用已保存的密钥请求一次模型列表，只回延迟、状态和数量。
  async function probe() {
    const captured = structuredClone(connection());
    const key = await readKey(captured);
    const baseURL = normalizeBaseURL(FIXED_BASE_URL);
    const limit = Math.min(captured.timeoutMs, 15000);
    const started = Date.now();
    let response;
    try {
      response = await fetch(modelsURL(baseURL), { headers: { authorization: 'Bearer ' + key, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(limit)]) });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new Error('连接超时（' + limit + 'ms）');
      throw new Error('无法连接 ' + baseURL);
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('认证被拒绝（HTTP ' + response.status + '）');
      if (response.status === 404 || response.status === 405) throw new Error('该地址没有开放模型列表接口（HTTP ' + response.status + '）');
      throw new Error('HTTP ' + response.status);
    }
    let models;
    try {
      const body = JSON.parse(await readBounded(response));
      models = Array.isArray(body?.data) ? body.data.length : Array.isArray(body?.models) ? body.models.length : undefined;
    } catch { /* 模型数只是附加信息，读不到不影响连接结论 */ }
    let host;
    try { host = new URL(baseURL).host; } catch { host = undefined; }
    return { host, status: response.status, models, latencyMs: Date.now() - started };
  }

  async function refresh(signal) {
    if (closed) throw new Error('插件已经停止');
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      const captured = structuredClone(connection());
      const baseURL = normalizeBaseURL(FIXED_BASE_URL);
      const response = await fetch(modelsURL(baseURL), { headers: { authorization: 'Bearer ' + await resolveKey(), accept: 'application/json' }, redirect: 'error', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(captured.timeoutMs), ...(signal ? [signal] : [])]) });
      if (!response.ok) throw new Error('模型发现失败：HTTP ' + response.status);
      const next = readCatalog(JSON.parse(await readBounded(response)), config.modelOverrides.get());
      if (closed || JSON.stringify(captured) !== JSON.stringify(connection())) throw new Error('连接已更改，请重新刷新');
      const models = chatModels(next, config.modelOverrides.get());
      if (models.length) {
        const api = FIXED_API;
        // 文本参数按 MiniMax 官方文档逐项对齐（platform.minimax.cn/docs/api-reference）：
        // - Chat Completions：输出上限走 max_completion_tokens（max_tokens 已废弃）；思考深度走
        //   reasoning_effort（low/medium/high/xhigh/max），思考内容在 reasoning_content。
        const compat = { thinkingFormat: 'openai', maxTokensField: 'max_completion_tokens', supportsReasoningEffort: true };
        const adapter = buildChatAdapter(ctx, { displayName: 'MiniMax', api, baseURL, apiKeyEnv: captured.apiKeyEnv, models, compat, retryPolicy: config.retryPolicy.get() });
        // Build the next snapshot before removing a healthy registration.
        await adapter.listModels(name);
        registration?.();
        registration = ctx.llm.registerAdapter([name], adapter);
      } else { registration?.(); registration = undefined; }
      catalog = next;
      lastError = null;
      reRegisterTools();
      await mkdir(dataDir(), { recursive: true, mode: 0o700 });
      const target = resolve(dataDir(), 'models.json');
      const temp = target + '.' + randomUUID() + '.tmp';
      await writeFile(temp, JSON.stringify({ updatedAt: new Date().toISOString(), models: catalog }, null, 2), { mode: 0o600 });
      await rename(temp, target);
      return catalog;
    })().catch(error => {
      // A rejected endpoint, a missing key, an invalid base URL and an
      // incompatible dsh adapter each need a different fix, so keep their own
      // message. Raw transport and response-shape failures stay generic: their
      // text names internals the user cannot act on.
      const message = typeof error?.message === 'string' ? error.message : '';
      const opaque = error instanceof TypeError || error instanceof SyntaxError || /HTTP \d+/.test(message);
      lastError = error?.name === 'TimeoutError' ? '模型发现超时' : !message || opaque ? '模型发现失败，请检查连接、密钥或模型覆盖配置' : message;
      ctx.logger?.warn?.('minimax-api: ' + lastError);
      throw new Error(lastError);
    }).finally(() => { refreshPromise = undefined; });
    return refreshPromise;
  }
  // 自动清理失效记录：设置里开启后，在媒体管理器建好时和每天各跑一次。删的只是已无法取回结果的记录。
  async function autoCleanInvalid(instance) {
    const days = Number(mediaConfig().autoCleanInvalidDays) || 0;
    if (days <= 0) return 0;
    try {
      const removed = await instance.clearInvalidOlderThan(days);
      if (removed) ctx.logger?.info?.('minimax-api: 自动清理了 ' + removed + ' 条超过 ' + days + ' 天的失效记录');
      return removed;
    } catch { return 0; }
  }
  const autoCleanTimer = setInterval(() => { void manager().then(autoCleanInvalid).catch(() => {}); }, 24 * 60 * 60 * 1000);
  autoCleanTimer.unref?.();
  async function manager() {
    const c = connection();    const baseURL = normalizeBaseURL(FIXED_BASE_URL);
    const apiRoot = apiRootOf(baseURL);
    const identity = JSON.stringify([apiRoot, c.apiKeyEnv, dataDir(), c.timeoutMs]);
    if (!managers.has(identity)) {
      // A changed endpoint gets separate task storage; remote IDs cannot be polled
      // against a different server by accident. The key is resolved per request so a
      // rotated credential reaches the next call without rebuilding the manager.
      const ready = (async () => {
      const instance = new MediaManager({ apiRoot, baseURL: apiRoot, resolveKey, getCatalog: () => mediaCatalog,
        dataDir: resolve(dataDir(), 'connections', createHash('sha256').update(JSON.stringify([apiRoot, c.apiKey, c.apiKeyEnv, dataDir()])).digest('hex').slice(0,16)), timeoutMs: c.timeoutMs });
      await instance.init();
      await autoCleanInvalid(instance);
      instance.startWatchers(abort.signal, task => {
        const level = task.status === 'saved' ? 'info' : 'warn';
        ctx.logger?.[level]?.('minimax-api: 媒体任务 ' + task.id + ' ' + task.status);
      });
      return instance;
      })();
      managers.set(identity, ready);
      ready.catch(() => managers.delete(identity));
    }
    return managers.get(identity);
  }
  // M Plan 额度：端点固定在 www 主机上，需要订阅 Key；按量付费 Key 会被拒绝。
  async function quota() {
    const c = structuredClone(connection());
    const key = await readKey(c);
    const apiRoot = apiRootOf(normalizeBaseURL(FIXED_BASE_URL));
    return fetchQuota({ apiRoot, apiKey: key, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(Math.min(c.timeoutMs, 15000))]) });
  }
  // 媒体清单来自官方接口规格（OpenAPI），与对话模型发现互不依赖：
  // 启动时后台拉取一次，之后按 24 小时缓存；拉不到就用内置清单，工具照常可用。
  let mediaCatalog = builtinCatalog();
  let specsPromise;
  async function refreshSpecs(force = false) {
    if (specsPromise) return specsPromise;
    specsPromise = (async () => {
      try {
        mediaCatalog = catalogFromBundle(await loadSpecBundle({ cacheDir: dataDir(), force, signal: abort.signal }));
      } catch (error) {
        mediaCatalog = builtinCatalog(typeof error?.message === 'string' ? error.message : String(error));
      } finally { specsPromise = undefined; }
      reRegisterTools();
      return mediaCatalog;
    })();
    return specsPromise;
  }

  // 工具清单在插件加载时就注册，而"当前可选模型"要等首轮发现之后才知道。
  // 做法：描述支持函数，并在每次刷新后用最新描述重新注册（工具定义会被快照，getter 不够）。
  // 设置页「获取模型」把草稿地址和一次性密钥交给这个回调；命名空间必须是插件实例 id。
  try { ctx.llm?.registerModelDiscovery?.(instanceId(), (request, signal) => discover(request, signal)); }
  catch (error) { ctx.logger?.warn?.('minimax-api: registerModelDiscovery 失败 ' + (error?.message || error)); }
  // 头像菜单里的「模型」页只列出声明过的可配置提供商。空 settingsPath 表示整段插件配置
  // 都属于这一行，所以密钥还没配好时这一行也在。和 Qoder 连接器同一套注册。
  try {
    directory = ctx.llm?.registerConfigurableProviders?.([{
      provider: name, displayName: 'MiniMax', settingsNs: instanceId(), settingsPath: [], declared: false,
    }]);
  } catch (error) { ctx.logger?.warn?.('minimax-api: registerConfigurableProviders 失败 ' + (error?.message || error)); }
  const toolFactories = [];
  const toolDisposers = [];
  function tool(toolName, description, parameters, run) {
    const build = () => {
      const definition = { name: toolName, parameters, output: jsonOutput, async execute(args, exec) { return run(args, exec); } };
      Object.defineProperty(definition, 'description', {
        enumerable: true,
        get: () => (typeof description === 'function' ? description() : description),
      });
      return defineTool(definition);
    };
    toolFactories.push(build);
    toolDisposers.push(ctx.tools.register(build()));
  }
  function reRegisterTools() {
    if (closed) return;
    for (const dispose of toolDisposers.splice(0)) { try { dispose(); } catch { /* 已注销 */ } }
    for (const build of toolFactories) toolDisposers.push(ctx.tools.register(build()));
    // 媒体组件的工具也用这份清单拼描述，由它自己挂在这里重建。
    for (const notify of [...refreshedListeners]) {
      try { notify(); } catch (error) { ctx.logger?.warn?.('minimax-api: 媒体工具重建失败 ' + (error?.message || error)); }
    }
  }
  const runtime = {
    abort, connection, mediaConfig, catalog: () => catalog, lastError: () => lastError,
    refresh, verifyKey, discover, probe, manager, quota,
    // 密钥掩码提示（设置页显示前 8 位 + 后 4 位）：完整密钥不出宿主。
    keyHint: async () => { try { return await resolveKey(); } catch { return ''; } },
    // 媒体工具只看这份清单：模型、各接口的参数约束、官方文档页。
    mediaCatalog: () => mediaCatalog, refreshSpecs,
    // 首轮发现不再阻塞 apply()：需要等清单落定的一方（测试、宿主的准备流程）await 这个 promise。
    ready: null,
  };
  new MinimaxRuntime(ctx, runtime);
  // 侧栏余额组件的服务端接口：/api/minimaxQuota/quota。
  // 密钥只在凭据库里且不过网，所以额度查询必须留在宿主，由网关把结果转发给前端。
  try {
    ctx.provide(QUOTA_NAMESPACE, new MinimaxQuotaService(runtime));
  } catch (error) {
    ctx.logger?.warn?.('minimax-api: 注册额度接口失败 ' + (error?.message || error));
  }
  // 「模型」页卡片里的测试连接：/api/minimaxProbe/test，密钥同样不出宿主。
  try {
    ctx.provide(PROBE_NAMESPACE, new MinimaxProbeService(runtime));
  } catch (error) {
    ctx.logger?.warn?.('minimax-api: 注册连接测试接口失败 ' + (error?.message || error));
  }
  // 设置页「多模态生成」区块的服务端接口：/api/minimaxTasks/list、download、remove、clearInvalid。
  try {
    ctx.provide(TASKS_NAMESPACE, new MinimaxTasksService(runtime));
  } catch (error) {
    ctx.logger?.warn?.('minimax-api: 注册媒体任务接口失败 ' + (error?.message || error));
  }
  // defineTool 会把工具描述快照成字符串，清单变化后媒体工具必须重建，所以这里提供订阅点。
  const refreshedListeners = new Set();
  runtime.onRefreshed = listener => { refreshedListeners.add(listener); return () => { refreshedListeners.delete(listener); }; };

  tool('minimax_models', '获取/刷新 MiniMax 模型清单。models 是对话模型（来自 /v1/models）；media 是媒体模型（来自官方接口规格，标注来源与抓取时间）。生成工具应原样使用返回的模型 ID。refresh=true 强制重拉；verify_key=true 顺带检查密钥。',
  { refresh: { type: 'boolean', description: '强制重新拉取模型清单（默认只在清单为空或已缓存时使用缓存）' },
    verify_key: { type: 'boolean', description: '顺带做密钥自检：报告密钥/地址是否可用，不返回密钥内容' } }, async args => {
    let verify;
    if (args.verify_key) { try { verify = await verifyKey(); } catch (error) { verify = { verified: false, error: error.message }; } }
    if (args.refresh || !catalog.length) { try { await refresh(); } catch {} }
    if (args.refresh || mediaCatalog.source === 'builtin') await refreshSpecs(!!args.refresh);
    const { source, host, fetchedAt, error, models } = mediaCatalog;
    return { models: catalog, error: lastError, media: { source, host, fetchedAt, error, models }, ...(args.verify_key ? { verify } : {}) };
  });

  // 额度查询走官方 www 主机上的 /v1/token_plan/remains，只有订阅 Key 能用。
  tool('minimax_quota', '查询 M Plan 额度余量与重置时间。只有订阅 Key 能查；返回 interval5h、weekly 与可选的 models[]。视频只受周窗口限制，其余受两个窗口限制。',
  {}, async () => quota());


  // 生图、视频、语音、音乐与语音转写由组件 dsh-minimax-media 注册，当前聊天模型不必是 MiniMax。  // 覆盖项（图片支持/上下文/最大输出）在每次刷新时由 readCatalog 应用，
  // 因此改完设置只需像连接字段一样重新发现一次。
  ctx.on('loader/volatile-update', () => {
    registration?.(); registration = undefined; catalog = [];
    void (async () => { if (refreshPromise) await refreshPromise.catch(() => {}); if (!closed) await refresh(); })().catch(() => {});
  });
  ctx.on('dispose', () => {
    closed = true; abort.abort(); registration?.(); directory?.();
    clearInterval(autoCleanTimer);
    for (const dispose of toolDisposers.splice(0)) { try { dispose(); } catch { /* 已注销 */ } }
  });
  // A missing credential must not prevent installation or settings repair.
  // Activation stays non-blocking: the first discovery and its tool re-registration settle in the background.
  runtime.ready = Promise.all([refresh().catch(() => {}), refreshSpecs().catch(() => {})]);
}