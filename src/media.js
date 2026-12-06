import { mkdir, readdir, readFile, writeFile, rename, open, rm, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { withFileLock } from './lock.js';
import {
  createImageH3, createImageLegacy, createVideoTask, queryVideoV1, queryVideoV2, retrieveFile,
  synthesizeSpeech, generateMusic, transcribeAudio, listVoices, createSpeechAsync, querySpeechAsync,
  requestJson, normalizeApiRoot, MiniMaxError,
  ASR_MAX_BYTES,
} from './minimax-api.js';
import { findOperation, validateBody, builtinCatalog } from './specs.js';

const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const now = () => new Date().toISOString();
const mimeTypes = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav',
  'audio/flac': '.flac', 'audio/L16': '.pcm', 'audio/basic': '.ulaw', 'audio/ogg': '.ogg',
};
// 重启后只认这些后缀，避免历史记录指向任意路径。
const FILE_PATTERN = /^result-\d+\.(png|jpg|gif|webp|mp4|mp3|wav|flac|pcm|ulaw|ogg)$/;
const INLINE_LIMIT = 8 * 1024 * 1024;
// 各接口的输入上限（接口级，不是模型级）；模型级差异由官方规格校验与上游负责。
const IMAGE_PROMPT_MAX = 32000;
const VIDEO_PROMPT_MAX = 2000;
const VIDEO_PROMPT_MAX_V2 = 7000;
const SPEECH_TEXT_MAX = 10000;
// 异步长文本语音接口单次上限 100,000 字符（同步接口是 10,000）。
const SPEECH_ASYNC_TEXT_MAX = 100000;
const MUSIC_PROMPT_MAX = 2000;
const MUSIC_LYRICS_MAX = 3500;
const IMAGE_COUNT_MAX = 10;
// 媒体接口在官方规格里的路径；工具按模型路由到其中之一。
const OP = {
  imageGenerate: 'POST /v1/images/generations',
  imageEdit: 'POST /v1/images/edits',
  imageLegacy: 'POST /v1/image_generation',
  videoV2: 'POST /v2/video_generation',
  videoV1: 'POST /v1/video_generation',
  speech: 'POST /v1/t2a_v2',
  speechAsync: 'POST /v1/t2a_async_v2',
  transcribe: 'POST /v1/speech_to_text',
  voices: 'POST /v1/get_voice',
  music: 'POST /v1/music_generation',
};
// 上游结果地址的有效期（从拿到地址起算）：图片 24 小时、v1 视频 1 小时、异步语音 9 小时。
// 远端任务（视频、异步长语音）的可查询窗口：H3 官方写明任务记录只保留 7 天；v1 视频与异步语音
// 官方没有写窗口，按同一窗口保守处理 —— 到期还没取回就按「任务过期」处理，不再查询。
const URL_TTL_MS = { image: 24 * 60 * 60 * 1000, videoV1: 60 * 60 * 1000, speech: 9 * 60 * 60 * 1000 };
const QUERY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
// 由插件组装进请求体的工具参数：请求体里出现这些结构时，对应的工具参数算作已使用。
const CONSUMED_ARGS = {
  style: ['style_type', 'style_weight'],
  extra: ['prompt_expansion_mode'],
  images: ['image_url', 'image_urls', 'source_task_id'],
  subject_reference: ['image_url', 'image_urls', 'source_task_id'],
  content: ['prompt', 'image_url', 'source_task_id', 'last_frame_image', 'reference_images', 'reference_videos', 'reference_audio'],
  voice_setting: ['voice_id', 'speed', 'vol', 'pitch', 'emotion'],
  audio_setting: ['format', 'sample_rate', 'bitrate', 'channel'],
};
// 参考图与首帧图的大小上限（官方文档：旧版人像参考 <10MB，v1 首帧 <20MB，v2 首帧 ≤30MB）。
const SUBJECT_MAX_BYTES = 10 * 1024 * 1024;
const FIRST_FRAME_MAX_BYTES_V1 = 20 * 1024 * 1024;
const FIRST_FRAME_MAX_BYTES_V2 = 30 * 1024 * 1024;

function sniff(bytes) {
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.subarray(0,3).toString() === 'GIF') return 'image/gif';
  if (bytes.subarray(0,4).toString() === 'RIFF') return bytes.subarray(8,12).toString() === 'WEBP' ? 'image/webp' : bytes.subarray(8,12).toString() === 'WAVE' ? 'audio/wav' : undefined;
  if (bytes.subarray(4,8).toString() === 'ftyp') return 'video/mp4';
  if (bytes.subarray(0,3).toString() === 'ID3' || bytes[0] === 255 && (bytes[1] & 224) === 224) return 'audio/mpeg';
  if (bytes.subarray(0,4).toString() === 'fLaC') return 'audio/flac';
}
const family = mime => String(mime || '').split('/')[0];
// 没有接入官方规格时的内置清单（插件运行时由 index.js 换成实时清单）。
const BUILTIN_CATALOG = builtinCatalog();
// data URL 的近似字节数：base64 每 4 个字符还原 3 个字节。
const dataUrlBytes = url => Math.floor((url.slice(url.indexOf(',') + 1).length * 3) / 4);

async function bounded(response, limit, signal) {
  if (Number(response.headers.get('content-length')) > limit) { await response.body?.cancel(); throw new Error('响应超过大小限制'); }
  const parts = []; let count = 0;
  const reader = response.body?.getReader();
  if (!reader) throw new Error('响应没有内容');
  try { for (;;) { signal?.throwIfAborted(); const { done, value } = await reader.read(); if (done) break; count += value.length; if (count > limit) throw new Error('响应超过大小限制'); parts.push(value); } }
  finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  return Buffer.concat(parts, count);
}
function sleep(ms, signal) {
  return new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolvePromise(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(signal.reason instanceof Error ? signal.reason : new Error('已取消')); };
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
function requireText(value, label, max) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(label + '不能为空');
  if (value.length > max) throw new Error(label + '不能超过 ' + max + ' 个字符');
  return value.trim();
}

// 任务记录里保存的提示词与参数：提示词截断，data URL 只留长度，避免任务文件被内嵌图片撑大。
const PROMPT_RECORD_MAX = 2000;
function summarizeValue(value) {
  if (typeof value === 'string') return value.startsWith('data:') ? 'data URL（' + value.length + ' 字符）' : value.slice(0, 500);
  if (Array.isArray(value)) return value.slice(0, 20).map(summarizeValue);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = summarizeValue(item);
    return out;
  }
  return value;
}
function recordContext(args, context) {
  const prompt = typeof args?.prompt === 'string' ? args.prompt : typeof args?.text === 'string' ? args.text : '';
  const params = {};
  for (const [key, value] of Object.entries(args || {})) if (key !== 'prompt' && key !== 'text') params[key] = summarizeValue(value);
  return {
    ...(typeof context?.workspace === 'string' && context.workspace ? { workspace: context.workspace } : {}),
    ...(prompt ? { prompt: prompt.slice(0, PROMPT_RECORD_MAX) } : {}),
    ...(Object.keys(params).length ? { params } : {}),
  };
}

export class MediaManager {
  constructor({ apiRoot, baseURL, resolveKey, dataDir, fetchImpl = fetch, timeoutMs = 60000, maxDownloadBytes = 268435456, watchDelayMs = 2000, getCatalog = () => BUILTIN_CATALOG }) {
    // apiRoot 是 MiniMax 主机根（https://api.minimax.io），媒体路径自己带 /v1、/v2。
    this.apiRoot = normalizeApiRoot(apiRoot || baseURL);
    this.resolveKey = resolveKey; this.root = resolve(dataDir, 'tasks');
    // 官方接口规格清单（见 specs.js）：模型路由与请求体校验都靠它。
    this.getCatalog = getCatalog;
    this.fetch = fetchImpl; this.timeoutMs = timeoutMs; this.maxBytes = maxDownloadBytes; this.watchDelayMs = watchDelayMs;
    this.tasks = new Map(); this.held = new Set(); this.watchers = new Set();
  }
  async init() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await withFileLock(join(this.root, '.init.lock'), async () => {
      for (const entry of await readdir(this.root, { withFileTypes: true })) {
        if (!entry.isDirectory() || !ID.test(entry.name)) continue;
        try {
          const raw = await readFile(join(this.root, entry.name, 'task.json'), 'utf8');
          if (raw.length > 48 * 1024 * 1024) continue;
          const task = JSON.parse(raw);
          if (task.id !== entry.name || typeof task.owner !== 'string' || !['image','video','speech','music'].includes(task.kind)) continue;
          if (!Array.isArray(task.files) || !Array.isArray(task.sources)) continue;
          // Records never authorize arbitrary saved paths after restart.
          task.files = task.files.filter(f => typeof f.name === 'string' && FILE_PATTERN.test(f.name));
          if (task.status === 'submitting') { task.status = 'submission-unknown'; task.error = '上次提交中断，结果未知，请勿自动重新生成'; }
          if (task.status === 'downloading') { task.status = 'download-failed'; task.error = '保存中断，可重试下载已有结果'; }
          this.tasks.set(task.id, task); await this.persist(task);
        } catch { /* Corrupt records are not adopted into another session. */ }
      }
    });
    await this.sweepTempFiles().catch(() => 0);
    return this;
  }
  /** 清掉崩溃遗留的临时文件（.part / .tmp）：只动超过一天没人用的，不碰任何成果。 */
  async sweepTempFiles(now = Date.now()) {
    const limit = now - 24 * 60 * 60 * 1000;
    let removed = 0;
    for (const entry of await readdir(this.root, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory()) continue;
      for (const name of await readdir(join(this.root, entry.name)).catch(() => [])) {
        if (!/\.(part|tmp)$/.test(name)) continue;
        const path = join(this.root, entry.name, name);
        const info = await stat(path).catch(() => null);
        if (!info || info.mtimeMs > limit) continue;
        if (await rm(path, { force: true }).then(() => true, () => false)) removed++;
      }
    }
    return removed;
  }
  directory(task) { return join(this.root, task.id); }
  async withTaskLock(id, operation) {
    if (this.held.has(id)) return operation();
    return withFileLock(join(this.root, id + '.lock'), async () => {
      this.held.add(id);
      try { return await operation(); }
      finally { this.held.delete(id); }
    });
  }
  async persist(task) {
    return this.withTaskLock(task.id, async () => {
      task.updatedAt = now(); await mkdir(this.directory(task), { recursive: true, mode: 0o700 });
      const file = join(this.directory(task), 'task.json'); const temp = file + '.' + randomUUID() + '.tmp';
      await writeFile(temp, JSON.stringify(task), { mode: 0o600 }); await rename(temp, file);
    });
  }
  /** 没保存到本地、且已过有效期：结果无法再取回。派生状态，不改已存的记录。 */
  isExpired(task) {
    return task.status !== 'saved' && task.status !== 'failed' && task.status !== 'submission-unknown'
      && !!task.expiresAt && Date.parse(task.expiresAt) <= Date.now();
  }
  public(task) {
    const { id, owner, kind, model, status, remoteId, fileId, progress, error, createdAt, updatedAt, expiresAt, workspace, prompt, params, upstreamStatus } = task;
    const expired = this.isExpired(task);
    return { id, owner, kind, model, status: expired ? 'expired' : status, ...(expired ? { rawStatus: status } : {}), ...(remoteId ? { remoteId } : {}), ...(fileId ? { fileId } : {}),
      ...(Number.isFinite(progress) ? { progress } : {}), ...(error ? { error } : {}), ...(expiresAt ? { expiresAt } : {}),
      ...(typeof upstreamStatus === 'string' && upstreamStatus ? { upstreamStatus } : {}),
      ...(typeof workspace === 'string' && workspace ? { workspace } : {}),
      ...(typeof prompt === 'string' && prompt ? { prompt } : {}),
      ...(params && typeof params === 'object' && !Array.isArray(params) ? { params } : {}),
      createdAt, updatedAt,
      files: task.files.map(f => ({ path: join(this.directory(task), f.name), mime: f.mime, size: f.size })) };
  }
  /** 记录上游结果地址的失效时间。 */
  expireIn(task, ms) { task.expiresAt = new Date(Date.now() + ms).toISOString(); }
  /** 上游原始下载地址（可能带签名、会过期）：只给设置页的记录详情看，不进工具结果。 */
  downloadUrls(task) {
    return (Array.isArray(task?.sources) ? task.sources : []).map(source => source?.url).filter(url => typeof url === 'string' && url);
  }
  /** 已保存的任务在有效期内可以重新下载：远端任务重新查一次拿新地址，同步结果沿用已存的上游地址。 */
  canRedownload(task) {
    if (task.status !== 'saved') return false;
    if (task.expiresAt && Date.parse(task.expiresAt) <= Date.now()) return false;
    return !!task.remoteId || (Array.isArray(task.sources) && task.sources.some(source => source?.url));
  }
  /** 还能从上游取回结果：远端任务还在生成、已有地址但下载失败，或已保存且仍在有效期内（重新下载）。已过期的不能。 */
  canDownload(task) {
    if (this.isExpired(task)) return false;
    return (task.status === 'generating' && !!task.remoteId) || task.status === 'download-failed' || this.canRedownload(task);
  }
  /** 失效记录：上游已失败、提交结果未知，或结果地址已过期且尚未保存。下载失败但还没过期的可继续下载，不算失效。 */
  canDelete(task, now = Date.now()) {
    if (task.status === 'failed' || task.status === 'submission-unknown') return true;
    return task.status !== 'saved' && !!task.expiresAt && Date.parse(task.expiresAt) <= now;
  }
  /** 全部任务（设置页用），按创建时间倒序。 */
  listAll() { return [...this.tasks.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(task => this.public(task)); }
  /** 不按会话过滤，直接对一条任务取回结果；已保存的任务重新下载一次。 */
  async fetchAny(id, signal) {
    const task = this.tasks.get(id);
    if (!task) throw new Error('任务不存在');
    if (task.status === 'saved') return this.redownload(id, task.owner, signal);
    return task.status === 'download-failed' ? this.retryDownload(id, task.owner, signal) : this.poll(id, task.owner, signal);
  }
  /** 删除一条记录及其本地文件。失效记录可直接删；已保存的记录要显式 force（会删掉已保存的文件）。 */
  async remove(id, { force = false } = {}) {
    const task = this.tasks.get(id);
    if (!task || !ID.test(id)) throw new Error('任务不存在');
    if (!force && !this.canDelete(task)) throw new Error('只有失效记录可以直接删除；已保存的记录请确认后删除');
    this.tasks.delete(id);
    await rm(this.directory(task), { recursive: true, force: true });
    if (!this.held.has(id)) await rm(join(this.root, id + '.lock'), { force: true });
    return this.public(task);
  }
  /** 清理全部失效记录，返回删除条数。 */
  async clearInvalid() {
    const ids = [...this.tasks.values()].filter(task => this.canDelete(task)).map(task => task.id);
    for (const id of ids) await this.remove(id);
    return ids.length;
  }
  /** 一条已保存记录占用的字节数。 */
  savedBytes(task) {
    return task.files.reduce((sum, file) => sum + (Number.isFinite(file.size) ? file.size : 0), 0);
  }
  /** 删除 N 天前创建的已保存记录（连同文件），返回条数与释放的字节数。 */
  async removeSavedBefore(days, now = Date.now()) {
    const limit = now - days * 24 * 60 * 60 * 1000;
    const targets = [...this.tasks.values()].filter(task => task.status === 'saved' && Date.parse(task.createdAt) < limit);
    let bytes = 0;
    for (const task of targets) { bytes += this.savedBytes(task); await this.remove(task.id, { force: true }); }
    return { removed: targets.length, bytes };
  }
  /** 批量重试下载失败的记录：只重试下载，不会重新生成；已过期的跳过。逐条进行，不并发。 */
  async retryAllFailed(signal) {
    const targets = [...this.tasks.values()].filter(task => task.status === 'download-failed' && !this.isExpired(task));
    let saved = 0;
    const failures = [];
    for (const task of targets) {
      try {
        const next = await this.retryDownload(task.id, task.owner, signal);
        if (next.status === 'saved') saved++;
        else failures.push({ id: task.id, error: next.error || '' });
      } catch (error) {
        failures.push({ id: task.id, error: error?.message || String(error) });
      }
    }
    return { retried: targets.length, saved, failed: failures.length };
  }
  /** 删除 N 天前创建的失效记录（自动清理用），返回删除条数。 */
  async clearInvalidOlderThan(days, now = Date.now()) {
    const limit = now - days * 24 * 60 * 60 * 1000;
    const ids = [...this.tasks.values()].filter(task => this.canDelete(task, now) && Date.parse(task.createdAt) < limit).map(task => task.id);
    for (const id of ids) await this.remove(id);
    return ids.length;
  }
  lookup(id, owner) {
    const task = this.tasks.get(id);
    if (!ID.test(id) || !task || task.owner !== owner) throw new Error('任务不存在或不属于当前会话');
    return task;
  }
  get(id, owner) { return this.public(this.lookup(id, owner)); }

  // ── 规格层：模型路由与请求校验 ──────────────────────────────────────────
  operation(id) { return findOperation(this.getCatalog?.(), id); }
  specDocs(operation) {
    const catalog = this.getCatalog?.();
    if (!catalog?.specs) return [];
    return (operation.specs || [operation.spec]).map(name => catalog.specs[name]).filter(Boolean);
  }
  /** 在若干接口里找到支持该模型的接口；没传模型时只有唯一可选模型才放行。 */
  route(args, ids, label) {
    const wanted = typeof args.model === 'string' ? args.model.trim() : '';
    const operations = ids.map(id => this.operation(id)).filter(Boolean);
    const models = [...new Set(operations.flatMap(operation => operation.models))];
    const hint = models.join('、') || '（清单为空，先调用 minimax_models 刷新）';
    if (!wanted) {
      const only = models.length === 1 ? operations.find(operation => operation.models.includes(models[0])) : null;
      if (!only) throw new Error('请指定' + label + '模型（model），可用：' + hint);
      return { model: models[0], operation: only };
    }
    const operation = operations.find(item => item.models.includes(wanted));
    if (!operation) throw new Error('模型 ' + wanted + ' 不在' + label + '可用清单里，可用：' + hint);
    return { model: wanted, operation };
  }
  /** 请求体实际用到的工具参数名：顶层键、嵌套对象键，以及由插件组装进去的键。 */
  consumedArgs(body) {
    const used = new Set(Object.keys(body));
    for (const [key, value] of Object.entries(body)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) for (const nested of Object.keys(value)) used.add(nested);
      for (const nested of CONSUMED_ARGS[key] || []) used.add(nested);
    }
    return used;
  }
  /** 按官方规格校验请求体；给了工具参数时，还要确认没有哪个参数被所选接口悄悄丢掉。 */
  check(operation, body, args, ignored = []) {
    const errors = validateBody(operation, this.specDocs(operation), body);
    if (errors.length) throw new Error('请求参数不符合官方接口规格：' + errors.join('；'));
    if (!args) return;
    const used = this.consumedArgs(body);
    const unused = Object.keys(args).filter(key => key !== 'model' && !used.has(key) && !ignored.includes(key));
    if (unused.length) throw new Error('参数 ' + unused.join('、') + ' 不被模型 ' + body.model + ' 所在的接口 ' + operation.id + ' 接受');
  }
  list(owner) { return [...this.tasks.values()].filter(t => t.owner === owner).sort((a,b) => b.createdAt.localeCompare(a.createdAt)).map(t => this.public(t)); }
  async locked(id, operation) {
    return this.withTaskLock(id, operation);
  }
  signal(signal) { return AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(this.timeoutMs)]); }
  client(apiKey, signal) {
    return { apiRoot: this.apiRoot, apiKey, fetchImpl: this.fetch, signal };
  }
  validateURL(value) {
    const url = new URL(value); const base = new URL(this.apiRoot);
    if (url.username || url.password || url.hash) throw new Error('无效媒体链接');
    const local = ['127.0.0.1','localhost','[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local && url.origin === base.origin)) throw new Error('媒体链接必须使用 HTTPS');
    if (local && url.origin !== base.origin) throw new Error('拒绝跨服务本机媒体链接');
    return url;
  }
  async download(url, signal) {
    let current = this.validateURL(url);
    for (let n = 0; n <= 5; n++) {
      // Intentionally no API Authorization or cookies, even on same-origin URLs.
      const response = await this.fetch(current, { redirect: 'manual', signal, credentials: 'omit' });
      if ([301,302,303,307,308].includes(response.status)) {
        const location = response.headers.get('location'); await response.body?.cancel();
        if (!location || n === 5) throw new Error('媒体重定向失败');
        current = this.validateURL(new URL(location, current).href); continue;
      }
      if (!response.ok) throw await this.downloadFailure(response);
      return { bytes: await bounded(response, this.maxBytes, signal), declared: response.headers.get('content-type')?.split(';')[0] };
    }
  }
  /**
   * 下载失败时读一小段响应体：识别上游的「地址已过期」（对象存储返回 403 + XML，
   * 例如 AccessDenied / Request has expired），并把上游的原因带进错误消息。
   */
  async downloadFailure(response) {
    let text = '';
    try { text = (await response.text()).slice(0, 4000); } catch { text = ''; }
    const pick = pattern => pattern.exec(text)?.[1]?.trim() || '';
    const code = pick(/<Code>([^<]{1,80})<\/Code>/i) || pick(/"code"\s*:\s*"([^"]{1,80})"/i);
    const message = pick(/<Message>([^<]{1,200})<\/Message>/i) || pick(/"message"\s*:\s*"([^"]{1,200})"/i);
    const expired = /expired/i.test(code + ' ' + message);
    const detail = [code, message].filter(Boolean).join(': ');
    const error = new Error((expired ? '上游地址已过期' : '媒体下载失败') + '（HTTP ' + response.status + (detail ? '，' + detail : '') + '）');
    error.expired = expired;
    return error;
  }
  async inlineFile(task, mimePrefix) {
    if (task.status !== 'saved' || !task.files.length) throw new Error('只能引用已保存的媒体任务');
    const file = task.files[0];
    if (!file.mime?.startsWith(mimePrefix)) throw new Error('引用的任务不是所需的媒体类型');
    const bytes = await readFile(join(this.directory(task), file.name));
    if (!bytes.length || bytes.length > INLINE_LIMIT) throw new Error('本地文件超过 8MB，请改用 HTTPS 地址');
    return 'data:' + file.mime + ';base64,' + bytes.toString('base64');
  }
  // 参考图 / 首尾帧：公网地址、data URL 或已保存图片任务。
  async imageReferences(args, owner, { max = 5, maxBytes = SUBJECT_MAX_BYTES, label = '参考图' } = {}) {
    const urls = [];
    const push = value => {
      if (typeof value !== 'string' || !value.trim()) return;
      const url = value.trim();
      if (url.startsWith('data:image/')) {
        if (url.length > INLINE_LIMIT * 2) throw new Error(label + '过大');
        if (dataUrlBytes(url) > maxBytes) throw new Error(label + '不能超过 ' + Math.round(maxBytes / 1024 / 1024) + 'MB');
        urls.push(url); return;
      }
      this.validateURL(url); urls.push(url);
    };
    if (typeof args.image_url === 'string') push(args.image_url);
    if (Array.isArray(args.image_urls)) { if (args.image_urls.length > max) throw new Error(label + '最多 ' + max + ' 张'); for (const item of args.image_urls) push(item); }
    if (typeof args.source_task_id === 'string' && args.source_task_id) urls.push(await this.inlineFile(this.lookup(args.source_task_id, owner), 'image/'));
    if (urls.length < 1 || urls.length > max) throw new Error('需要 1 到 ' + max + ' 张' + label + '（image_url、image_urls 或已保存图片任务）');
    return urls;
  }
  // 视频首帧：只接受一张。
  async firstFrame(args, owner, maxBytes) {
    const hasUrl = typeof args.image_url === 'string' && args.image_url.trim();
    const hasTask = typeof args.source_task_id === 'string' && args.source_task_id;
    if (!hasUrl && !hasTask) return undefined;
    const [frame] = await this.imageReferences({ image_url: args.image_url, source_task_id: args.source_task_id }, owner, { max: 1, maxBytes, label: '首帧图片' });
    return frame;
  }
  async saveResults(task, signal, { replace = false } = {}) {
    // 重新下载：先把旧文件清单留作兜底，全部重新写入；失败时恢复旧清单，任务仍是「已保存」。
    const previous = replace ? task.files : null;
    if (replace) task.files = [];
    task.status = 'downloading'; delete task.error; await this.persist(task);
    try {
      if (!task.sources.length) throw new Error('没有可保存的结果');
      for (let i = task.files.length; i < task.sources.length; i++) {
        signal?.throwIfAborted(); const source = task.sources[i];
        let bytes, declared;
        if (source.b64) { if (!/^[A-Za-z0-9+/]*={0,2}$/.test(source.b64)) throw new Error('无效图片编码'); bytes = Buffer.from(source.b64, 'base64'); }
        else if (source.raw) { bytes = Buffer.from(source.raw, 'base64'); }
        else ({ bytes, declared } = await this.download(source.url, signal));
        if (!bytes.length || bytes.length > this.maxBytes) throw new Error('结果大小无效');
        const sniffed = sniff(bytes);
        // raw 是已经解码好的音频，声明的格式就是权威；其余仍按文件头判定。
        const mime = source.mime || sniffed;
        if (!mime || !mimeTypes[mime]) throw new Error('结果不是期望的媒体文件');
        if (sniffed && family(sniffed) !== family(mime)) throw new Error('结果不是期望的媒体文件');
        const prefix = task.kind === 'image' ? 'image/' : task.kind === 'video' ? 'video/' : 'audio/';
        if (!mime.startsWith(prefix) || declared?.includes('text/html')) throw new Error('结果不是期望的媒体文件');
        const name = 'result-' + (i+1) + mimeTypes[mime]; const path = join(this.directory(task), name); const partial = path + '.part';
        const handle = await open(partial, 'w', 0o600);
        try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
        await rename(partial, path); task.files.push({ name, mime, size: bytes.length });
        await this.persist(task);
      }
      task.status = 'saved'; delete task.error;
      // Inline media no longer needs a duplicate payload once safely saved.
      task.sources = task.sources.map(s => s.url ? { url: s.url } : {});
      // 重新下载后清掉扩展名变了的旧文件，避免目录里留下无主文件。
      if (replace) for (const old of previous) if (!task.files.some(f => f.name === old.name)) await rm(join(this.directory(task), old.name), { force: true });
    } catch (error) {
      // 上游明确说地址已过期：把有效期记成现在，任务随即变成「任务过期」，不再提供下载。
      const expired = error?.expired === true;
      if (expired) task.expiresAt = new Date().toISOString();
      if (replace) {
        for (const fresh of task.files) if (!previous.some(f => f.name === fresh.name)) await rm(join(this.directory(task), fresh.name), { force: true });
        task.files = previous; task.status = 'saved';
        task.error = expired ? '上游地址已过期，不能再下载；原有文件仍在' : '重新下载失败，原有文件仍在；稍后可以再试';
      } else {
        task.status = 'download-failed';
        task.error = expired ? '上游地址已过期，无法再下载；不会重新生成' : '结果保存失败（' + (error?.message || '网络、格式或文件系统限制') + '），可重试下载；不会重新生成';
      }
    }
    await this.persist(task); return this.public(task);
  }
  // 所有生成类请求的公共骨架：先落任务，再提交，失败时保留结果已知的任务记录。
  // context 由调用方补充记录信息（目前是创建时的工作区目录）。
  async create(kind, args, owner, signal, run, context) {
    if (typeof owner !== 'string' || !owner) throw new Error('缺少任务归属');
    const model = typeof args?.model === 'string' ? args.model.trim() : '';
    if (!model) throw new Error('缺少模型 ID');
    signal?.throwIfAborted();
    // Resolve missing credentials before creating a potentially ambiguous task.
    const apiKey = await this.resolveKey();
    const task = { id: randomUUID(), owner, kind, model, status: 'submitting', files: [], sources: [], createdAt: now(), updatedAt: now(), ...recordContext(args, context) };
    this.tasks.set(task.id, task); await this.persist(task);
    return this.locked(task.id, async () => {
      const active = this.signal(signal); let accepted = false;
      try {
        const outcome = await run(this.client(apiKey, active), args, task);
        accepted = true;
        if (outcome?.taskId) {
          task.remoteId = outcome.taskId; task.status = 'generating';
          if (outcome.apiVersion) task.apiVersion = outcome.apiVersion;
          // 远端任务的可查询窗口从创建时算起：过了这个时间就再也查不到，按过期处理。
          task.expiresAt = new Date(Date.parse(task.createdAt) + QUERY_WINDOW_MS).toISOString();
          await this.persist(task);
          const published = this.public(task);
          queueMicrotask(() => this.ensureWatch(task.id));
          return published;
        }
        task.sources = outcome?.sources || [];
        if (task.sources.some(source => source.url)) this.expireIn(task, URL_TTL_MS.image);
        return await this.saveResults(task, active);
      } catch (error) {
        // 拿到过 HTTP 响应说明上游已经知道这次请求，按失败处理；传输层异常结果未知。
        const upstream = error instanceof MiniMaxError;
        task.status = upstream ? 'failed' : 'submission-unknown';
        task.error = upstream ? error.message
          : accepted ? '上游已接受请求，但未取得完整结果，请勿自动重复生成'
          : '提交结果未知，请检查上游记录，不要自动重新生成';
        await this.persist(task); return this.public(task);
      }
    });
  }
  // H3-Image 文生图 / 编辑：size 与 aspect_ratio + area 二选一。
  h3ImageBody(args, model, prompt, images) {
    if (args.size && (args.aspect_ratio || args.area)) throw new Error('size 与 aspect_ratio / area 只能选一种');
    const body = { model, prompt, response_format: 'url' };
    if (images) body.images = images.map(url => ({ image_url: url }));
    if (args.size) body.size = args.size;
    if (args.aspect_ratio) body.aspect_ratio = args.aspect_ratio;
    if (args.area) body.area = args.area;
    if (Number.isInteger(args.n)) body.n = args.n;
    if (args.output_format) body.output_format = args.output_format;
    if (typeof args.disable_prompt_enhanced === 'boolean') body.disable_prompt_enhanced = args.disable_prompt_enhanced;
    if (typeof args.aigc_watermark === 'boolean') body.aigc_watermark = args.aigc_watermark;
    return body;
  }
  // image-01 系列：宽高比、宽高、画风与人像主体参考。
  legacyImageBody(args, model, prompt, references) {
    const body = { model, prompt, response_format: 'url' };
    if (args.aspect_ratio) body.aspect_ratio = args.aspect_ratio;
    const hasWidth = args.width !== undefined && args.width !== null;
    const hasHeight = args.height !== undefined && args.height !== null;
    if (hasWidth !== hasHeight) throw new Error('width 与 height 必须成对设置');
    // 官方文档说宽高与宽高比同时给出时以宽高比为准；这里反过来：给了宽高就不下发 aspect_ratio。
    if (hasWidth) { body.width = args.width; body.height = args.height; delete body.aspect_ratio; }
    if (Number.isInteger(args.n)) body.n = args.n;
    if (Number.isInteger(args.seed)) body.seed = args.seed;
    if (typeof args.prompt_optimizer === 'boolean') body.prompt_optimizer = args.prompt_optimizer;
    if (typeof args.aigc_watermark === 'boolean') body.aigc_watermark = args.aigc_watermark;
    if (references) body.subject_reference = references.map(url => ({ type: 'character', image_file: url }));
    if (args.style_type) body.style = { style_type: args.style_type, ...(Number.isFinite(args.style_weight) ? { style_weight: args.style_weight } : {}) };
    return body;
  }
  imageCount(args) {
    const n = args.n ?? 1;
    if (!Number.isInteger(n) || n < 1 || n > IMAGE_COUNT_MAX) throw new Error('图片数量必须为 1 到 ' + IMAGE_COUNT_MAX);
    return n;
  }
  imageRequest(h3, client, path, body) {
    return h3 ? createImageH3({ ...client, path, body }) : createImageLegacy({ ...client, path, body });
  }
  async image(args, owner, signal, context) {
    const prompt = requireText(args.prompt, '图片描述', IMAGE_PROMPT_MAX);
    const { model, operation } = this.route(args, [OP.imageGenerate, OP.imageLegacy], '图片');
    const n = this.imageCount(args);
    const h3 = operation.path === '/v1/images/generations';
    const body = h3 ? this.h3ImageBody(args, model, prompt) : this.legacyImageBody(args, model, prompt);
    // 旧接口给了宽高就按宽高下发，宽高比此时是有意忽略的。
    this.check(operation, body, args, body.width !== undefined && args.aspect_ratio ? ['aspect_ratio'] : []);
    return this.create('image', { ...args, model, n }, owner, signal, async (client) => {
      const result = await this.imageRequest(h3, client, operation.path, body);
      return { sources: result.images.map(image => image.url ? { url: image.url } : { b64: image.base64 }) };
    }, context);
  }
  async editImage(args, owner, signal, context) {
    const prompt = requireText(args.prompt, '图片描述', IMAGE_PROMPT_MAX);
    const { model, operation } = this.route(args, [OP.imageEdit, OP.imageLegacy], '图片编辑');
    const n = this.imageCount(args);
    const h3 = operation.path === '/v1/images/edits';
    const references = await this.imageReferences(args, owner, h3 ? { max: 16, maxBytes: FIRST_FRAME_MAX_BYTES_V2 } : { max: 5 });
    const body = h3 ? this.h3ImageBody(args, model, prompt, references) : this.legacyImageBody(args, model, prompt, references);
    this.check(operation, body, args, body.width !== undefined && args.aspect_ratio ? ['aspect_ratio'] : []);
    return this.create('image', { ...args, model, n }, owner, signal, async (client) => {
      const result = await this.imageRequest(h3, client, operation.path, body);
      return { sources: result.images.map(image => image.url ? { url: image.url } : { b64: image.base64 }) };
    }, context);
  }
  // v2（H3 系）：多模态 content 数组。文生必须给具体画幅；带首尾帧时画幅由图片决定，恒为 adaptive。
  async videoV2Body(args, model, owner) {
    const prompt = requireText(args.prompt, '视频描述', VIDEO_PROMPT_MAX_V2);
    const content = [{ type: 'text', text: prompt }];
    const frame = await this.firstFrame(args, owner, FIRST_FRAME_MAX_BYTES_V2);
    if (frame) content.push({ type: 'image_url', image_url: { url: frame }, role: 'first_frame' });
    if (typeof args.last_frame_image === 'string' && args.last_frame_image.trim()) {
      if (!frame) throw new Error('尾帧图片必须与首帧图片成对使用');
      const [last] = await this.imageReferences({ image_url: args.last_frame_image }, owner, { max: 1, maxBytes: FIRST_FRAME_MAX_BYTES_V2, label: '尾帧图片' });
      content.push({ type: 'image_url', image_url: { url: last }, role: 'last_frame' });
    }
    let references = 0;
    const addReferences = (values, type, role, max, label) => {
      for (const value of Array.isArray(values) ? values : []) {
        if (typeof value !== 'string' || !value.trim()) continue;
        if (references >= 12) throw new Error('参考素材合计最多 12 个');
        if (++references > max) throw new Error(label + '最多 ' + max + ' 个');
        const url = value.trim();
        this.validateURL(url);
        content.push({ type, [type]: { url }, role });
      }
    };
    addReferences(args.reference_images, 'image_url', 'reference_image', 9, '参考图片');
    addReferences(args.reference_videos, 'video_url', 'reference_video', 3, '参考视频');
    addReferences(args.reference_audio, 'audio_url', 'reference_audio', 3, '参考音频');
    const framed = content.some(item => item.role === 'first_frame' || item.role === 'last_frame');
    const ratio = framed ? 'adaptive' : args.ratio || (references ? 'adaptive' : '');
    if (!framed && !references && (!ratio || ratio === 'adaptive')) throw new Error('文生视频必须指定具体画幅（ratio），不能使用 adaptive');
    const duration = args.duration ?? 5;
    if (!Number.isInteger(duration) || duration < 4 || duration > 15) throw new Error('H3 视频时长必须为 4 到 15 秒');
    const body = { model, content, resolution: args.resolution || '768P', duration, ratio };
    if (typeof args.generate_audio === 'boolean') body.generate_audio = args.generate_audio;
    if (args.prompt_expansion_mode) body.extra = { prompt_expansion_mode: args.prompt_expansion_mode };
    if (typeof args.aigc_watermark === 'boolean') body.aigc_watermark = args.aigc_watermark;
    return body;
  }
  // v1（Hailuo 与 01 系）：文生、图生、首尾帧共用一个端点，按字段区分。
  async videoV1Body(args, model, owner) {
    const prompt = requireText(args.prompt, '视频描述', VIDEO_PROMPT_MAX);
    const body = { model, prompt };
    const frame = await this.firstFrame(args, owner, FIRST_FRAME_MAX_BYTES_V1);
    if (frame) body.first_frame_image = frame;
    if (typeof args.last_frame_image === 'string' && args.last_frame_image.trim()) {
      if (!frame) throw new Error('尾帧图片必须与首帧图片成对使用');
      const [last] = await this.imageReferences({ image_url: args.last_frame_image }, owner, { max: 1, maxBytes: FIRST_FRAME_MAX_BYTES_V1, label: '尾帧图片' });
      body.last_frame_image = last;
    }
    const duration = args.duration ?? 6;
    if (![6, 10].includes(duration)) throw new Error('Hailuo 视频时长必须为 6 或 10 秒');
    body.duration = duration;
    if (args.resolution) body.resolution = args.resolution;
    if (typeof args.prompt_optimizer === 'boolean') body.prompt_optimizer = args.prompt_optimizer;
    if (typeof args.aigc_watermark === 'boolean') body.aigc_watermark = args.aigc_watermark;
    return body;
  }
  async video(args, owner, signal, context) {
    const { model, operation } = this.route(args, [OP.videoV2, OP.videoV1], '视频');
    const v2 = operation.path === '/v2/video_generation';
    const body = v2 ? await this.videoV2Body(args, model, owner) : await this.videoV1Body(args, model, owner);
    this.check(operation, body, args);
    return this.create('video', { ...args, model }, owner, signal, async (client, a, task) => {
      const result = await createVideoTask({ ...client, path: operation.path, body });
      task.apiVersion = v2 ? 2 : 1;
      return { taskId: result.taskId, apiVersion: v2 ? 2 : 1 };
    }, context);
  }
  voiceSetting(args) {
    // 上游把 voice_setting.voice_id 当必填：同步接口缺省报 2013 empty field，异步接口报 no voice_id found。
    // 官方规格拉不到时本地规格校验发现不了这一项，所以这里先拦一道，给出能照做的提示。
    const voiceId = typeof args.voice_id === 'string' ? args.voice_id.trim() : '';
    if (!voiceId) throw new Error('语音合成必须指定音色 voice_id；可用 minimax_list_voices 查询可用音色');
    const voice = { voice_id: voiceId };
    if (args.speed !== undefined) voice.speed = args.speed;
    if (args.vol !== undefined) voice.vol = args.vol;
    if (args.pitch !== undefined) voice.pitch = args.pitch;
    if (args.emotion) voice.emotion = args.emotion;
    return voice;
  }
  async speech(args, owner, signal, context) {
    const text = requireText(args.text, '朗读文本', SPEECH_TEXT_MAX);
    const { model, operation } = this.route(args, [OP.speech], '语音');
    const voice_setting = this.voiceSetting(args);
    const audio_setting = { sample_rate: args.sample_rate ?? 32000, bitrate: args.bitrate ?? 128000, format: args.format || 'mp3', channel: args.channel ?? 1 };
    this.check(operation, { model, text, voice_setting, audio_setting, ...(args.language_boost ? { language_boost: args.language_boost } : {}) }, args);
    return this.create('speech', { ...args, model }, owner, signal, async (client) => {
      const result = await synthesizeSpeech({ ...client, model, text, voice_setting, audio_setting, language_boost: args.language_boost });
      return { sources: [{ raw: result.audioBytes.toString('base64'), mime: result.mime }] };
    }, context);
  }
  // 异步长文本语音：创建任务后立刻返回 task_id，后续由 poll 查询并用 file_id 下载。
  async speakLong(args, owner, signal, context) {
    const text = requireText(args.text, '朗读文本', SPEECH_ASYNC_TEXT_MAX);
    const { model, operation } = this.route(args, [OP.speechAsync], '语音');
    const voice_setting = this.voiceSetting(args);
    // 异步接口的音频字段是 audio_sample_rate（同步接口是 sample_rate），channel 默认 2。
    const audio_setting = { audio_sample_rate: args.sample_rate ?? 32000, bitrate: args.bitrate ?? 128000, format: args.format || 'mp3', channel: args.channel ?? 2 };
    this.check(operation, { model, text, voice_setting, audio_setting, ...(args.language_boost ? { language_boost: args.language_boost } : {}) }, args);
    return this.create('speech', { ...args, model }, owner, signal, async (client) => {
      const result = await createSpeechAsync({ ...client, model, text, voice_setting, audio_setting, language_boost: args.language_boost });
      return { taskId: result.taskId };
    }, context);
  }
  // 查询可用音色：不落媒体文件、不建任务。签名与其他方法一致（args, owner, signal），owner 不使用。
  async voices(args, _owner, signal) {
    const active = this.signal(signal);
    const apiKey = await this.resolveKey();
    const voiceType = typeof args?.voice_type === 'string' && args.voice_type.trim() ? args.voice_type.trim() : 'system';
    const voices = await listVoices({ ...this.client(apiKey, active), voiceType });
    const rows = [
      ...voices.system.map(row => ({ ...row, source: 'system' })),
      ...voices.cloning.map(row => ({ ...row, source: 'cloning' })),
      ...voices.generation.map(row => ({ ...row, source: 'generation' })),
    ];
    return { voice_type: voiceType, counts: { system: voices.system.length, cloning: voices.cloning.length, generation: voices.generation.length }, voices: rows };
  }
  async music(args, owner, signal, context) {
    const prompt = requireText(args.prompt, '音乐描述', MUSIC_PROMPT_MAX);
    if (typeof args.lyrics === 'string' && args.lyrics.length > MUSIC_LYRICS_MAX) throw new Error('歌词不能超过 ' + MUSIC_LYRICS_MAX + ' 个字符');
    const { model, operation } = this.route(args, [OP.music], '音乐');
    const body = { model, prompt, output_format: 'hex' };
    if (typeof args.lyrics === 'string' && args.lyrics.trim()) body.lyrics = args.lyrics;
    if (typeof args.is_instrumental === 'boolean') body.is_instrumental = args.is_instrumental;
    if (typeof args.lyrics_optimizer === 'boolean') body.lyrics_optimizer = args.lyrics_optimizer;
    body.audio_setting = { sample_rate: 44100, bitrate: 256000, format: args.format || 'mp3' };
    this.check(operation, body, args);
    return this.create('music', { ...args, model }, owner, signal, async (client) => {
      const result = await generateMusic({ ...client, ...body });
      return { sources: [{ raw: result.audioBytes.toString('base64'), mime: result.mime }] };
    }, context);
  }
  // 语音转文字不产生媒体文件，直接返回文本。
  async transcribe(args, owner, signal) {
    if (typeof owner !== 'string' || !owner) throw new Error('缺少任务归属');
    const { model } = this.route(args, [OP.transcribe], '语音识别');
    const active = this.signal(signal);
    const apiKey = await this.resolveKey();
    const { bytes, filename } = await this.audioSource(args, active);
    return transcribeAudio({
      ...this.client(apiKey, active), model, bytes, filename,
      response_format: args.response_format || 'json', timestamp_level: args.timestamp_level, language: args.language,
    });
  }
  // 通用调用：按官方规格校验后直接请求同步 JSON 接口，不落媒体任务。
  async rawCall(id, body, owner, signal) {
    if (typeof owner !== 'string' || !owner) throw new Error('缺少任务归属');
    const operation = this.operation(id);
    if (!operation) throw new Error('接口不在官方规格清单里：' + id);
    if (operation.method !== 'POST' || operation.multipart || operation.streaming || operation.async) throw new Error('该接口需要专用处理，不能直接调用：' + id);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('body 必须是 JSON 对象');
    this.check(operation, body);
    const apiKey = await this.resolveKey();
    return requestJson({ ...this.client(apiKey, this.signal(signal)), method: 'POST', path: operation.path, body });
  }
  async audioSource(args, signal) {
    if (typeof args.audio_path === 'string' && args.audio_path.trim()) {
      const path = args.audio_path.trim();
      const bytes = await readFile(path);
      if (bytes.length > ASR_MAX_BYTES) throw new Error('转写音频不能超过 50MB');
      return { bytes, filename: path.split(/[\\/]/).pop() || 'audio' };
    }
    if (typeof args.audio_url === 'string' && args.audio_url.trim()) {
      const url = args.audio_url.trim();
      if (url.startsWith('data:audio/')) {
        const comma = url.indexOf(',');
        if (comma < 0) throw new Error('音频 data URL 格式不正确');
        return { bytes: Buffer.from(url.slice(comma + 1), 'base64'), filename: 'audio' };
      }
      const { bytes } = await this.download(url, signal);
      if (bytes.length > ASR_MAX_BYTES) throw new Error('转写音频不能超过 50MB');
      return { bytes, filename: 'audio' };
    }
    throw new Error('需要 audio_path（本地音频文件）或 audio_url（音频地址）');
  }
  async poll(id, owner, signal) {
    const task = this.lookup(id, owner);
    if (this.isExpired(task)) return this.public(task);
    if (!task.remoteId || ['saved', 'failed'].includes(task.status)) return this.public(task);
    return this.locked(id, async () => {
      const active = this.signal(signal);
      try {
        const apiKey = await this.resolveKey();
        const client = this.client(apiKey, active);
        if (task.kind === 'speech') {
          // 异步长文本语音：查询任务 → Success 后取 file_id → 文件接口换下载地址。
          const state = await querySpeechAsync({ ...client, taskId: task.remoteId });
          if (state.raw) task.upstreamStatus = state.raw;
          if (state.status === 'success') {
            const fileId = state.fileId || task.fileId;
            if (!fileId) throw new MiniMaxError('MiniMax 异步语音任务没有返回文件 ID');
            task.fileId = fileId;
            const file = await retrieveFile({ ...client, fileId });
            task.sources = [{ url: file.downloadUrl }];
            this.expireIn(task, URL_TTL_MS.speech);
            return await this.saveResults(task, active);
          }
          if (state.status === 'failed') { task.status = 'failed'; task.error = state.error || '上游异步语音任务失败或已过期'; }
          else { task.status = 'generating'; delete task.error; }
        } else if (task.apiVersion === 2) {
          const state = await queryVideoV2({ ...client, taskId: task.remoteId });
          if (state.raw) task.upstreamStatus = state.raw;
          if (state.status === 'success') {
            if (!state.downloadUrl) throw new MiniMaxError('MiniMax 视频任务没有返回成片地址');
            task.sources = [{ url: state.downloadUrl }];
            return await this.saveResults(task, active);
          }
          if (state.status === 'failed') { task.status = 'failed'; task.error = state.error || '上游视频任务失败'; }
          else { task.status = 'generating'; delete task.error; }
        } else {
          const state = await queryVideoV1({ ...client, taskId: task.remoteId });
          if (state.raw) task.upstreamStatus = state.raw;
          if (state.status === 'success') {
            if (!state.fileId) throw new MiniMaxError('MiniMax 视频任务没有返回文件 ID');
            task.fileId = state.fileId;
            const file = await retrieveFile({ ...client, fileId: state.fileId });
            task.sources = [{ url: file.downloadUrl }];
            this.expireIn(task, URL_TTL_MS.videoV1);
            return await this.saveResults(task, active);
          }
          if (state.status === 'failed') { task.status = 'failed'; task.error = '上游视频任务失败'; }
          else { task.status = 'generating'; delete task.error; }
        }
      } catch (error) {
        task.error = error instanceof MiniMaxError ? ('暂时无法查询：' + error.message) : '暂时无法查询，保留原任务 ID，稍后可以继续查询';
      }
      await this.persist(task); return this.public(task);
    });
  }
  /** 已保存的任务重新下载到插件存储：远端任务重新查一次拿新地址，同步结果沿用已存的上游地址。不会重新生成。 */
  async redownload(id, owner, signal) {
    const task = this.lookup(id, owner);
    if (task.status !== 'saved') return this.poll(id, owner, signal);
    if (task.expiresAt && Date.parse(task.expiresAt) <= Date.now()) throw new Error('上游地址已过期，不能重新下载；不会重新生成');
    return this.locked(id, async () => {
      const active = this.signal(signal);
      const apiKey = await this.resolveKey();
      const client = this.client(apiKey, active);
      if (task.remoteId && task.kind === 'speech') {
        const state = await querySpeechAsync({ ...client, taskId: task.remoteId });
        if (state.status !== 'success') throw new Error('上游暂时没有可重新下载的语音文件');
        const fileId = state.fileId || task.fileId;
        if (!fileId) throw new Error('上游没有返回语音文件 ID');
        const file = await retrieveFile({ ...client, fileId });
        task.sources = [{ url: file.downloadUrl }];
      } else if (task.remoteId && task.apiVersion === 2) {
        const state = await queryVideoV2({ ...client, taskId: task.remoteId });
        if (state.status !== 'success' || !state.downloadUrl) throw new Error('上游暂时没有可重新下载的成片地址');
        task.sources = [{ url: state.downloadUrl }];
      } else if (task.remoteId) {
        const state = await queryVideoV1({ ...client, taskId: task.remoteId });
        if (state.status !== 'success' || !state.fileId) throw new Error('上游暂时没有可重新下载的成片');
        const file = await retrieveFile({ ...client, fileId: state.fileId });
        task.sources = [{ url: file.downloadUrl }];
      } else if (!task.sources.some(source => source.url)) {
        throw new Error('这条记录没有可重新下载的上游地址');
      }
      return this.saveResults(task, active, { replace: true });
    });
  }
  async retryDownload(id, owner, signal) {
    const task = this.lookup(id, owner);
    if (this.isExpired(task)) throw new Error('上游地址已过期，不能再下载；不会重新生成');
    if (task.status === 'saved') return this.redownload(id, owner, signal);
    if (['video', 'speech'].includes(task.kind) && task.remoteId && !task.sources.length) return this.poll(id, owner, signal);
    if (!task.sources.length) throw new Error('该任务没有可恢复的下载结果，不能以重试下载方式重新生成');
    return this.locked(id, () => this.saveResults(task, this.signal(signal)));
  }
  // Background polling is explicit-status compatible: it never resubmits a paid
  // request. The tool card stays a snapshot until something calls poll again.
  startWatchers(signal, onUpdate) {
    this.watchSignal = signal;
    this.onUpdate = onUpdate;
    for (const task of this.tasks.values()) this.ensureWatch(task.id);
  }
  ensureWatch(id) {
    const task = this.tasks.get(id);
    if (!this.onUpdate || !task || this.watchers.has(id)) return;
    // 视频与异步长文本语音都是远端任务，需要在后台轮询。
    if (!['video', 'speech'].includes(task.kind) || !task.remoteId || task.status !== 'generating') return;
    this.watchers.add(id);
    void this.follow(id, task.owner);
  }
  async follow(id, owner) {
    let delayMs = this.watchDelayMs;
    const started = Date.now();
    try {
      while (!this.watchSignal?.aborted && Date.now() - started < 15 * 60 * 1000) {
        await sleep(delayMs, this.watchSignal);
        const task = this.tasks.get(id);
        if (!task || task.owner !== owner || task.status !== 'generating') break;
        const next = await this.poll(id, owner, this.watchSignal);
        try { this.onUpdate(next); } catch { /* A broken listener must not resubmit. */ }
        if (next.status !== 'generating') break;
        delayMs = Math.min(Math.round(delayMs * 1.5), 15000);
      }
    } catch { /* Plugin dispose aborts the wait. */ }
    finally { this.watchers.delete(id); }
  }
}
