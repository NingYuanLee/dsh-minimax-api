import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { MediaManager } from '../src/media.js';
import { buildCatalog } from '../src/specs.js';

const png = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
const mp4 = Buffer.concat([Buffer.from([0,0,0,24]), Buffer.from('ftypisom'), Buffer.alloc(16)]);
// 一段可被文件头识别成 mp3 的字节：ID3 头 + 长度字节。
const mp3 = Buffer.from([0x49,0x44,0x33,0x04,0x00]);
const hexOf = bytes => bytes.toString('hex');

async function fixture(t, handler) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-minimax-test-'));
  const server = createServer(handler); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); assert.equal(dirname(resolve(dir)), resolve(tmpdir())); assert.ok(dir.split(/[\\/]/).pop().startsWith('dsh-minimax-test-')); await rm(dir, { recursive: true }); });
  const baseURL = `http://127.0.0.1:${server.address().port}`;
  const options = { apiRoot: baseURL, resolveKey: async () => 'SECRET_KEY', dataDir: dir };
  const manager = new MediaManager(options); await manager.init();
  return { manager, options, baseURL };
}
const json = (res, body) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
function readBody(req) {
  return new Promise(resolve => {
    const parts = [];
    req.on('data', chunk => parts.push(chunk));
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
  });
}

test('生图：URL 归一化后落盘，密钥与签名地址不外泄，跨会话不可见', async t => {
  let calls = 0, downloaded = 0, body = null;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v1/image_generation') {
      calls++; assert.equal(req.headers.authorization, 'Bearer SECRET_KEY');
      body = JSON.parse(await readBody(req));
      json(res, { id: 'req-1', data: { image_urls: [`http://${req.headers.host}/image?signature=PRIVATE`] }, metadata: { success_count: 1, failed_count: 0 }, base_resp: { status_code: 0, status_msg: 'success' } });
    } else { downloaded++; assert.equal(req.headers.authorization, undefined); res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const result = await f.manager.image({ model: 'image-01', prompt: 'blue circle', aspect_ratio: '16:9', n: 2 }, 'owner-a');
  assert.equal(result.status, 'saved'); assert.equal(calls, 1); assert.equal(downloaded, 1);
  assert.equal(body.model, 'image-01'); assert.equal(body.prompt, 'blue circle');
  assert.equal(body.aspect_ratio, '16:9'); assert.equal(body.n, 2);
  assert.deepEqual(await readFile(result.files[0].path), png);
  assert.equal(result.files[0].mime, 'image/png');
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|SECRET_KEY|signature|sources/);
  assert.throws(() => f.manager.get(result.id, 'other-owner'));
  assert.deepEqual(f.manager.list('other-owner'), []);
});

test('生图：base64 结果也能落盘', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') json(res, { id: 'r', data: { image_base64: [png.toString('base64')] }, base_resp: { status_code: 0 } });
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const result = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  assert.equal(result.status, 'saved'); assert.equal(result.files[0].mime, 'image/png');
});

test('视频 v1：创建→查询→取文件→下载保存完整走通，只提交一次', async t => {
  let posts = 0, queries = 0, retrieves = 0, body = null;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v1/video_generation') {
      posts++; body = JSON.parse(await readBody(req));
      json(res, { task_id: 'task-1', base_resp: { status_code: 0 } });
    } else if (req.url === '/v1/query/video_generation?task_id=task-1') {
      queries++; json(res, { task_id: 'task-1', status: 'Success', file_id: 'file-1', video_width: 1920, video_height: 1080, base_resp: { status_code: 0 } });
    } else if (req.url === '/v1/files/retrieve?file_id=file-1') {
      retrieves++; json(res, { file: { file_id: 'file-1', filename: 'out.mp4', download_url: `http://${req.headers.host}/video` }, base_resp: { status_code: 0 } });
    } else { assert.equal(req.headers.authorization, undefined); res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  const submitted = await f.manager.video({ model: 'MiniMax-Hailuo-02', prompt: 'motion', duration: 6, resolution: '1080P' }, 's');
  assert.equal(submitted.status, 'generating'); assert.equal(submitted.remoteId, 'task-1');
  assert.equal(body.duration, 6); assert.equal(body.resolution, '1080P');
  const done = await f.manager.poll(submitted.id, 's');
  assert.equal(done.status, 'saved'); assert.equal(done.fileId, 'file-1');
  assert.equal(posts, 1); assert.equal(queries, 1); assert.equal(retrieves, 1);
  assert.deepEqual(await readFile(done.files[0].path), mp4);
});

test('视频 v2：H3 系走 /v2，成片地址直接在 task.content.url', async t => {
  const seen = [];
  const f = await fixture(t, async (req, res) => {
    seen.push(req.url);
    if (req.url === '/v2/video_generation') { const body = JSON.parse(await readBody(req)); assert.equal(body.model, 'MiniMax-H3'); assert.equal(body.resolution, '768P'); assert.equal(body.duration, 6); assert.equal(body.content[0].type, 'text'); json(res, { task_id: 'h3-1' }); }
    else if (req.url === '/v2/query/video_generation/h3-1') json(res, { task: { id: 'h3-1', status: 'succeeded', content: { url: `http://${req.headers.host}/video` } } });
    else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  const submitted = await f.manager.video({ model: 'MiniMax-H3', prompt: 'scene', duration: 6, resolution: '768P', ratio: '16:9' }, 's');
  assert.equal(submitted.status, 'generating');
  const done = await f.manager.poll(submitted.id, 's');
  assert.equal(done.status, 'saved');
  assert.deepEqual(seen.slice(0, 2), ['/v2/video_generation', '/v2/query/video_generation/h3-1']);
  assert.ok(seen.includes('/video'));
});

test('视频 v2：首帧图片走 content 的 image_url', async t => {
  let body = null;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v2/video_generation') { body = JSON.parse(await readBody(req)); json(res, { task_id: 'h3-2' }); }
    else if (req.url === '/v2/query/video_generation/h3-2') json(res, { task: { id: 'h3-2', status: 'running' } });
    else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  await f.manager.video({ model: 'MiniMax-H3', prompt: 'pan', image_url: 'https://cdn.example/still.png' }, 's');
  assert.equal(body.content[1].type, 'image_url');
  assert.equal(body.content[1].image_url.url, 'https://cdn.example/still.png');
  assert.equal(body.content[1].role, 'first_frame');
});

test('语音：hex 音频解码后落盘', async t => {
  let body = null;
  const f = await fixture(t, async (req, res) => {
    body = JSON.parse(await readBody(req));
    json(res, { data: { audio: hexOf(mp3), status: 2 }, extra_info: { audio_size: mp3.length, audio_format: 'mp3' }, base_resp: { status_code: 0 } });
  });
  const result = await f.manager.speech({ model: 'speech-02-hd', text: '你好', voice_id: 'Calm_Woman', speed: 1.1, pitch: -2 }, 's');
  assert.equal(result.status, 'saved'); assert.equal(result.files[0].mime, 'audio/mpeg');
  assert.deepEqual(await readFile(result.files[0].path), mp3);
  assert.equal(body.model, 'speech-02-hd'); assert.equal(body.text, '你好');
  assert.equal(body.voice_setting.voice_id, 'Calm_Woman'); assert.equal(body.voice_setting.speed, 1.1); assert.equal(body.voice_setting.pitch, -2);
  assert.equal(body.audio_setting.format, 'mp3');
});

test('语音：缺音色时本地拦截并提示查询音色，不发请求', async t => {
  let requests = 0;
  const f = await fixture(t, (req, res) => { requests++; json(res, { base_resp: { status_code: 0 } }); });
  // 上游把 voice_setting.voice_id 当必填：同步接口缺省报 2013 empty field，异步接口报 no voice_id found。
  // 官方规格拉不到时本地规格校验也发现不了，所以这里必须自己拦下来。
  for (const call of [
    () => f.manager.speech({ model: 'speech-2.8-hd', text: '你好' }, 's'),
    () => f.manager.speakLong({ model: 'speech-2.8-hd', text: '你好' }, 's'),
    // 空白串与类型不对的取值同样不算给了音色。
    () => f.manager.speech({ model: 'speech-2.8-hd', text: '你好', voice_id: '   ' }, 's'),
    () => f.manager.speech({ model: 'speech-2.8-hd', text: '你好', voice_id: 42 }, 's'),
  ]) {
    await assert.rejects(call(), error => {
      assert.match(error.message, /voice_id/);
      assert.match(error.message, /minimax_list_voices/);
      return true;
    });
  }
  assert.equal(requests, 0, '拦截发生在发请求之前');
});

test('语音：给了音色就原样下发，去掉首尾空白', async t => {
  let body = null;
  const f = await fixture(t, async (req, res) => {
    body = JSON.parse(await readBody(req));
    json(res, { data: { audio: hexOf(mp3), status: 2 }, extra_info: { audio_size: mp3.length, audio_format: 'mp3' }, base_resp: { status_code: 0 } });
  });
  const result = await f.manager.speech({ model: 'speech-2.8-hd', text: '你好', voice_id: '  Calm_Woman  ' }, 's');
  assert.equal(result.status, 'saved');
  assert.equal(body.voice_setting.voice_id, 'Calm_Woman');
});

test('音乐：hex 音频解码后落盘', async t => {
  let body = null;
  const f = await fixture(t, async (req, res) => {
    body = JSON.parse(await readBody(req));
    json(res, { data: { audio: hexOf(mp3), status: 2 }, extra_info: { music_size: mp3.length, audio_format: 'mp3' }, base_resp: { status_code: 0 } });
  });
  const result = await f.manager.music({ model: 'music-3.0', prompt: 'indie folk', lyrics: '[verse]\nhello' }, 's');
  assert.equal(result.status, 'saved'); assert.equal(result.files[0].mime, 'audio/mpeg');
  assert.deepEqual(await readFile(result.files[0].path), mp3);
  assert.equal(body.lyrics, '[verse]\nhello'); assert.equal(body.output_format, 'hex');
});

test('转写：multipart 提交音频并返回文本', async t => {
  let contentType = '', raw = '';
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v1/speech_to_text') {
      contentType = req.headers['content-type'] || ''; raw = await readBody(req);
      json(res, { text: '这是一段话', duration: 12.5, trace_id: 'tr-1' });
    } else { res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(mp3); }
  });
  const result = await f.manager.transcribe({ audio_url: f.baseURL + '/audio', model: 'asr-1.0' }, 's');
  assert.equal(result.text, '这是一段话'); assert.equal(result.duration, 12.5);
  assert.match(contentType, /^multipart\/form-data/);
  assert.match(raw, /name="model"/); assert.match(raw, /asr-1\.0/); assert.match(raw, /name="file"/);
});

test('下载失败可重试，且不重新生成', async t => {
  let creates = 0, gets = 0;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') { creates++; json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } }); }
    else if (++gets === 1) { res.writeHead(503); res.end(); }
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const failed = await f.manager.image({ model: 'image-01', prompt: 'hello' }, 's');
  assert.equal(failed.status, 'download-failed');
  const restart = new MediaManager(f.options); await restart.init();
  const recovered = await restart.retryDownload(failed.id, 's');
  assert.equal(recovered.status, 'saved'); assert.equal(creates, 1); assert.equal(gets, 2);
});

test('提交结果未知时保留任务，不自动重新生成', async t => {
  let dispatches = 0;
  const f = await fixture(t, (_req, res) => res.end());
  const manager = new MediaManager({ ...f.options, fetchImpl: async () => { dispatches++; throw new Error('secret URL and key'); } });
  await manager.init();
  const result = await manager.image({ model: 'image-01', prompt: 'hello' }, 's');
  assert.equal(result.status, 'submission-unknown'); assert.equal(dispatches, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret URL/);
  await assert.rejects(manager.retryDownload(result.id, 's'));
  assert.equal(dispatches, 1);
  const restart = new MediaManager(f.options); await restart.init();
  assert.equal(restart.get(result.id, 's').status, 'submission-unknown');
});

test('上游业务错误被当成失败并保留可读原因', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') json(res, { base_resp: { status_code: 1008, status_msg: 'insufficient balance' } });
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const result = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  assert.equal(result.status, 'failed');
  assert.match(result.error, /1008/); assert.match(result.error, /insufficient balance/);
});

test('拒绝 HTML 媒体、不安全协议与超大结果', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } });
    else { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html>not an image</html>'); }
  });
  const result = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  assert.equal(result.status, 'download-failed'); assert.equal(result.files.length, 0);
  for (const url of ['file:///secret', 'http://example.com/a', 'https://key@example.com/a', 'http://127.0.0.1:1/a']) {
    assert.throws(() => f.manager.validateURL(url));
  }
  const smaller = new MediaManager({ ...f.options, maxDownloadBytes: 4 }); await smaller.init();
  const tooBig = await smaller.retryDownload(result.id, 's');
  assert.equal(tooBig.status, 'download-failed');
});

test('参数越界或模型不在清单时不发出请求', async t => {
  let calls = 0;
  const f = await fixture(t, (_req, res) => { calls++; res.end(); });
  await assert.rejects(f.manager.image({ model: 'image-01', prompt: '' }, 's'));
  await assert.rejects(f.manager.image({ model: 'image-01', prompt: 'x', n: 11 }, 's'));
  await assert.rejects(f.manager.video({ model: 'MiniMax-Hailuo-02', prompt: 'x', duration: 8 }, 's'));
  await assert.rejects(f.manager.video({ model: 'MiniMax-H3', prompt: 'x', ratio: '16:9', duration: 3 }, 's'));
  await assert.rejects(f.manager.video({ model: 'MiniMax-H3', prompt: 'x', ratio: '16:9', last_frame_image: 'https://cdn.example/end.png' }, 's'), /尾帧/);
  // 没有默认模型：清单里有多个模型时必须显式指定，清单外的模型直接报错。
  await assert.rejects(f.manager.image({ prompt: 'x' }, 's'), /请指定图片模型/);
  await assert.rejects(f.manager.image({ model: 'no-such-model', prompt: 'x' }, 's'), /不在图片可用清单/);
  assert.equal(calls, 0);
});

test('后台轮询在结果就绪后保存视频，不会重复提交', async t => {
  let posts = 0, queries = 0;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/video_generation') { posts++; json(res, { task_id: 'task-w' }); }
    else if (req.url === '/v1/query/video_generation?task_id=task-w') { queries++; json(res, { task_id: 'task-w', status: queries === 1 ? 'Processing' : 'Success', file_id: 'file-w', base_resp: { status_code: 0 } }); }
    else if (req.url === '/v1/files/retrieve?file_id=file-w') json(res, { file: { file_id: 'file-w', download_url: `http://${req.headers.host}/video` } });
    else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  const manager = new MediaManager({ ...f.options, watchDelayMs: 20 });
  await manager.init();
  const updates = [];
  manager.startWatchers(new AbortController().signal, task => updates.push(task.status));
  const submitted = await manager.video({ model: 'MiniMax-Hailuo-02', prompt: 'motion' }, 's');
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && !updates.includes('saved')) await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(manager.get(submitted.id, 's').status, 'saved');
  assert.equal(posts, 1);
  assert.ok(updates.includes('saved'));
});

test('生图：画风与宽高比按模型透传，本地不再按模型拦截', async t => {
  let body = null;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v1/image_generation') { body = JSON.parse(await readBody(req)); json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } }); }
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const ok = await f.manager.image({ model: 'image-01-live', prompt: 'x', style_type: '漫画', style_weight: 0.5 }, 's');
  assert.equal(ok.status, 'saved');
  assert.deepEqual(body.style, { style_type: '漫画', style_weight: 0.5 });
  await f.manager.image({ model: 'image-01', prompt: 'x', style_type: '漫画' }, 's');
  assert.deepEqual(body.style, { style_type: '漫画' });
  const wide = await f.manager.image({ model: 'image-01-live', prompt: 'x', aspect_ratio: '21:9' }, 's');
  assert.equal(wide.status, 'saved'); assert.equal(body.aspect_ratio, '21:9');
});

test('生图：width/height 必须成对，给了宽高就不下发 aspect_ratio', async t => {
  let body = null;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v1/image_generation') { body = JSON.parse(await readBody(req)); json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } }); }
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  await assert.rejects(f.manager.image({ model: 'image-01', prompt: 'x', width: 1024 }, 's'));
  await assert.rejects(f.manager.image({ model: 'image-01', prompt: 'x', height: 1024 }, 's'));
  const sized = await f.manager.image({ model: 'image-01', prompt: 'x', width: 1024, height: 768, aspect_ratio: '16:9' }, 's');
  assert.equal(sized.status, 'saved');
  assert.equal(body.width, 1024); assert.equal(body.height, 768); assert.equal(body.aspect_ratio, undefined);
});

test('生图：aigc_watermark 透传', async t => {
  let body = null;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v1/image_generation') { body = JSON.parse(await readBody(req)); json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } }); }
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  await f.manager.image({ model: 'image-01', prompt: 'x', aigc_watermark: true }, 's');
  assert.equal(body.aigc_watermark, true);
});

test('v2 视频：文生视频不能用 adaptive，带首帧时固定 adaptive', async t => {
  let body = null;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v2/video_generation') { body = JSON.parse(await readBody(req)); json(res, { task_id: 'h3-r' }); }
    else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  await assert.rejects(f.manager.video({ model: 'MiniMax-H3', prompt: 'x', ratio: 'adaptive' }, 's'));
  await f.manager.video({ model: 'MiniMax-H3', prompt: 'x', image_url: 'https://cdn.example/still.png' }, 's');
  assert.equal(body.ratio, 'adaptive');
  assert.equal(body.content[1].role, 'first_frame');
});

test('v2 视频：分辨率与提示词扩展模式按规格透传，不再按模型本地拦截', async t => {
  let body = null;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v2/video_generation') { body = JSON.parse(await readBody(req)); json(res, { task_id: 'h3-s' }); }
    else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  for (const model of ['MiniMax-H3-Highspeed', 'MiniMax-H3-Lite', 'MiniMax-H3']) {
    for (const resolution of ['480P', '2K']) {
      const ok = await f.manager.video({ model, prompt: 'x', ratio: '16:9', resolution }, 's');
      assert.equal(ok.status, 'generating');
    }
  }
  await f.manager.video({ model: 'MiniMax-H3', prompt: 'x', ratio: '16:9', prompt_expansion_mode: 'quality' }, 's');
  assert.deepEqual(body.extra, { prompt_expansion_mode: 'quality' });
});

test('视频 prompt 长度：v2 到 7000，v1 到 2000', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url.endsWith('/video_generation')) json(res, { task_id: 't' });
    else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  const ok = await f.manager.video({ model: 'MiniMax-H3', prompt: 'x'.repeat(7000), ratio: '16:9' }, 's');
  assert.equal(ok.status, 'generating');
  await assert.rejects(f.manager.video({ model: 'MiniMax-H3', prompt: 'x'.repeat(7001), ratio: '16:9' }, 's'));
  await assert.rejects(f.manager.video({ model: 'MiniMax-Hailuo-02', prompt: 'x'.repeat(2001) }, 's'));
});

test('音色查询：三种来源合并返回，base_resp 非 0 时抛可读错误', async t => {
  let calls = 0, body = null, fail = false;
  const f = await fixture(t, async (req, res) => {
    if (req.url !== '/v1/get_voice') { res.writeHead(404); res.end('{}'); return; }
    calls++; body = JSON.parse(await readBody(req));
    if (fail) { json(res, { base_resp: { status_code: 1004, status_msg: '鉴权失败' } }); return; }
    json(res, {
      system_voice: [{ voice_id: 'Chinese (Mandarin)_News_Anchor', voice_name: '新闻女声', description: ['专业播音腔'] }],
      voice_cloning: [{ voice_id: 'clone-1', description: [], created_time: '2025-08-20' }],
      voice_generation: [{ voice_id: 'ttv-1', description: [], created_time: '2025-08-21' }],
      base_resp: { status_code: 0, status_msg: 'success' },
    });
  });
  const all = await f.manager.voices({ voice_type: 'all' }, 'owner-a');
  assert.equal(calls, 1);
  assert.equal(body.voice_type, 'all');
  assert.deepEqual(all.counts, { system: 1, cloning: 1, generation: 1 });
  assert.deepEqual(all.voices.map(v => v.source).sort(), ['cloning', 'generation', 'system']);
  assert.ok(all.voices.some(v => v.voice_id === 'Chinese (Mandarin)_News_Anchor' && v.voice_name === '新闻女声'));
  await f.manager.voices(undefined, 'owner-a');
  assert.equal(body.voice_type, 'system', '默认只查系统音色');
  fail = true;
  await assert.rejects(f.manager.voices({ voice_type: 'system' }, 'owner-a'), /1004|鉴权失败/);
});

test('异步长文本语音：创建→查询→文件接口→下载保存，只提交一次', async t => {
  let posts = 0, queries = 0, retrieves = 0, downloads = 0, body = null;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v1/t2a_async_v2') {
      posts++; body = JSON.parse(await readBody(req));
      json(res, { task_id: 95157322, file_id: 95157323, usage_characters: 12, base_resp: { status_code: 0, status_msg: 'success' } });
    } else if (req.url === '/v1/query/t2a_async_query_v2?task_id=95157322') {
      queries++;
      if (queries < 2) json(res, { task_id: 95157322, status: 'Processing', base_resp: { status_code: 0 } });
      else json(res, { task_id: 95157322, status: 'Success', file_id: 95157399, base_resp: { status_code: 0 } });
    } else if (req.url === '/v1/files/retrieve?file_id=95157399') {
      retrieves++; json(res, { file: { file_id: 95157399, download_url: `http://${req.headers.host}/audio/out.mp3`, filename: 'out.mp3' }, base_resp: { status_code: 0 } });
    } else if (req.url === '/audio/out.mp3') {
      downloads++; assert.equal(req.headers.authorization, undefined);
      res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(mp3);
    } else { res.writeHead(404); res.end('{}'); }
  });
  const created = await f.manager.speakLong({ model: 'speech-2.8-hd', text: 'x'.repeat(20000), voice_id: 'Chinese (Mandarin)_News_Anchor', format: 'mp3' }, 'owner-a');
  assert.equal(created.status, 'generating');
  assert.equal(created.remoteId, '95157322');
  assert.equal(posts, 1, '长文本任务只提交一次');
  assert.equal(body.model, 'speech-2.8-hd');
  assert.equal(body.voice_setting.voice_id, 'Chinese (Mandarin)_News_Anchor');
  assert.equal(body.audio_setting.audio_sample_rate, 32000, '异步接口用 audio_sample_rate');
  assert.equal(body.audio_setting.sample_rate, undefined, '不能下发同步接口的 sample_rate');
  assert.equal(body.audio_setting.channel, 2, '异步接口默认双声道');

  const first = await f.manager.poll(created.id, 'owner-a');
  assert.equal(first.status, 'generating');
  const second = await f.manager.poll(created.id, 'owner-a');
  assert.equal(second.status, 'saved');
  assert.equal(retrieves, 1); assert.equal(downloads, 1); assert.equal(posts, 1, '查询与下载都不会重复提交');
  assert.equal(second.files[0].mime, 'audio/mpeg');
  assert.deepEqual(await readFile(second.files[0].path), mp3);
});

test('异步长文本语音：失败与过期都给出可读原因，且不会重新提交', async t => {
  let status = 'Failed', posts = 0;
  const f = await fixture(t, async (req, res) => {
    if (req.url === '/v1/t2a_async_v2') { posts++; json(res, { task_id: 42, base_resp: { status_code: 0 } }); }
    else if (req.url.startsWith('/v1/query/t2a_async_query_v2')) json(res, { task_id: 42, status, base_resp: { status_code: 0 } });
    else { res.writeHead(404); res.end('{}'); }
  });
  const created = await f.manager.speakLong({ model: 'speech-2.8-hd', text: 'hello', voice_id: 'Calm_Woman' }, 'owner-a');
  const failed = await f.manager.poll(created.id, 'owner-a');
  assert.equal(failed.status, 'failed');
  assert.match(String(failed.error), /失败|过期/);
  const again = await f.manager.poll(created.id, 'owner-a');
  assert.equal(again.status, 'failed', '失败任务再查询仍是快照');
  assert.equal(posts, 1, '失败后不会重新提交');
});

// ── 规格驱动：模型按接口路由，请求体按官方规格校验 ──────────────────────────
const imageSchema = {
  type: 'object', required: ['model', 'prompt'], additionalProperties: false,
  properties: {
    model: { type: 'string', enum: ['MiniMax-H3-Image'] },
    prompt: { type: 'string', maxLength: 100 },
    n: { type: 'integer', minimum: 1, maximum: 10 },
    area: { type: 'string', enum: ['1K', '2K', '4K'] },
    response_format: { type: 'string', enum: ['url', 'b64_json'] },
    images: { type: 'array', minItems: 1, maxItems: 16, items: { type: 'object', required: ['image_url'], properties: { image_url: { type: 'string' } }, additionalProperties: false } },
  },
};
const videoSchema = {
  type: 'object', required: ['model', 'content', 'resolution', 'duration'], additionalProperties: false,
  properties: {
    model: { type: 'string', enum: ['MiniMax-H3', 'MiniMax-H3-Lite'] },
    content: { type: 'array', minItems: 1, items: { type: 'object', required: ['type'], properties: { type: { type: 'string', enum: ['text', 'image_url', 'video_url', 'audio_url'] }, text: { type: 'string' }, role: { type: 'string', enum: ['first_frame', 'last_frame', 'reference_image', 'reference_video', 'reference_audio'] } }, additionalProperties: true } },
    resolution: { type: 'string', enum: ['480P', '768P', '2K'] },
    duration: { type: 'integer', minimum: 4, maximum: 15 },
    ratio: { type: 'string', enum: ['adaptive', '16:9'] },
    generate_audio: { type: 'boolean' },
  },
};
const lyricsSchema = { type: 'object', required: ['prompt'], additionalProperties: false, properties: { prompt: { type: 'string' }, mode: { type: 'string', enum: ['write', 'edit'] } } };
const okResponse = schema => ({ content: { 'application/json': { schema } } });
const SPEC = {
  openapi: '3.1.0',
  paths: {
    '/v1/images/generations': { post: { summary: '文生图', requestBody: { content: { 'application/json': { schema: imageSchema } } }, responses: { 200: okResponse({ type: 'object', properties: { data: { type: 'array' } } }) } } },
    '/v1/images/edits': { post: { summary: '图片编辑', requestBody: { content: { 'application/json': { schema: imageSchema } } }, responses: { 200: okResponse({ type: 'object', properties: { data: { type: 'array' } } }) } } },
    '/v2/video_generation': { post: { summary: '视频生成', requestBody: { content: { 'application/json': { schema: videoSchema } } }, responses: { 200: okResponse({ type: 'object', properties: { task_id: { type: 'string' } } }) } } },
    '/v1/lyrics_generation': { post: { summary: '歌词生成', requestBody: { content: { 'application/json': { schema: lyricsSchema } } }, responses: { 200: okResponse({ type: 'object', properties: { lyrics: { type: 'string' } } }) } } },
  },
};
const specCatalog = () => buildCatalog({ specs: { 'image/generation/h3.json': SPEC, 'video/generation/v2.json': SPEC, 'music/lyrics.json': SPEC }, source: 'live' });
const specManager = async (t, handler) => {
  const f = await fixture(t, handler);
  const manager = new MediaManager({ ...f.options, getCatalog: specCatalog });
  await manager.init();
  return { ...f, manager };
};

test('规格驱动：H3-Image 走新接口，规格外的参数与取值在本地拦下', async t => {
  let path = null, body = null;
  const { manager } = await specManager(t, async (req, res) => {
    if (req.url === '/v1/images/generations') { path = req.url; body = JSON.parse(await readBody(req)); json(res, { data: [{ url: `http://${req.headers.host}/image` }], output_format: 'png' }); }
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const image = await manager.image({ model: 'MiniMax-H3-Image', prompt: 'cat', n: 2, area: '2K' }, 's');
  assert.equal(image.status, 'saved'); assert.equal(path, '/v1/images/generations'); assert.equal(body.n, 2); assert.equal(body.area, '2K');
  await assert.rejects(manager.image({ model: 'MiniMax-H3-Image', prompt: 'cat', area: '8K' }, 's'), /area/);
  await assert.rejects(manager.image({ model: 'MiniMax-H3-Image', prompt: 'cat', seed: 1 }, 's'), /seed/);
  await assert.rejects(manager.image({ model: 'MiniMax-H3-Image', prompt: 'x'.repeat(101) }, 's'), /prompt/);
  await assert.rejects(manager.image({ model: 'image-01', prompt: 'cat' }, 's'), /不在图片可用清单/);
});

test('规格驱动：H3-Image 编辑走 /v1/images/edits，参考图放在 images[]', async t => {
  let path = null, body = null;
  const { manager } = await specManager(t, async (req, res) => {
    if (req.url === '/v1/images/edits') { path = req.url; body = JSON.parse(await readBody(req)); json(res, { data: [{ url: `http://${req.headers.host}/image` }] }); }
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const edited = await manager.editImage({ model: 'MiniMax-H3-Image', prompt: 'swap', image_urls: ['https://cdn.example/1.png', 'https://cdn.example/2.png'] }, 's');
  assert.equal(edited.status, 'saved'); assert.equal(path, '/v1/images/edits');
  assert.deepEqual(body.images, [{ image_url: 'https://cdn.example/1.png' }, { image_url: 'https://cdn.example/2.png' }]);
});

test('规格驱动：H3 视频支持尾帧、参考素材与音频开关', async t => {
  let body = null;
  const { manager } = await specManager(t, async (req, res) => {
    if (req.url === '/v2/video_generation') { body = JSON.parse(await readBody(req)); json(res, { task_id: 'spec-1' }); }
    else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  const video = await manager.video({ model: 'MiniMax-H3-Lite', prompt: 'dance', image_url: 'https://cdn.example/a.png', last_frame_image: 'https://cdn.example/b.png', reference_images: ['https://cdn.example/c.png'], reference_videos: ['https://cdn.example/d.mp4'], generate_audio: false }, 's');
  assert.equal(video.status, 'generating');
  assert.equal(body.ratio, 'adaptive'); assert.equal(body.generate_audio, false);
  assert.deepEqual(body.content.map(item => item.role), [undefined, 'first_frame', 'last_frame', 'reference_image', 'reference_video']);
  await assert.rejects(manager.video({ model: 'MiniMax-H3', prompt: 'x', ratio: '4:3' }, 's'), /ratio/);
});

test('通用调用：只允许同步 JSON 接口，请求体按规格校验', async t => {
  let path = null, body = null;
  const { manager } = await specManager(t, async (req, res) => { path = req.url; body = JSON.parse(await readBody(req)); json(res, { lyrics: 'la la' }); });
  const result = await manager.rawCall('POST /v1/lyrics_generation', { prompt: 'a song', mode: 'write' }, 's');
  assert.equal(result.lyrics, 'la la'); assert.equal(path, '/v1/lyrics_generation'); assert.equal(body.mode, 'write');
  await assert.rejects(manager.rawCall('POST /v1/lyrics_generation', { prompt: 'x', mode: 'sing' }, 's'), /mode/);
  await assert.rejects(manager.rawCall('POST /v2/video_generation', { model: 'MiniMax-H3' }, 's'), /专用处理/);
  await assert.rejects(manager.rawCall('POST /v1/nope', {}, 's'), /不在官方规格清单/);
});

test('转写：只有一个识别模型时可以省略 model', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/speech_to_text') json(res, { text: '你好' });
    else { res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(mp3); }
  });
  const result = await f.manager.transcribe({ audio_url: f.baseURL + '/audio' }, 's');
  assert.equal(result.text, '你好');
});

test('任务记录：保存工作区、提示词与参数摘要，data URL 只留长度，重启后仍在', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } });
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const result = await f.manager.editImage({ model: 'image-01', prompt: 'x'.repeat(2500), image_url: 'data:image/png;base64,' + 'A'.repeat(400), n: 1 }, 's', undefined, { workspace: 'D:\\work\\demo' });
  assert.equal(result.status, 'saved');
  assert.equal(result.workspace, 'D:\\work\\demo');
  assert.equal(result.prompt.length, 2000, '提示词截断到 2000 字符');
  assert.equal(result.params.n, 1);
  assert.equal(result.params.model, 'image-01');
  assert.match(result.params.image_url, /^data URL（\d+ 字符）$/, '内嵌图片不落进任务文件');
  assert.equal(result.params.prompt, undefined, '提示词只在 prompt 字段里存一份');
  const restart = new MediaManager(f.options); await restart.init();
  const restored = restart.get(result.id, 's');
  assert.equal(restored.workspace, 'D:\\work\\demo');
  assert.equal(restored.prompt.length, 2000);
  assert.equal(restored.params.n, 1);
});

test('已保存的任务在有效期内可以重新下载，过期后拒绝且不重新生成', async t => {
  let downloads = 0, submits = 0;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') { submits++; json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } }); }
    else { downloads++; res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const saved = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  assert.equal(saved.status, 'saved');
  assert.equal(downloads, 1);
  assert.equal(f.manager.canRedownload(f.manager.tasks.get(saved.id)), true);
  const again = await f.manager.retryDownload(saved.id, 's');
  assert.equal(again.status, 'saved');
  assert.equal(downloads, 2, '重新下载会再取一次上游地址');
  assert.equal(submits, 1, '不会重新生成');
  assert.deepEqual(await readFile(again.files[0].path), png);
  await f.manager.poll(saved.id, 's');
  assert.equal(downloads, 2, '普通状态查询不会触发重新下载');
  const raw = f.manager.tasks.get(saved.id);
  raw.expiresAt = new Date(Date.now() - 1000).toISOString();
  assert.equal(f.manager.canRedownload(raw), false);
  await assert.rejects(f.manager.retryDownload(saved.id, 's'), /已过期/);
  assert.equal(submits, 1);
});

test('下载失败但地址还没过期：不算失效，可以继续下载', async t => {
  let failDownload = true;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } });
    else if (failDownload) { res.writeHead(500); res.end('nope'); }
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const failed = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  assert.equal(failed.status, 'download-failed');
  const raw = f.manager.tasks.get(failed.id);
  assert.equal(f.manager.canDelete(raw), false, '还能下载的记录不算失效');
  assert.equal(f.manager.canDownload(raw), true);
  failDownload = false;
  const retried = await f.manager.retryDownload(failed.id, 's');
  assert.equal(retried.status, 'saved');
});

test('下载失败且已过期：显示为「任务过期」，不能再下载，只能删除', async t => {
  let queries = 0;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/video_generation') json(res, { task_id: 'exp-1' });
    else if (req.url.startsWith('/v1/query/video_generation')) { queries++; json(res, { task_id: 'exp-1', status: 'Processing', base_resp: { status_code: 0 } }); }
    else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  const submitted = await f.manager.video({ model: 'MiniMax-Hailuo-02', prompt: 'x' }, 's');
  const raw = f.manager.tasks.get(submitted.id);
  raw.status = 'download-failed'; raw.sources = [{ url: 'https://cdn.example/old.mp4' }];
  raw.expiresAt = new Date(Date.now() - 1000).toISOString();
  const view = f.manager.get(submitted.id, 's');
  assert.equal(view.status, 'expired');
  assert.equal(view.rawStatus, 'download-failed');
  assert.equal(f.manager.canDownload(raw), false);
  assert.equal(f.manager.canDelete(raw), true);
  const polled = await f.manager.poll(submitted.id, 's');
  assert.equal(polled.status, 'expired');
  assert.equal(queries, 0, '过期后不再查询上游');
  await assert.rejects(f.manager.retryDownload(submitted.id, 's'), /已过期/);
});

test('远端任务 7 天内没取回就过期：v1 视频与异步语音也一样', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/video_generation') json(res, { task_id: 'v1-x' });
    else if (req.url === '/v1/t2a_async_v2') json(res, { task_id: 'sp-x', base_resp: { status_code: 0 } });
    else { res.writeHead(404); res.end('{}'); }
  });
  const video = await f.manager.video({ model: 'MiniMax-Hailuo-02', prompt: 'x' }, 's');
  const speech = await f.manager.speakLong({ model: 'speech-2.8-hd', text: 'hi', voice_id: 'Calm_Woman' }, 's');
  for (const task of [video, speech]) {
    assert.ok(Math.abs(Date.parse(task.expiresAt) - (Date.parse(task.createdAt) + 7 * 24 * 3600 * 1000)) < 1000);
    assert.equal(task.status, 'generating');
    const raw = f.manager.tasks.get(task.id);
    raw.createdAt = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString();
    raw.expiresAt = new Date(Date.parse(raw.createdAt) + 7 * 24 * 3600 * 1000).toISOString();
    assert.equal(f.manager.get(task.id, 's').status, 'expired', '过了查询窗口就是任务过期');
    assert.equal(f.manager.canDelete(raw), true);
    assert.equal(f.manager.canDownload(raw), false);
  }
});

test('批量清理：删除 N 天前的已保存记录并返回释放的空间；自动清理只动失效记录', async t => {
  let fail = false;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') {
      if (fail) { json(res, { base_resp: { status_code: 1026, status_msg: '敏感内容' } }); return; }
      json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } });
    } else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const old = await f.manager.image({ model: 'image-01', prompt: 'old' }, 's');
  fail = true;
  const failed = await f.manager.image({ model: 'image-01', prompt: 'bad' }, 's');
  fail = false;
  const recent = await f.manager.image({ model: 'image-01', prompt: 'recent' }, 's');
  const age = (id, days) => { const raw = f.manager.tasks.get(id); raw.createdAt = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString(); };
  age(old.id, 60); age(failed.id, 60);
  assert.deepEqual(await f.manager.removeSavedBefore(30), { removed: 1, bytes: png.length });
  assert.deepEqual(f.manager.listAll().map(task => task.id).sort(), [recent.id, failed.id].sort(), '只删了 30 天前的已保存记录');
  assert.equal(await f.manager.clearInvalidOlderThan(30), 1, '自动清理只动失效记录');
  assert.deepEqual(f.manager.listAll().map(task => task.id), [recent.id]);
  assert.equal(await f.manager.clearInvalidOlderThan(30), 0);
});

test('启动时清掉崩溃遗留的临时文件，不碰成果和正在写的文件', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } });
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const saved = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  const dir = f.manager.directory(f.manager.tasks.get(saved.id));
  const stale = join(dir, 'result-2.png.part'); const fresh = join(dir, 'result-3.png.part');
  await writeFile(stale, 'x'); await writeFile(fresh, 'x');
  const past = new Date(Date.now() - 2 * 24 * 3600 * 1000);
  await utimes(stale, past, past);
  const restart = new MediaManager(f.options); await restart.init();
  const names = await readdir(dir);
  assert.ok(!names.includes('result-2.png.part'), '超过一天的临时文件被清掉');
  assert.ok(names.includes('result-3.png.part'), '刚写的临时文件不动（可能别的进程正在下载）');
  assert.ok(names.includes('result-1.png'), '成果不动');
});

test('上游返回「地址已过期」时识别出来：不再当成网络问题，并标记为已过期', async t => {
  let expired = false;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } });
    else if (expired) {
      res.writeHead(403, { 'content-type': 'application/xml' });
      res.end('<Error><Code>AccessDenied</Code><Message>Request has expired.</Message><Expires>2026-11-30T19:35:04.000Z</Expires></Error>');
    } else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  // 已保存的任务：旧记录没有有效期，重新下载时上游说已过期。
  const saved = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  assert.equal(saved.status, 'saved');
  const raw = f.manager.tasks.get(saved.id);
  delete raw.expiresAt;
  expired = true;
  const failed = await f.manager.retryDownload(saved.id, 's');
  assert.equal(failed.status, 'saved', '原有文件仍在');
  assert.match(failed.error, /上游地址已过期/);
  assert.equal(f.manager.canRedownload(raw), false, '之后不再提供重新下载');
  assert.deepEqual(await readFile(failed.files[0].path), png);
  // 下载失败的任务：过期后变成「任务过期」，可以删除。
  expired = false;
  const pending = await f.manager.image({ model: 'image-01', prompt: 'y' }, 's');
  const pendingRaw = f.manager.tasks.get(pending.id);
  pendingRaw.status = 'download-failed'; pendingRaw.files = []; delete pendingRaw.expiresAt;
  expired = true;
  const retried = await f.manager.retryDownload(pending.id, 's');
  assert.equal(retried.status, 'expired');
  assert.match(retried.error, /上游地址已过期/);
  assert.equal(f.manager.canDownload(pendingRaw), false);
  assert.equal(f.manager.canDelete(pendingRaw), true);
});

test('批量重试下载失败：只重试下载、逐条进行，已过期和已保存的不动', async t => {
  let failNext = 0;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } });
    else if (failNext > 0) { failNext--; res.writeHead(500); res.end('nope'); }
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const makeFailed = async prompt => { const task = await f.manager.image({ model: 'image-01', prompt }, 's'); const raw = f.manager.tasks.get(task.id); raw.status = 'download-failed'; raw.files = []; return task.id; };
  const first = await makeFailed('a');
  const second = await makeFailed('b');
  const third = await makeFailed('c');
  const saved = await f.manager.image({ model: 'image-01', prompt: 'saved' }, 's');
  const expired = await makeFailed('d');
  f.manager.tasks.get(expired).expiresAt = new Date(Date.now() - 1000).toISOString();
  failNext = 1;
  assert.deepEqual(await f.manager.retryAllFailed(), { retried: 3, saved: 2, failed: 1 });
  assert.equal(f.manager.get(first, 's').status, 'download-failed');
  assert.equal(f.manager.get(second, 's').status, 'saved');
  assert.equal(f.manager.get(third, 's').status, 'saved');
  assert.equal(f.manager.get(expired, 's').status, 'expired', '已过期的不重试');
  assert.equal(f.manager.get(saved.id, 's').status, 'saved');
});

test('已保存的记录确认后可以删除，连同插件存储里的文件', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } });
    else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const saved = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  await assert.rejects(f.manager.remove(saved.id), /失效记录/);
  await f.manager.remove(saved.id, { force: true });
  assert.equal(f.manager.listAll().length, 0);
  const restart = new MediaManager(f.options); await restart.init();
  assert.equal(restart.listAll().length, 0, '重启后也不会回来');
});

test('过期时间：图片 24 小时、H3 视频 7 天、v1 视频 1 小时、异步语音 9 小时', async t => {
  const f = await fixture(t, (req, res) => {
    const host = `http://${req.headers.host}`;
    if (req.url === '/v1/image_generation') json(res, { data: { image_urls: [host + '/image.png'] }, base_resp: { status_code: 0 } });
    else if (req.url === '/v2/video_generation') json(res, { task_id: 'v2-1' });
    else if (req.url === '/v1/video_generation') json(res, { task_id: 'v1-1' });
    else if (req.url === '/v1/query/video_generation?task_id=v1-1') json(res, { task_id: 'v1-1', status: 'Success', file_id: 'f1', base_resp: { status_code: 0 } });
    else if (req.url === '/v1/files/retrieve?file_id=f1') json(res, { file: { file_id: 'f1', download_url: host + '/video.mp4' } });
    else if (req.url === '/v1/t2a_async_v2') json(res, { task_id: 7, base_resp: { status_code: 0 } });
    else if (req.url.startsWith('/v1/query/t2a_async_query_v2')) json(res, { task_id: 7, status: 'Success', file_id: 'f2', base_resp: { status_code: 0 } });
    else if (req.url === '/v1/files/retrieve?file_id=f2') json(res, { file: { file_id: 'f2', download_url: host + '/audio.mp3' } });
    else if (req.url === '/image.png') { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
    else if (req.url === '/video.mp4') { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
    else { res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(mp3); }
  });
  const near = (value, target) => Math.abs(Date.parse(value) - target) < 5000;
  const image = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  assert.ok(near(image.expiresAt, Date.now() + 24 * 3600 * 1000), '图片地址 24 小时');
  const v2 = await f.manager.video({ model: 'MiniMax-H3', prompt: 'x', ratio: '16:9' }, 's');
  assert.ok(near(v2.expiresAt, Date.parse(v2.createdAt) + 7 * 24 * 3600 * 1000), 'H3 任务记录保留 7 天');
  const v1 = await f.manager.video({ model: 'MiniMax-Hailuo-02', prompt: 'x' }, 's');
  assert.ok(near(v1.expiresAt, Date.parse(v1.createdAt) + 7 * 24 * 3600 * 1000), '生成中按 7 天查询窗口记');
  const v1Done = await f.manager.poll(v1.id, 's');
  assert.equal(v1Done.status, 'saved');
  assert.ok(near(v1Done.expiresAt, Date.now() + 3600 * 1000), 'v1 成片地址 1 小时');
  const speech = await f.manager.speakLong({ model: 'speech-2.8-hd', text: 'hello', voice_id: 'Calm_Woman' }, 's');
  const speechDone = await f.manager.poll(speech.id, 's');
  assert.equal(speechDone.status, 'saved');
  assert.ok(near(speechDone.expiresAt, Date.now() + 9 * 3600 * 1000), '异步语音地址 9 小时');
});

test('失效记录：失败与已过期的可以删除和清理，保存好的不行', async t => {
  let fail = true;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/image_generation') {
      if (fail) { json(res, { base_resp: { status_code: 1026, status_msg: '敏感内容' } }); return; }
      json(res, { data: { image_urls: [`http://${req.headers.host}/image`] }, base_resp: { status_code: 0 } });
    } else { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }
  });
  const failed = await f.manager.image({ model: 'image-01', prompt: 'x' }, 's');
  assert.equal(failed.status, 'failed');
  fail = false;
  const saved = await f.manager.image({ model: 'image-01', prompt: 'y' }, 's');
  const stale = await f.manager.image({ model: 'image-01', prompt: 'z' }, 's');
  // 人为把这条改成「地址已过期且没保存」。
  const raw = f.manager.tasks.get(stale.id);
  raw.status = 'download-failed'; raw.expiresAt = new Date(Date.now() - 1000).toISOString();
  assert.equal(f.manager.listAll().length, 3);
  const flags = id => { const task = f.manager.tasks.get(id); return [f.manager.canDownload(task), f.manager.canDelete(task)]; };
  const staleView = f.manager.get(stale.id, 's');
  assert.equal(staleView.status, 'expired', '下载失败且已过期，显示为任务过期');
  assert.equal(staleView.rawStatus, 'download-failed');
  // 已保存且在有效期内：可以重新下载，但不能直接删除（要确认）。
  assert.deepEqual([flags(failed.id), flags(saved.id), flags(stale.id)], [[false, true], [true, false], [false, true]]);
  await assert.rejects(f.manager.remove(saved.id), /失效记录/);
  await f.manager.remove(stale.id);
  assert.equal(f.manager.listAll().length, 2);
  assert.equal(await f.manager.clearInvalid(), 1);
  assert.deepEqual(f.manager.listAll().map(task => task.id), [saved.id]);
  const restart = new MediaManager(f.options); await restart.init();
  assert.deepEqual(restart.listAll().map(task => task.id), [saved.id], '删除后重启也不会复活');
});

test('记录上游原始状态：每次查询都把官方状态原文存进任务', async t => {
  let queries = 0;
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v2/video_generation') json(res, { task_id: 'up-1' });
    else if (req.url === '/v2/query/video_generation/up-1') {
      queries++;
      json(res, { task: { id: 'up-1', status: queries === 1 ? 'running' : 'succeeded', ...(queries === 1 ? {} : { content: { url: `http://${req.headers.host}/video.mp4` } }) } });
    } else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  const submitted = await f.manager.video({ model: 'MiniMax-H3', prompt: 'x', ratio: '16:9' }, 's');
  assert.equal(submitted.upstreamStatus, undefined, '提交时上游还没有状态');
  const running = await f.manager.poll(submitted.id, 's');
  assert.equal(running.status, 'generating');
  assert.equal(running.upstreamStatus, 'running');
  const done = await f.manager.poll(submitted.id, 's');
  assert.equal(done.status, 'saved');
  assert.equal(done.upstreamStatus, 'succeeded');
  const restart = new MediaManager(f.options); await restart.init();
  assert.equal(restart.get(submitted.id, 's').upstreamStatus, 'succeeded', '重启后仍在');
});

test('设置页取回：不按会话过滤，直接查询并保存', async t => {
  const f = await fixture(t, (req, res) => {
    if (req.url === '/v1/video_generation') json(res, { task_id: 'any-1' });
    else if (req.url === '/v1/query/video_generation?task_id=any-1') json(res, { task_id: 'any-1', status: 'Success', file_id: 'any-f', base_resp: { status_code: 0 } });
    else if (req.url === '/v1/files/retrieve?file_id=any-f') json(res, { file: { file_id: 'any-f', download_url: `http://${req.headers.host}/video` } });
    else { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(mp4); }
  });
  const submitted = await f.manager.video({ model: 'MiniMax-Hailuo-02', prompt: 'motion' }, 'other-session');
  await assert.rejects(f.manager.poll(submitted.id, 's'), /不属于当前会话/);
  const fetched = await f.manager.fetchAny(submitted.id);
  assert.equal(fetched.status, 'saved');
  await assert.rejects(f.manager.fetchAny('00000000-0000-0000-0000-000000000000'), /任务不存在/);
});
