import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MinimaxTasksService, TASKS_NAMESPACE } from '../src/tasks-service.js';

const REMOTE_METHODS = '@deepseek-ai/dsh-typert-protocol/remote-methods';
const task = (over = {}) => ({ id: 'a', owner: 'session-1', kind: 'image', model: 'image-01', status: 'saved', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', files: [], ...over });

function fakeManager(rows) {
  const map = new Map(rows.map(row => [row.id, row]));
  const invalid = row => row.status === 'failed' || row.status === 'submission-unknown' || (row.status !== 'saved' && !!row.expiresAt && Date.parse(row.expiresAt) <= Date.now());
  return {
    tasks: map,
    listAll: () => [...map.values()],
    canDownload: row => row.status === 'generating' || row.status === 'download-failed',
    canDelete: invalid,
    downloadUrls: row => (row.sources || []).map(source => source?.url).filter(Boolean),
    fetchAny: async id => {
      const row = map.get(id);
      if (!row) throw new Error('任务不存在');
      row.status = 'saved';
      return row;
    },
    remove: async (id, options = {}) => {
      const row = map.get(id);
      if (!row) throw new Error('任务不存在');
      if (!options.force && !invalid(row)) throw new Error('只有失效记录可以直接删除');
      map.delete(id);
      return row;
    },
    clearInvalid: async () => {
      const ids = [...map.values()].filter(invalid).map(row => row.id);
      for (const id of ids) map.delete(id);
      return ids.length;
    },
    retryAllFailed: async () => {
      const targets = [...map.values()].filter(row => row.status === 'download-failed');
      let saved = 0;
      for (const row of targets) { row.status = 'saved'; saved++; }
      return { retried: targets.length, saved, failed: targets.length - saved };
    },
    removeSavedBefore: async days => {
      const limit = Date.now() - days * 24 * 3600 * 1000;
      const targets = [...map.values()].filter(row => row.status === 'saved' && Date.parse(row.createdAt) < limit);
      for (const row of targets) map.delete(row.id);
      return { removed: targets.length, bytes: targets.length * 1024 };
    },
  };
}

test('任务服务带上网关要的命名空间绑定与源码模式 Remote 标记', () => {
  const service = new MinimaxTasksService({ manager: async () => fakeManager([]) });
  assert.equal(service.typertRemote.namespace, TASKS_NAMESPACE);
  assert.equal(service.typertRemote.serviceKey, TASKS_NAMESPACE);
  assert.equal(service.typertRemote.service, service);
  const marker = Object.getOwnPropertyDescriptor(MinimaxTasksService.prototype, REMOTE_METHODS).value;
  assert.equal(marker.version, 1);
  assert.deepEqual(marker.methods.map(entry => entry.method), ['list', 'download', 'remove', 'clearInvalid', 'removeSavedBefore', 'retryFailedDownloads']);
  assert.ok(marker.methods.every(entry => entry.invocation.kind === 'direct'));
});

test('列出记录：不外传会话归属，带上能否下载与能否删除', async () => {
  const manager = fakeManager([
    task({ id: 'a' }),
    task({ id: 'b', status: 'generating', kind: 'video', model: 'MiniMax-H3' }),
    task({ id: 'c', status: 'failed' }),
    task({ id: 'd', status: 'download-failed', expiresAt: new Date(Date.now() - 1000).toISOString() }),
  ]);
  const answer = await new MinimaxTasksService({ manager: async () => manager }).list();
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.tasks.map(row => row.id), ['a', 'b', 'c', 'd']);
  assert.ok(answer.tasks.every(row => !('owner' in row)), '会话归属不外传');
  assert.deepEqual(answer.tasks.map(row => [row.canDownload, row.canDelete]), [[false, false], [true, false], [false, true], [true, true]]);
  assert.ok(answer.fetchedAt);
  // 上游原始下载地址只随设置页的记录给出。
  const withUrl = await new MinimaxTasksService({ manager: async () => fakeManager([task({ id: 'e', sources: [{ url: 'https://cdn.example/a.png?sig=1' }, {}] })]) }).list();
  assert.deepEqual(withUrl.tasks[0].downloadUrls, ['https://cdn.example/a.png?sig=1']);
});

test('手动取回、删除与清理失效记录', async () => {
  const manager = fakeManager([
    task({ id: 'a', status: 'generating', kind: 'video', model: 'MiniMax-H3' }),
    task({ id: 'b', status: 'failed' }),
    task({ id: 'c', status: 'submission-unknown' }),
  ]);
  const service = new MinimaxTasksService({ manager: async () => manager, abort: new AbortController() });
  const fetched = await service.download('a');
  assert.equal(fetched.ok, true);
  assert.equal(fetched.task.status, 'saved');
  assert.equal(fetched.task.canDownload, false);
  assert.equal((await service.remove('a')).ok, false, '已保存的记录不确认不能删');
  assert.equal((await service.remove('a', true)).ok, true, '确认后可以删');
  assert.equal((await service.remove('b')).ok, true);
  const cleared = await service.clearInvalid();
  assert.deepEqual(cleared, { ok: true, removed: 1 });
  assert.deepEqual([...manager.tasks.keys()], []);
  // 批量清理已保存记录
  const aging = fakeManager([task({ id: 'x', createdAt: new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString() }), task({ id: 'y' })]);
  const agingService = new MinimaxTasksService({ manager: async () => aging });
  assert.deepEqual(await agingService.removeSavedBefore(30), { ok: true, removed: 1, bytes: 1024 });
  assert.deepEqual([...aging.tasks.keys()], ['y']);
  assert.equal((await agingService.removeSavedBefore(0)).ok, false, '天数必须是正数');
  // 批量重试下载失败
  const retrying = fakeManager([task({ id: 'p', status: 'download-failed' }), task({ id: 'q', status: 'download-failed' }), task({ id: 'r' })]);
  assert.deepEqual(await new MinimaxTasksService({ manager: async () => retrying }).retryFailedDownloads(), { ok: true, retried: 2, saved: 2, failed: 0 });
});

test('宿主出错时回可读消息，不抛异常', async () => {
  const service = new MinimaxTasksService({ manager: async () => { throw new Error('媒体目录不可用'); } });
  for (const call of [service.list(), service.download('x'), service.remove('x'), service.clearInvalid()]) {
    const answer = await call;
    assert.equal(answer.ok, false);
    assert.match(answer.message, /媒体目录不可用/);
  }
});
