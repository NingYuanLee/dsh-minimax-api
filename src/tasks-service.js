// 设置页「多模态生成」区块的服务端一半。
//
// 任务记录与文件都在宿主进程里（前端拿不到密钥，也不该直接读磁盘），所以经 DSH 的 Typert 网关
// 暴露成 /api/minimaxTasks/<方法>：列出全部记录、手动取回结果、删除失效记录、清理全部失效记录。
// 方法签名里的参数名就是前端 payload.args 的键名。

/** 任务接口的命名空间，也是端点前缀（/api/minimaxTasks/list）。 */
export const TASKS_NAMESPACE = 'minimaxTasks';

/** 网关读取源码模式 Remote 标记时用的属性名。 */
const REMOTE_METHODS = '@deepseek-ai/dsh-typert-protocol/remote-methods';

const messageOf = error => (typeof error?.message === 'string' && error.message ? error.message : 'MiniMax 媒体任务操作失败');

/**
 * 把一条任务裁成前端要的字段：去掉会话归属，加上「能不能下载 / 能不能删除」和上游原始下载地址。
 * 原始下载地址可能带签名，所以只在设置页展示，不随工具结果交给模型。
 * @param {object} manager MediaManager 实例。
 * @param {object} task public() 的结果。
 * @returns {object} 前端展示用的任务。
 */
function viewOf(manager, task) {
  const raw = manager.tasks.get(task.id) || task;
  const { owner, ...rest } = task;
  const downloadUrls = manager.downloadUrls(raw);
  return { ...rest, canDownload: manager.canDownload(raw), canDelete: manager.canDelete(raw), ...(downloadUrls.length ? { downloadUrls } : {}) };
}

/**
 * 宿主侧的媒体任务服务。所有方法都不抛异常，失败时回 { ok: false, message }。
 */
export class MinimaxTasksService {
  /**
   * @param {{ manager: () => Promise<object>, abort?: AbortController }} runtime 插件运行时。
   */
  constructor(runtime) {
    this.runtime = runtime;
    // 网关按这个绑定找命名空间：namespace 必须与前端请求的命名空间一致。
    this.typertRemote = Object.freeze({ service: this, serviceKey: TASKS_NAMESPACE, namespace: TASKS_NAMESPACE });
  }

  /** 全部生成记录，按创建时间倒序。 */
  async list() {
    try {
      const manager = await this.runtime.manager();
      return { ok: true, tasks: manager.listAll().map(task => viewOf(manager, task)), fetchedAt: new Date().toISOString() };
    } catch (error) {
      return { ok: false, message: messageOf(error) };
    }
  }

  /** 手动取回一条任务的结果：还在生成就查询并下载，下载失败就重试下载。不会重新生成。 */
  async download(taskId) {
    try {
      const manager = await this.runtime.manager();
      const task = await manager.fetchAny(taskId, this.runtime.abort?.signal);
      return { ok: true, task: viewOf(manager, task) };
    } catch (error) {
      return { ok: false, message: messageOf(error) };
    }
  }

  /** 删除一条记录及其本地文件。失效记录直接删；已保存的记录要 force（前端二次确认后传 true）。 */
  async remove(taskId, force) {
    try {
      const manager = await this.runtime.manager();
      await manager.remove(taskId, { force: force === true });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: messageOf(error) };
    }
  }

  /** 清理全部失效记录，返回删除条数。 */
  async clearInvalid() {
    try {
      const manager = await this.runtime.manager();
      return { ok: true, removed: await manager.clearInvalid() };
    } catch (error) {
      return { ok: false, message: messageOf(error) };
    }
  }

  /** 批量重试下载失败的记录：只重试下载，不会重新生成；已过期的跳过。 */
  async retryFailedDownloads() {
    try {
      const manager = await this.runtime.manager();
      return { ok: true, ...(await manager.retryAllFailed(this.runtime.abort?.signal)) };
    } catch (error) {
      return { ok: false, message: messageOf(error) };
    }
  }

  /** 删除 N 天前创建的已保存记录（连同文件），返回条数与释放的字节数。 */
  async removeSavedBefore(days) {
    try {
      const manager = await this.runtime.manager();
      const daysNumber = Number(days);
      if (!Number.isFinite(daysNumber) || daysNumber <= 0) throw new Error('天数必须是正数');
      return { ok: true, ...(await manager.removeSavedBefore(daysNumber)) };
    } catch (error) {
      return { ok: false, message: messageOf(error) };
    }
  }
}

// 源码模式标记：声明这个原型上可直接调用的方法。
Object.defineProperty(MinimaxTasksService.prototype, REMOTE_METHODS, {
  configurable: true,
  value: Object.freeze({
    version: 1,
    methods: Object.freeze([
      Object.freeze({ method: 'list', invocation: Object.freeze({ kind: 'direct' }) }),
      Object.freeze({ method: 'download', invocation: Object.freeze({ kind: 'direct' }) }),
      Object.freeze({ method: 'remove', invocation: Object.freeze({ kind: 'direct' }) }),
      Object.freeze({ method: 'clearInvalid', invocation: Object.freeze({ kind: 'direct' }) }),
      Object.freeze({ method: 'removeSavedBefore', invocation: Object.freeze({ kind: 'direct' }) }),
      Object.freeze({ method: 'retryFailedDownloads', invocation: Object.freeze({ kind: 'direct' }) }),
    ]),
  }),
});
