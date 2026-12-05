import React, { useEffect, useRef, useState } from 'react';

const EFFORT_ORDER = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];
// MiniMax 没有公布按模型分档的思考强度，这里不预勾任何一档。
function defaultImageSupported(id) {
  return /(?:^|-)vl(?:$|-)/i.test(String(id || ''));
}
function defaultReasoningEfforts() {
  return [];
}

// 客户端 UI 字典：扁平 key → 文案，{name} 为模板参数。zh / en 的 key 集合必须完全一致。
// 与 dsh 官方 locale 服务注册为 minimaxApi 命名空间；组件里的 t 由槽位 locale 声明注入。
export const zh = {
  'tool.running': 'MiniMax · 正在执行 {tool}',
  'tool.errorPrefix': 'MiniMax · ',
  'tool.callFailed': '调用失败',
  'tool.models.title': 'MiniMax 模型目录 · {count} 个',
  'tool.models.empty': '无',
  'tool.categoryLine': '{category}：',
  'tool.category.chat': '对话',
  'tool.category.image': '图片',
  'tool.category.video': '视频',
  'tool.category.speech': '语音',
  'tool.category.music': '音乐',
  'tool.category.research': '研究',
  'tool.category.unknown': '未知',
  'tool.task': '任务：{id}',
  'tool.kind.image': '图片',
  'tool.kind.video': '视频',
  'tool.kind.speech': '语音',
  'tool.kind.music': '音乐',
  'tool.progress': '进度快照：{percent}%',
  'tool.openResult': '打开结果 · {name}',
  'tool.statusHint': '快照不会更新；用 minimax_media_status 查看原任务。',
  'tool.state.submitting': '提交中',
  'tool.state.generating': '生成中',
  'tool.state.downloading': '正在保存',
  'tool.state.saved': '已保存',
  'tool.state.failed': '失败',
  'tool.state.submissionUnknown': '提交结果未知，请勿重复生成',
  'tool.state.downloadFailed': '生成完成，保存失败，可重试下载',
  'media.loading': '正在加载媒体文件…',
  'media.playbackFailed': '无法播放，请用文件卡片在系统中打开。',
  'media.title': 'MiniMax 媒体播放',
  'provider.summary': 'MiniMax 提供商（只读）',
  'provider.title': 'MiniMax 提供商',
  'provider.notice': '只读。改配置请到「插件 → {pkg}」的设置页。',
  'provider.row.providerId': '提供商 ID',
  'provider.row.displayName': '显示名称',
  'provider.row.apiAddress': 'API 地址',
  'provider.row.apiKey': 'API Key',
  'provider.row.modelSource': '模型来源',
  'provider.row.configLocation': '详细配置位置',
  'provider.value.credentialStore': 'dsh 凭据库 · {ref}',
  'provider.value.modelSource': '上游 /v1/models 发现 + 本页显式配置',
  'provider.value.configLocation': '插件 → {pkg} → MiniMax API接入',
  'settings.connection': '连接',
  'settings.channelHint': '接入地址与协议已固定为官方 OpenAI 兼容通道（api.minimaxi.com/v1），无需配置。',
  'settings.apiKey': 'API Key',
  'settings.apiKeyPlaceholder': '留空沿用已存密钥',
  'settings.keyHint': '当前密钥：',
  'settings.credentialHint': '密钥写入 dsh 凭据库（{ref}），不写入配置。',
  'settings.action.getModels': '获取模型',
  'settings.action.gettingModels': '获取中…',
  'settings.action.saveConnection': '保存地址和密钥',
  'settings.action.saving': '保存中…',
  'settings.chatModels': '文本模型',
  'settings.chatHint': '这些模型会出现在模型选择器；媒体默认存到 ~/.dsh/plugins/dsh-minimax-api。',
  'settings.discoveredCount': '已获取 {count} 个模型。',
  'settings.chatEmptyHint': '先获取模型。',
  'settings.table.modelId': '模型 ID',
  'settings.table.displayName': '显示名称',
  'settings.table.images': '图片',
  'settings.table.context': '上下文',
  'settings.table.maxOutput': '最大输出',
  'settings.table.effort': '思考强度',
  'settings.table.selectModel': '选择模型',
  'settings.getModelsFirst': '先获取模型',
  'settings.table.noRows': '还没有配置行。',
  'settings.table.modelIdAria': '模型 ID {index}',
  'settings.table.displayNameAria': '显示名称 {index}',
  'settings.table.imagesAria': '支持图片 {index}',
  'settings.table.contextAria': '上下文 {index}',
  'settings.table.maxOutputAria': '最大输出 {index}',
  'settings.table.deleteRowAria': '删除第 {index} 行',
  'settings.action.addRow': '添加模型行',
  'settings.action.add': '添加',
  'settings.action.delete': '删除',
  'settings.action.saveChat': '保存文本模型',
  'settings.effort.unset': '未设置',
  'settings.effort.aria': '思考强度 {index}',
  'settings.effort.optionsAria': '思考强度选项 {index}',
  'settings.effort.levelAria': '思考强度 {level} {index}',
  'settings.writableBlocked': '配置被更高优先级层覆盖，不能在此修改。',
  'settings.tasks.title': '多模态生成',
  'settings.tasks.hint': '全部生成记录与状态。结果保存在插件的媒体目录，有效期内可以多次下载。生成失败、提交结果未知，或结果已生成但地址过期且没下载的记录算失效，可以删除；已保存的记录在详情里删除。',
  'settings.tasks.empty': '还没有生成记录。',
  'settings.tasks.loading': '正在读取生成记录…',
  'settings.tasks.failed': '读取失败：{message}',
  'settings.tasks.col.kind': '类型',
  'settings.tasks.col.model': '模型',
  'settings.tasks.col.status': '状态',
  'settings.tasks.col.prompt': '提示词',
  'settings.tasks.col.workspace': '工作区',
  'settings.tasks.col.created': '创建时间',
  'settings.tasks.col.remaining': '下载剩余',
  'settings.tasks.col.actions': '操作',
  'settings.tasks.filter.all': '全部',
  'settings.tasks.range.all': '全部时间',
  'settings.tasks.range.label': '选择时间段',
  'settings.tasks.range.from': '{from} 起',
  'settings.tasks.range.between': '{from} 至 {to}',
  'settings.tasks.range.monthTitle': '{year} 年 {month} 月',
  'settings.tasks.range.prev': '上个月',
  'settings.tasks.range.next': '下个月',
  'settings.tasks.range.clear': '清除',
  'settings.tasks.range.today': '今天',
  'settings.tasks.range.7d': '最近 7 天',
  'settings.tasks.range.30d': '最近 30 天',
  'settings.tasks.range.hint': '先点起始日期，再点结束日期',
  'settings.tasks.range.weekdays': '一,二,三,四,五,六,日',
  'settings.tasks.page.info': '第 {page} / {pages} 页',
  'settings.tasks.page.size': '每页条数',
  'settings.tasks.page.sizeOption': '{size} 条/页',
  'settings.tasks.page.prev': '上一页',
  'settings.tasks.page.next': '下一页',
  'settings.tasks.workspace.unknown': '未记录',
  'settings.tasks.params': '参数',
  'settings.tasks.count.all': '共 {total} 条',
  'settings.tasks.count.filtered': '筛选出 {shown} / 共 {total} 条',
  'settings.tasks.cleanup.title': '清理',
  'settings.tasks.cleanup.invalid': '失效记录',
  'settings.tasks.cleanup.hint': '失效记录指生成失败、提交中断、任务过期；已保存的记录删除后无法恢复。',
  'settings.tasks.savedCleanup.run': '一键批量删除',
  'settings.tasks.retryFailed.label': '下载失败的记录',
  'settings.tasks.retryFailed.button': '一键批量重试',
  'settings.tasks.message.retried': '重试了 {retried} 条：成功 {saved} 条，仍失败 {failed} 条。',
  'settings.tasks.noMatch': '没有符合筛选条件的记录。',
  'settings.tasks.endpointMissing': '宿主还没有这个接口：重启 DSH 后生效。',
  'settings.tasks.kind.image': '图片',
  'settings.tasks.kind.video': '视频',
  'settings.tasks.kind.speech': '语音',
  'settings.tasks.kind.music': '音乐',
  'settings.tasks.status.submitting': '提交中',
  'settings.tasks.status.generating': '生成中',
  'settings.tasks.status.downloading': '下载中',
  'settings.tasks.status.saved': '已保存',
  'settings.tasks.status.download-failed': '下载失败',
  'settings.tasks.status.failed': '生成失败',
  'settings.tasks.status.submission-unknown': '提交中断',
  'settings.tasks.status.expired': '任务过期',
  'settings.tasks.remaining.saved': '已保存到本地',
  'settings.tasks.remaining.expired': '已过期',
  'settings.tasks.remaining.left': '剩 {time}',
  'settings.tasks.remaining.unknown': '—',
  'settings.tasks.time.dh': '{days} 天 {hours} 小时',
  'settings.tasks.time.hm': '{hours} 小时 {minutes} 分',
  'settings.tasks.time.m': '{minutes} 分钟',
  'settings.tasks.action.download': '下载',
  'settings.tasks.action.delete': '删除',
  'settings.tasks.action.detail': '详情',
  'settings.tasks.action.redownload': '重新下载',
  'settings.tasks.action.openFolder': '打开文件夹',
  'settings.tasks.action.deleteSaved': '删除记录和文件',
  'settings.tasks.action.confirmDelete': '确认删除',
  'settings.tasks.delete.title': '删除已保存的记录',
  'settings.tasks.delete.text': '会删除这条记录和插件存储里的文件，删除后无法恢复。',
  'settings.tasks.message.folderFailed': '打不开文件夹（{message}），请手动打开：',
  'settings.tasks.detail.title': '生成记录详情',
  'settings.tasks.detail.status': '状态',
  'settings.tasks.detail.id': '任务 ID',
  'settings.tasks.detail.workspace': '工作区',
  'settings.tasks.detail.created': '时间',
  'settings.tasks.detail.updated': '更新于',
  'settings.tasks.detail.remaining': '下载剩余',
  'settings.tasks.detail.prompt': '提示词',
  'settings.tasks.detail.params': '参数',
  'settings.tasks.detail.files': '文件',
  'settings.tasks.detail.noFiles': '暂无文件',
  'settings.tasks.detail.downloadUrls': '原始下载地址',
  'settings.tasks.detail.downloadUrls.none': '无：这条记录的结果是接口直接返回的，没有上游地址',
  'settings.tasks.detail.downloadUrls.pending': '结果就绪后才有',
  'settings.tasks.detail.upstreamStatus': '上游状态',
  'settings.tasks.detail.close': '关闭',
  'settings.tasks.action.clear': '清理失效记录',
  'settings.tasks.autoClean.label': '自动清理失效记录',
  'settings.tasks.autoClean.off': '关闭',
  'settings.tasks.autoClean.days': '{days} 天前的',
  'settings.tasks.autoClean.saved': '已开启：自动清理 {days} 天前的失效记录。',
  'settings.tasks.autoClean.savedOff': '已关闭自动清理。',
  'settings.tasks.savedCleanup.label': '已保存的记录',
  'settings.tasks.savedCleanup.title': '清理已保存记录',
  'settings.tasks.savedCleanup.range': '保留时间',
  'settings.tasks.savedCleanup.confirm': '确认删除',
  'settings.tasks.savedCleanup.days': '{days} 天前的',
  'settings.tasks.message.confirmSaved': '将删除 {count} 条已保存记录（约 {size}）。',
  'settings.tasks.message.noneSaved': '没有符合条件的已保存记录。',
  'settings.tasks.message.clearedSaved': '已清理 {count} 条已保存记录，释放约 {size}。',
  'settings.tasks.action.refresh': '刷新',
  'settings.tasks.action.working': '处理中…',
  'settings.tasks.message.downloaded': '已取回，当前状态：{status}',
  'settings.tasks.message.removed': '已删除 1 条记录。',
  'settings.tasks.message.cleared': '已清理 {count} 条失效记录。',
  'settings.tasks.message.none': '没有失效记录。',
  'settings.capabilities': '能力',
  'settings.capabilities.hint': '仅本组件的能力。',
  'settings.cap.chatSummary': '对话与模型目录',
  'settings.cap.mediaSummary': '图片、视频、语音、音乐和语音转写',
  'settings.cap.seeMedia': '媒体工具属于组件 dsh-minimax-media。',
  'settings.cap.seeChat': '对话与模型目录属于组件 minimax-api。',
  'settings.cap.chat': '对话\n使用选择器里的 MiniMax 模型流式回复。',
  'settings.cap.models': 'minimax_models\n刷新模型清单；verify_key 检查地址与密钥。',
  'settings.cap.quota': 'minimax_quota\nM Plan 的 5 小时与周限额；仅订阅 Key。',
  'settings.cap.image': 'minimax_generate_image\n文生图，保存本地。',
  'settings.cap.imageEdit': 'minimax_edit_image\n按参考图编辑，保存本地。',
  'settings.cap.video': 'minimax_generate_video\n提交视频任务，用 minimax_media_status 取回。',
  'settings.cap.voices': 'minimax_list_voices\n列出可用音色。',
  'settings.cap.speech': 'minimax_speak\n同步 TTS，保存音频。',
  'settings.cap.speechLong': 'minimax_speak_long\n异步长文本 TTS，用任务 id 取回。',
  'settings.cap.transcribe': 'minimax_transcribe\n音频转文字。',
  'settings.cap.music': 'minimax_generate_music\n已退役，仅存量付费账号。',
  'settings.cap.status': 'minimax_media_status\n查询任务，就绪时保存。',
  'settings.cap.retry': 'minimax_media_retry_download\n重试下载。',
  'settings.cap.list': 'minimax_media_list\n本会话的媒体任务。',
  'settings.cap.watch': '后台查询\n视频任务提交后在后台查询；卡片不会自动刷新。',
  'settings.cap.player': '侧栏播放\n播放已保存的 MP4 / MP3 / WAV。',
  'settings.cap.unsupported': '不提供实时语音与 OAuth。',
  'settings.summary': 'MiniMax 连接与模型参数',
  'settings.load.missing': '没有已保存配置，显示默认值。',
  'settings.load.failed': '读取配置失败，显示默认值：{message}',
  'settings.keyFailure.blank': '不能只有空白；沿用已存密钥请留空。',
  'settings.keyFailure.charset': '密钥只能是可打印 ASCII，不能有空格、引号或换行。',
  'settings.credential.writeUnavailable': '当前页面保存不了密钥',
  'settings.credential.writeFailed': '凭据写入失败',
  'settings.discovery.unavailable': '当前页面没有模型发现接口，请用 minimax_models。',
  'settings.discovery.missingBaseUrl': '没有可用的 API 地址，无法获取模型。',
  'settings.discovery.invalidResponse': '获取模型失败：返回的不是模型列表。',
  'settings.discovery.found': '发现 {count} 个模型。',
  'settings.discovery.failed': '获取模型失败：{message}',
  'settings.validation.contextWindow': '{id}：上下文要写成 500K / 1M / 200000 这样的正数。',
  'settings.validation.maxTokens': '{id}：最大输出要写成 32K / 64K 这样的正数。',
  'settings.writeUnavailable': '当前页面写不了配置。',
  'settings.save.rejected': '未保存：检查权限、配置来源或其他窗口的更新。',
  'settings.save.failed': '保存失败，草稿已保留，请检查配置或重新加载。',
  'settings.save.addressPending': '地址已保存，正在写入密钥。',
  'settings.save.addressDone': '地址已保存。',
  'settings.save.keyFailed': '地址已保存，但密钥未写入：{message}',
  'settings.save.credentialDone': '地址和密钥已保存。密钥在凭据库（{ref}）。',
  'settings.save.needModels': '先点「获取模型」，或先选择一条文本模型。',
  'settings.save.chatCount': '已保存 {count} 条文本模型。',
  'settings.section.label': 'MiniMax API',
  'settings.providerTag': '插件 · dsh-minimax-api',
  'probe.testing': '测试中…',
  'probe.untested': '未测试',
  'probe.unavailable': '测试接口未注册，重启 DSH 后生效',
  'probe.ok': '连接正常 · {ms}ms',
  'probe.fail': '连接失败：{message}',
  'quota.title': 'MiniMax 用量',
  'quota.used': '已用 {percent}%',
  'quota.window5h': '5 小时限额',
  'quota.windowWeekly': '周限额',
  'quota.resetIn': '{duration}后重置',
  'quota.resetSoon': '即将重置',
  'quota.unitDays': '{count} 天',
  'quota.unitHours': '{count} 小时',
  'quota.unitMinutes': '{count} 分',
  'quota.refresh': '刷新',
  'quota.loading': '正在查询额度…',
  'quota.unavailable': '额度不可用',
  'quota.usedOf': '已用 {used} / {total}',
  'quota.unknown': '暂无数据',
  'quota.rowName': 'MiniMax 用量',
  'quota.short5h': '5h',
  'quota.shortWeekly': 'w',
  'quota.rowValue': '{short5h} {percent5h} · {shortWeekly} {percentWeekly}',
  'quota.openDetail': '查看 MiniMax 用量明细',
  'quota.settingsHint': 'M Plan 的 5 小时与周限额；只支持订阅 Key。',
  'quota.noSubscription': '当前 API Key 没有 M Plan 额度，按量付费 Key 不适用。',
  'error.unknown': '未知错误',
};

export const en = {
  'tool.running': 'MiniMax · Running {tool}',
  'tool.errorPrefix': 'MiniMax · ',
  'tool.callFailed': 'Call failed',
  'tool.models.title': 'MiniMax model catalog · {count}',
  'tool.models.empty': 'None',
  'tool.categoryLine': '{category}:',
  'tool.category.chat': 'Chat',
  'tool.category.image': 'Images',
  'tool.category.video': 'Video',
  'tool.category.speech': 'Speech',
  'tool.category.music': 'Music',
  'tool.category.research': 'Research',
  'tool.category.unknown': 'Other',
  'tool.task': 'Task: {id}',
  'tool.kind.image': 'Image',
  'tool.kind.video': 'Video',
  'tool.kind.speech': 'Speech',
  'tool.kind.music': 'Music',
  'tool.progress': 'Progress snapshot: {percent}%',
  'tool.openResult': 'Open result · {name}',
  'tool.statusHint': 'Snapshot only; call minimax_media_status for the original task.',
  'tool.state.submitting': 'Submitting',
  'tool.state.generating': 'Generating',
  'tool.state.downloading': 'Saving',
  'tool.state.saved': 'Saved',
  'tool.state.failed': 'Failed',
  'tool.state.submissionUnknown': 'Submission status unknown; do not generate again',
  'tool.state.downloadFailed': 'Generated; saving failed. You can retry the download',
  'media.loading': 'Loading media file…',
  'media.playbackFailed': 'Cannot play here; open it from the file card in a system app.',
  'media.title': 'MiniMax media player',
  'provider.summary': 'MiniMax provider (read-only)',
  'provider.title': 'MiniMax provider',
  'provider.notice': 'Read-only. Change settings under "Plugins → {pkg}".',
  'provider.row.providerId': 'Provider ID',
  'provider.row.displayName': 'Display name',
  'provider.row.apiAddress': 'API address',
  'provider.row.apiKey': 'API key',
  'provider.row.modelSource': 'Model source',
  'provider.row.configLocation': 'Detailed config location',
  'provider.value.credentialStore': 'dsh credential store · {ref}',
  'provider.value.modelSource': 'Upstream /v1/models discovery + explicit configuration on this page',
  'provider.value.configLocation': 'Plugins → {pkg} → MiniMax API Access',
  'settings.connection': 'Connection',
  'settings.channelHint': 'The address and protocol are fixed to the official OpenAI-compatible channel (api.minimaxi.com/v1); no configuration is needed.',
  'settings.apiKey': 'API key',
  'settings.apiKeyPlaceholder': 'Leave blank to keep the saved key',
  'settings.keyHint': 'Current key: ',
  'settings.credentialHint': 'The key is stored in the dsh credential store ({ref}), not in the config file.',
  'settings.action.getModels': 'Get models',
  'settings.action.gettingModels': 'Getting models…',
  'settings.action.saveConnection': 'Save address and key',
  'settings.action.saving': 'Saving…',
  'settings.chatModels': 'Text models',
  'settings.chatHint': 'These models appear in the picker; media defaults to ~/.dsh/plugins/dsh-minimax-api.',
  'settings.discoveredCount': '{count} models fetched.',
  'settings.chatEmptyHint': 'Fetch models first.',
  'settings.table.modelId': 'Model ID',
  'settings.table.displayName': 'Display name',
  'settings.table.images': 'Images',
  'settings.table.context': 'Context',
  'settings.table.maxOutput': 'Max output',
  'settings.table.effort': 'Reasoning effort',
  'settings.table.selectModel': 'Select model',
  'settings.getModelsFirst': 'Get models first',
  'settings.table.noRows': 'No rows configured yet.',
  'settings.table.modelIdAria': 'Model ID {index}',
  'settings.table.displayNameAria': 'Display name {index}',
  'settings.table.imagesAria': 'Supports images {index}',
  'settings.table.contextAria': 'Context {index}',
  'settings.table.maxOutputAria': 'Max output {index}',
  'settings.table.deleteRowAria': 'Delete row {index}',
  'settings.action.addRow': 'Add model row',
  'settings.action.add': 'Add',
  'settings.action.delete': 'Delete',
  'settings.action.saveChat': 'Save text models',
  'settings.effort.unset': 'Not set',
  'settings.effort.aria': 'Reasoning effort {index}',
  'settings.effort.optionsAria': 'Reasoning effort options {index}',
  'settings.effort.levelAria': 'Reasoning effort {level} {index}',
  'settings.writableBlocked': 'Overridden by a higher-priority layer; cannot be edited here.',
  'settings.tasks.title': 'Multimodal generation',
  'settings.tasks.hint': 'Every generation record with its status. Results are kept in the plugin media directory and can be downloaded again while the upstream link is valid. A record is invalid when generation failed, the submission outcome is unknown, or the result was ready but the link expired before it was downloaded; invalid records can be deleted, and saved records are deleted from the details dialog.',
  'settings.tasks.empty': 'No generation records yet.',
  'settings.tasks.loading': 'Loading generation records…',
  'settings.tasks.failed': 'Failed to load: {message}',
  'settings.tasks.col.kind': 'Type',
  'settings.tasks.col.model': 'Model',
  'settings.tasks.col.status': 'Status',
  'settings.tasks.col.prompt': 'Prompt',
  'settings.tasks.col.workspace': 'Workspace',
  'settings.tasks.col.created': 'Created',
  'settings.tasks.col.remaining': 'Download left',
  'settings.tasks.col.actions': 'Actions',
  'settings.tasks.filter.all': 'All',
  'settings.tasks.range.all': 'All time',
  'settings.tasks.range.label': 'Select date range',
  'settings.tasks.range.from': 'From {from}',
  'settings.tasks.range.between': '{from} to {to}',
  'settings.tasks.range.monthTitle': '{year}-{month}',
  'settings.tasks.range.prev': 'Previous month',
  'settings.tasks.range.next': 'Next month',
  'settings.tasks.range.clear': 'Clear',
  'settings.tasks.range.today': 'Today',
  'settings.tasks.range.7d': 'Last 7 days',
  'settings.tasks.range.30d': 'Last 30 days',
  'settings.tasks.range.hint': 'Pick a start date, then an end date',
  'settings.tasks.range.weekdays': 'Mo,Tu,We,Th,Fr,Sa,Su',
  'settings.tasks.page.info': 'Page {page} of {pages}',
  'settings.tasks.page.size': 'Rows per page',
  'settings.tasks.page.sizeOption': '{size} / page',
  'settings.tasks.page.prev': 'Previous',
  'settings.tasks.page.next': 'Next',
  'settings.tasks.workspace.unknown': 'Not recorded',
  'settings.tasks.params': 'Parameters',
  'settings.tasks.count.all': 'All {total} records',
  'settings.tasks.count.filtered': 'Showing {shown} of {total} records',
  'settings.tasks.cleanup.title': 'Cleanup',
  'settings.tasks.cleanup.invalid': 'Invalid records',
  'settings.tasks.cleanup.hint': 'Invalid records are generation failed, submission interrupted or task expired; a deleted saved record cannot be recovered.',
  'settings.tasks.savedCleanup.run': 'Bulk delete',
  'settings.tasks.retryFailed.label': 'Failed downloads',
  'settings.tasks.retryFailed.button': 'Bulk retry',
  'settings.tasks.message.retried': 'Retried {retried}: {saved} saved, {failed} still failing.',
  'settings.tasks.noMatch': 'No records match the filters.',
  'settings.tasks.endpointMissing': 'The host does not have this endpoint yet: restart DSH to load it.',
  'settings.tasks.kind.image': 'Image',
  'settings.tasks.kind.video': 'Video',
  'settings.tasks.kind.speech': 'Speech',
  'settings.tasks.kind.music': 'Music',
  'settings.tasks.status.submitting': 'Submitting',
  'settings.tasks.status.generating': 'Generating',
  'settings.tasks.status.downloading': 'Downloading',
  'settings.tasks.status.saved': 'Saved',
  'settings.tasks.status.download-failed': 'Download failed',
  'settings.tasks.status.failed': 'Generation failed',
  'settings.tasks.status.submission-unknown': 'Submission interrupted',
  'settings.tasks.status.expired': 'Task expired',
  'settings.tasks.remaining.saved': 'Saved locally',
  'settings.tasks.remaining.expired': 'Expired',
  'settings.tasks.remaining.left': '{time} left',
  'settings.tasks.remaining.unknown': '—',
  'settings.tasks.time.dh': '{days}d {hours}h',
  'settings.tasks.time.hm': '{hours}h {minutes}m',
  'settings.tasks.time.m': '{minutes}m',
  'settings.tasks.action.download': 'Download',
  'settings.tasks.action.delete': 'Delete',
  'settings.tasks.action.detail': 'Details',
  'settings.tasks.action.redownload': 'Redownload',
  'settings.tasks.action.openFolder': 'Open folder',
  'settings.tasks.action.deleteSaved': 'Delete record and files',
  'settings.tasks.action.confirmDelete': 'Confirm delete',
  'settings.tasks.delete.title': 'Delete saved record',
  'settings.tasks.delete.text': 'This deletes the record and the files in the plugin storage. It cannot be undone.',
  'settings.tasks.message.folderFailed': 'Could not open the folder ({message}); open it manually: ',
  'settings.tasks.detail.title': 'Generation record details',
  'settings.tasks.detail.status': 'Status',
  'settings.tasks.detail.id': 'Task ID',
  'settings.tasks.detail.workspace': 'Workspace',
  'settings.tasks.detail.created': 'Time',
  'settings.tasks.detail.updated': 'updated',
  'settings.tasks.detail.remaining': 'Download left',
  'settings.tasks.detail.prompt': 'Prompt',
  'settings.tasks.detail.params': 'Parameters',
  'settings.tasks.detail.files': 'Files',
  'settings.tasks.detail.noFiles': 'No files yet',
  'settings.tasks.detail.downloadUrls': 'Original download URL',
  'settings.tasks.detail.downloadUrls.none': 'None: the result came back inline from the API, so there is no upstream URL',
  'settings.tasks.detail.downloadUrls.pending': 'Available once the result is ready',
  'settings.tasks.detail.upstreamStatus': 'Upstream status',
  'settings.tasks.detail.close': 'Close',
  'settings.tasks.action.clear': 'Clear invalid records',
  'settings.tasks.autoClean.label': 'Auto-clear invalid records',
  'settings.tasks.autoClean.off': 'Off',
  'settings.tasks.autoClean.days': 'Older than {days} days',
  'settings.tasks.autoClean.saved': 'Enabled: invalid records older than {days} days are cleared automatically.',
  'settings.tasks.autoClean.savedOff': 'Automatic cleanup disabled.',
  'settings.tasks.savedCleanup.label': 'Saved records',
  'settings.tasks.savedCleanup.title': 'Clean saved records',
  'settings.tasks.savedCleanup.range': 'Delete records older than',
  'settings.tasks.savedCleanup.confirm': 'Confirm delete',
  'settings.tasks.savedCleanup.days': '{days} days',
  'settings.tasks.message.confirmSaved': '{count} saved records (about {size}) will be deleted.',
  'settings.tasks.message.noneSaved': 'No saved records match.',
  'settings.tasks.message.clearedSaved': 'Cleaned {count} saved records and freed about {size}.',
  'settings.tasks.action.refresh': 'Refresh',
  'settings.tasks.action.working': 'Working…',
  'settings.tasks.message.downloaded': 'Fetched; current status: {status}',
  'settings.tasks.message.removed': 'Deleted 1 record.',
  'settings.tasks.message.cleared': 'Cleared {count} invalid records.',
  'settings.tasks.message.none': 'No invalid records.',
  'settings.capabilities': 'Capabilities',
  'settings.capabilities.hint': 'Only this component\'s capabilities.',
  'settings.cap.chatSummary': 'Chat and model catalog',
  'settings.cap.mediaSummary': 'Image, video, speech, music, and transcription',
  'settings.cap.seeMedia': 'Media tools belong to the dsh-minimax-media component.',
  'settings.cap.seeChat': 'Chat and the model catalog belong to the minimax-api component.',
  'settings.cap.chat': 'Chat\nStreams replies from the MiniMax model in the picker.',
  'settings.cap.models': 'minimax_models\nRefreshes the catalog; verify_key checks the address and key.',
  'settings.cap.quota': 'minimax_quota\nM Plan 5-hour and weekly usage; subscription keys only.',
  'settings.cap.image': 'minimax_generate_image\nText to image, saved locally.',
  'settings.cap.imageEdit': 'minimax_edit_image\nEdit from a reference image, saved locally.',
  'settings.cap.video': 'minimax_generate_video\nSubmits a video task; fetch it with minimax_media_status.',
  'settings.cap.voices': 'minimax_list_voices\nLists available voices.',
  'settings.cap.speech': 'minimax_speak\nSynchronous TTS, saved locally.',
  'settings.cap.speechLong': 'minimax_speak_long\nAsynchronous long-form TTS; fetch by task id.',
  'settings.cap.transcribe': 'minimax_transcribe\nSpeech to text.',
  'settings.cap.music': 'minimax_generate_music\nRetired; existing paid accounts only.',
  'settings.cap.status': 'minimax_media_status\nChecks a task and saves it when ready.',
  'settings.cap.retry': 'minimax_media_retry_download\nRetries the download.',
  'settings.cap.list': 'minimax_media_list\nMedia tasks in this session.',
  'settings.cap.watch': 'Background poll\nVideo tasks are polled after submit; the card does not refresh.',
  'settings.cap.player': 'Sidebar player\nPlays saved MP4 / MP3 / WAV.',
  'settings.cap.unsupported': 'Live voice and OAuth are not provided.',
  'settings.summary': 'MiniMax connection and model parameters',
  'settings.load.missing': 'No saved configuration; showing defaults.',
  'settings.load.failed': 'Failed to read the configuration; showing defaults: {message}',
  'settings.keyFailure.blank': 'Cannot be whitespace only; leave blank to keep the saved key.',
  'settings.keyFailure.charset': 'The key must be printable ASCII only, with no spaces, quotes, or line breaks.',
  'settings.credential.writeUnavailable': 'This page cannot save the key',
  'settings.credential.writeFailed': 'Failed to write the credential',
  'settings.discovery.unavailable': 'Model discovery is not available here; use the minimax_models tool.',
  'settings.discovery.missingBaseUrl': 'No API address yet, so models cannot be fetched.',
  'settings.discovery.invalidResponse': 'Failed to fetch models: the response was not a model list.',
  'settings.discovery.found': '{count} models found.',
  'settings.discovery.failed': 'Failed to fetch models: {message}',
  'settings.validation.contextWindow': '{id}: Context must be a positive number such as 500K / 1M / 200000.',
  'settings.validation.maxTokens': '{id}: Max output must be a positive number such as 32K / 64K.',
  'settings.writeUnavailable': 'This page cannot write configuration.',
  'settings.save.rejected': 'Not saved: check permissions, configuration source, or another window\'s update.',
  'settings.save.failed': 'Save failed. The draft is preserved; check the configuration or reload the page.',
  'settings.save.addressPending': 'Address saved. Writing the key…',
  'settings.save.addressDone': 'Address saved.',
  'settings.save.keyFailed': 'Address saved, but the key was not written: {message}',
  'settings.save.credentialDone': 'Address and key saved. The key is in the credential store ({ref}).',
  'settings.save.needModels': 'Click "Get models" first, or select a text model first.',
  'settings.save.chatCount': 'Saved {count} text models.',
  'settings.section.label': 'MiniMax API',
  'settings.providerTag': 'Plugin · dsh-minimax-api',
  'probe.testing': 'Testing…',
  'probe.untested': 'Not tested',
  'probe.unavailable': 'Test endpoint is not registered yet; restart DSH',
  'probe.ok': 'Connected · {ms}ms',
  'probe.fail': 'Failed: {message}',
  'quota.title': 'MiniMax usage',
  'quota.used': '{percent}% used',
  'quota.window5h': '5-hour limit',
  'quota.windowWeekly': 'Weekly limit',
  'quota.resetIn': 'Resets in {duration}',
  'quota.resetSoon': 'Resets soon',
  'quota.unitDays': '{count}d',
  'quota.unitHours': '{count}h',
  'quota.unitMinutes': '{count}m',
  'quota.refresh': 'Refresh',
  'quota.loading': 'Checking quota…',
  'quota.unavailable': 'Quota unavailable',
  'quota.usedOf': '{used} of {total} used',
  'quota.unknown': 'No data',
  'quota.rowName': 'MiniMax usage',
  'quota.short5h': '5h',
  'quota.shortWeekly': 'w',
  'quota.rowValue': '{short5h} {percent5h} · {shortWeekly} {percentWeekly}',
  'quota.openDetail': 'Show MiniMax usage details',
  'quota.settingsHint': 'M Plan 5-hour and weekly limits; subscription keys only.',
  'quota.noSubscription': 'This API key has no M Plan quota; pay-as-you-go keys do not apply.',
  'error.unknown': 'Unknown error',
};

// 生成一个带 {name} 插值的翻译函数；缺 key 时回显 key（与官方 t 行为一致）。
export function createT(dict) {
  const table = dict || {};
  return function translate(key, params) {
    const template = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key;
    if (typeof template !== 'string') return key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
  };
}
// 组件没有拿到框架注入的 t 时（旧宿主/测试）回退中文，保持现有界面不变。
const zhT = createT(zh);

export const inject = ['slots', 'documentPreviews', 'remote', 'remote.llm', 'remote.settings', 'remote.credentials', 'locale'];
const h = React.createElement;
const MEDIA_ID = 'dsh-minimax-api/media-preview';
// 输入框里的用量组件的槽位 id（同一插槽下的唯一标识）。
const QUOTA_ID = 'dsh-minimax-api/quota';
// 模型选择器里的提供商 id：插件注册的路由名。只有选中该提供商的模型才显示用量。
const MINIMAX_PROVIDER_ID = 'minimax-api';
// 设置命名空间 = MiniMax API Access 这一行在 profile 里的实例 id（cordis.patch.yml 的 - id:）。
const SETTINGS_NS = 'minimax-api';
// 包名 = 插件管理器里「插件包」那一行的标识，槽位 key 用的是它
const PKG_NAME = 'dsh-minimax-api';
// provider 路由名 = 后端注册的可配置提供商 id，只读页按它显示。
const PROVIDER_ID = 'minimax-api';
// 设置页与只读页里显示的提供商名称。
const PROVIDER_NAME = 'MiniMax';
// 接入地址与协议固定在插件后端（src/catalog.js 的 FIXED_BASE_URL / FIXED_API），
// 设置页不再提供地址与协议选项，这里只用于只读展示。
const DEFAULT_BASE_URL = 'https://api.minimaxi.com/v1';
function readSettingsEntry(found) {
  const payload = found?.ok ? found.value : found;
  const listed = Array.isArray(payload) ? payload : payload?.namespaces;
  const entry = Array.isArray(listed) ? listed.find(row => row?.ns === SETTINGS_NS) : listed?.[SETTINGS_NS];
  const next = entry?.value || entry;
  if (!next || typeof next !== 'object' || !(next.connection || next.media || next.modelOverrides)) return null;
  return { value: next, revision: entry?.revision ?? 0 };
}
function discoveryErrorText(t, message) {
  if (typeof message === 'string' && /provider route or a baseURL/.test(message)) return t('settings.discovery.missingBaseUrl');
  return message;
}
const STATE_KEYS = {
  submitting: 'tool.state.submitting', generating: 'tool.state.generating', downloading: 'tool.state.downloading', saved: 'tool.state.saved',
  failed: 'tool.state.failed', 'submission-unknown': 'tool.state.submissionUnknown',
  'download-failed': 'tool.state.downloadFailed',
};
function stateText(t, status) {
  const key = STATE_KEYS[status];
  return key ? t(key) : status;
}
const KIND_KEYS = { image: 'tool.kind.image', video: 'tool.kind.video', speech: 'tool.kind.speech', music: 'tool.kind.music' };
function kindText(t, kind) {
  const key = KIND_KEYS[kind];
  return key ? t(key) : (kind || 'MiniMax');
}
function statusTone(status) {
  if (status === 'saved') return 'success';
  if (status === 'failed' || status === 'submission-unknown' || status === 'download-failed') return 'danger';
  return 'neutral';
}
const snap = {
  stack: { display: 'grid', gap: 8 },
  card: { display: 'grid', gap: 8, padding: '12px 14px', color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-2, transparent)', border: '0.5px solid var(--dsw-alias-border-l3, var(--border-color, #8885))', borderRadius: 'var(--dsw-radius-lg, 16px)' },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { margin: 0, fontSize: 13, fontWeight: 600, lineHeight: 1.4 },
  pill: { flex: 'none', fontSize: 11, lineHeight: '18px', padding: '0 8px', borderRadius: 999, border: '0.5px solid var(--dsw-alias-border-l2, #8885)' },
  meta: { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: 12, lineHeight: 1.4 },
  id: { margin: 0, color: 'var(--dsw-alias-label-tertiary)', fontSize: 11, lineHeight: 1.4, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', overflowWrap: 'anywhere' },
  track: { height: 4, borderRadius: 999, overflow: 'hidden', background: 'var(--dsw-alias-fill-l2, #8882)' },
  fill: { display: 'block', height: '100%', borderRadius: 999, background: 'var(--dsw-alias-brand-primary, currentColor)' },
  files: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  file: { height: 28, padding: '0 10px', font: 'inherit', fontSize: 12, color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-1, transparent)', border: '0.5px solid var(--dsw-alias-border-l2, #8885)', borderRadius: 'var(--dsw-radius-sm, 8px)' },
  hint: { margin: 0, color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: 1.5 },
  error: { margin: 0, color: 'var(--dsw-alias-state-error-primary, #c62828)', fontSize: 12, lineHeight: 1.5 },
  alert: { padding: '10px 12px', borderRadius: 'var(--dsw-radius-lg, 16px)', border: '0.5px solid var(--dsw-alias-state-error-primary, #c62828)', color: 'var(--dsw-alias-state-error-primary, #c62828)', fontSize: 13 },
  running: { padding: '10px 12px', borderRadius: 'var(--dsw-radius-lg, 16px)', color: 'var(--dsw-alias-label-secondary)', fontSize: 13 },
};
function pillStyle(tone) {
  if (tone === 'success') return { ...snap.pill, color: 'var(--dsw-alias-state-success-primary, #1b7f4a)', borderColor: 'var(--dsw-alias-state-success-primary, #1b7f4a)' };
  if (tone === 'danger') return { ...snap.pill, color: 'var(--dsw-alias-state-error-primary, #c62828)', borderColor: 'var(--dsw-alias-state-error-primary, #c62828)' };
  return { ...snap.pill, color: 'var(--dsw-alias-label-secondary)' };
}
function SnapshotTask({ task, openFile, t }) {
  const percent = Number.isFinite(task.progress) ? Math.max(0, Math.min(100, task.progress)) : null;
  const files = Array.isArray(task.files) ? task.files : [];
  return h('article', { style: snap.card },
    h('div', { style: snap.head },
      h('p', { style: snap.title }, kindText(t, task.kind)),
      h('span', { style: pillStyle(statusTone(task.status)) }, stateText(t, task.status))),
    task.model ? h('p', { style: snap.meta }, task.model) : null,
    percent === null ? null : h('div', null,
      h('div', { style: snap.track, 'aria-hidden': 'true' }, h('div', { style: { ...snap.fill, width: percent + '%' } })),
      h('p', { style: { ...snap.meta, marginTop: 6 } }, t('tool.progress', { percent }))),
    h('p', { style: snap.id }, t('tool.task', { id: task.id })),
    task.error ? h('p', { role: 'alert', style: snap.error }, typeof task.error === 'string' ? task.error : JSON.stringify(task.error)) : null,
    files.length ? h('div', { style: snap.files }, ...files.map(file => {
      const name = String(file.path || '').split(/[\\/]/).pop();
      return h('button', { key: file.path, type: 'button', disabled: !openFile, onClick: () => openFile?.(file.path), style: { ...snap.file, cursor: openFile ? 'pointer' : 'default' } }, t('tool.openResult', { name }));
    })) : null,
    ['generating', 'submitting'].includes(task.status) ? h('p', { style: snap.hint }, t('tool.statusHint')) : null);
}
function fileName(path) {
  return String(path || '').split(/[\\/]/).pop();
}
function SavedFiles({ files, openFile }) {
  return h('div', { style: snap.files }, ...files.map(file => h('button', {
    key: file.path, type: 'button', disabled: !openFile, onClick: () => openFile?.(file.path),
    style: { ...snap.file, cursor: openFile ? 'pointer' : 'default' },
  }, fileName(file.path))));
}
const tools = ['minimax_models', 'minimax_quota', 'minimax_generate_image', 'minimax_edit_image', 'minimax_generate_video', 'minimax_list_voices', 'minimax_speak', 'minimax_speak_long', 'minimax_generate_music', 'minimax_transcribe', 'minimax_media_status', 'minimax_media_retry_download', 'minimax_media_list'];

export function resultValue(block) {
  try { return JSON.parse((block?.content || []).filter(x => x.type === 'text').map(x => x.text).join('\n')); }
  catch { return undefined; }
}

export function MinimaxToolCard({ toolName, phase, block, openFile, t = zhT }) {
  if (phase !== 'result') return h('div', { role: 'status', style: snap.running }, t('tool.running', { tool: toolName }));
  const value = resultValue(block);
  const tasks = Array.isArray(value) ? value : value?.id ? [value] : [];
  if (!value || block?.isError) return h('div', { role: 'alert', style: snap.alert }, t('tool.errorPrefix') + (block?.content?.filter(x => x.type === 'text').map(x => x.text).join('\n') || t('tool.callFailed')));
  if (value.models) return h('details', { style: snap.card }, h('summary', null, t('tool.models.title', { count: value.models.length })),
    value.error ? h('p', { role: 'alert', style: snap.error }, value.error) : null,
    ...['chat', 'image', 'video', 'speech', 'music', 'research', 'unknown'].map(category => h('div', { key: category }, h('strong', null, t('tool.categoryLine', { category: t('tool.category.' + category) })), value.models.filter(x => x.category === category).map(x => x.id).join('、') || t('tool.models.empty'))));
  return h('div', { style: snap.stack },
    ...tasks.map(task => {
      const files = Array.isArray(task.files) ? task.files : [];
      if (task.status === 'saved' && files.length) return h(SavedFiles, { key: task.id, files, openFile });
      return h(SnapshotTask, { key: task.id, task, openFile, t });
    }),
    tasks.length ? null : h('pre', { style: { whiteSpace: 'pre-wrap', margin: 0 } }, JSON.stringify(value, null, 2)));
}

export function MediaPreview({ content, t = zhT }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  const data = content?.kind === 'bytes' ? content.data : undefined;
  useEffect(() => {
    if (!data) { setUrl(null); return; }
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const audio = bytes.length >= 3 && ((bytes[0] === 0x49 && bytes[1] === 0x44) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) || (bytes[0] === 0x52 && bytes[1] === 0x49));
    const objectUrl = URL.createObjectURL(new Blob([bytes], { type: audio ? (bytes[0] === 0x52 ? 'audio/wav' : 'audio/mpeg') : 'video/mp4' }));
    setUrl({ value: objectUrl, audio }); setFailed(false);
    return () => URL.revokeObjectURL(objectUrl);
  }, [data]);
  if (!url) return h('p', { role: 'status' }, t('media.loading'));
  return h('div', { style: { padding: 16 } },
    failed ? h('p', { role: 'alert' }, t('media.playbackFailed')) : null,
    h(url.audio ? 'audio' : 'video', { src: url.value, controls: true, preload: 'metadata', onError: () => setFailed(true), style: { width: '100%', maxHeight: '75vh' } }));
}

const KEY_REF = 'MINIMAX_API_KEY';
const ui = {
  page: { width: '100%', minWidth: 0, maxWidth: 860, display: 'grid', gap: 16, color: 'var(--dsw-alias-label-primary)' },
  card: { border: '0.5px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l4))', background: 'var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2))', borderRadius: 'var(--dsw-radius-xl, 20px)', padding: 16, minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 },
  title: { margin: 0, fontSize: 14, fontWeight: 600 },
  titleRow: { display: 'flex', alignItems: 'center', gap: 6, margin: 0, fontSize: 14, fontWeight: 600 },
  hint: { margin: 0, color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: 1.5 },
  label: { display: 'grid', gap: 6, color: 'var(--dsw-alias-label-secondary)', fontSize: 12 },
  control: { height: 36, boxSizing: 'border-box', font: 'inherit', fontSize: 13, padding: '0 12px', color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-1)', border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-md, 12px)' },
  button: { height: 32, padding: '0 14px', font: 'inherit', fontSize: 13, color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-1)', border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-sm, 8px)', cursor: 'pointer' },
  danger: { height: 32, padding: '0 14px', font: 'inherit', fontSize: 13, color: 'var(--dsw-alias-state-error-primary, #c62828)', background: 'var(--dsw-alias-bg-layer-1)', border: '0.5px solid var(--dsw-alias-state-error-primary, #c62828)', borderRadius: 'var(--dsw-radius-sm, 8px)', cursor: 'pointer' },
  primary: { height: 32, padding: '0 14px', font: 'inherit', fontSize: 13, color: 'var(--dsw-alias-bg-base, #fff)', background: 'var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary))', border: 0, borderRadius: 'var(--dsw-radius-sm, 8px)', cursor: 'pointer' },
  row: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 12 },
  head: { textAlign: 'left', padding: '8px 6px', color: 'var(--dsw-alias-label-tertiary)', fontWeight: 500, borderBottom: '0.5px solid var(--dsw-alias-border-l3)' },
  status: { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: 12 },
  alert: { margin: 0, color: 'var(--dsw-alias-state-error-primary)', fontSize: 12 },
};
// 设置页各分区标题的小图标；统一用 currentColor 描边，跟随主题。
function SectionIcon({ kind }) {
  const props = { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', style: { flex: 'none', color: 'var(--dsw-alias-label-secondary)' } };
  if (kind === 'connection') return h('svg', props, h('path', { d: 'M6.2 9.8l3.6-3.6M7.4 4.6l.9-.9a2.1 2.1 0 013 3l-.9.9M8.6 11.4l-.9.9a2.1 2.1 0 01-3-3l.9-.9' }));
  if (kind === 'quota') return h('svg', props, h('path', { d: 'M2.6 11.4a6 6 0 1 1 10.8 0' }), h('path', { d: 'M8 8.6l2.8-3' }));
  if (kind === 'tasks') return h('svg', props, h('rect', { x: 2.5, y: 3, width: 11, height: 10, rx: 1.5 }), h('path', { d: 'M5 6h6M5 8.4h6M5 10.8h3.6' }));
  return h('svg', props, h('path', { d: 'M3 4.4A1.4 1.4 0 014.4 3h7.2A1.4 1.4 0 0113 4.4v5.2a1.4 1.4 0 01-1.4 1.4H7l-2.8 2v-2H4.4A1.4 1.4 0 013 9.6z' }));
}

// 与官方模型配置同一套写法：密钥写进 dsh 凭据库（credentials/set），
// 配置里只保留引用名 apiKeyEnv；输入框 type=password，草稿留空表示沿用已存密钥。
const LEGAL_API_KEY = /^[\x21-\x7E]+$/;
function keyFailureOf(draft, t) {
  if (draft.length === 0) return undefined;
  const value = draft.trim();
  if (value.length === 0) return t('settings.keyFailure.blank');
  if (!LEGAL_API_KEY.test(value)) return t('settings.keyFailure.charset');
  return undefined;
}

const SIZE_UNITS = { '': 1, k: 1000, m: 1000000 };
// 思考强度是模型覆盖项里可选的档位；MiniMax 没有公开按模型分档的默认值，所以默认全不勾。
const ALL_EFFORTS = EFFORT_ORDER;
// 选中的档位在顺序上连续时写成「最低-最高」省地方；不连续就逐个列出。
function effortSummary(selected) {
  const ordered = ALL_EFFORTS.filter(level => selected.includes(level));
  if (ordered.length < 2) return ordered.join('|');
  const first = ALL_EFFORTS.indexOf(ordered[0]);
  const contiguous = ordered.every((level, index) => ALL_EFFORTS.indexOf(level) === first + index);
  return contiguous ? ordered[0] + '-' + ordered.at(-1) : ordered.join('|');
}
const CHAT_CAPABILITY_KEYS = ['settings.cap.chat', 'settings.cap.models', 'settings.cap.quota', 'settings.cap.seeMedia'];
const MEDIA_CAPABILITY_KEYS = ['settings.cap.image', 'settings.cap.imageEdit', 'settings.cap.video', 'settings.cap.voices', 'settings.cap.speech', 'settings.cap.speechLong', 'settings.cap.transcribe', 'settings.cap.music', 'settings.cap.status', 'settings.cap.retry', 'settings.cap.list', 'settings.cap.watch', 'settings.cap.player', 'settings.cap.unsupported', 'settings.cap.seeChat'];
// 媒体类别按模型 ID 的常见命名兜底判断：优先用上游给的类别，没有类别时按命名判断，
// 用来把媒体模型排除在语言模型表之外。兜底命名覆盖 MiniMax 官方在用的模型名：
// image-01、speech-2.8-hd、music-3.0、MiniMax-H3 等。
const MEDIA_CATEGORY_PATTERNS = {
  image: [/image/i],
  video: [/video/i, /t2v/i, /i2v/i, /hailuo/i, /(^|-)h3($|-)/i],
  speech: [/speech/i, /tts/i, /voice/i],
  music: [/music/i],
};
const MEDIA_CATEGORIES = ['image', 'video', 'speech', 'music'];
function matchesMediaCategory(id, category, want) {
  if (category) return category === want;
  return (MEDIA_CATEGORY_PATTERNS[want] || []).some(pattern => pattern.test(String(id || '')));
}
function blankChatRow() {
  return { id: '', displayName: '', contextWindow: '', maxTokens: '', image: false, efforts: [] };
}
function EffortPicker({ index, efforts, disabled, onChange, t = zhT }) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState(null);
  const control = useRef(null);
  const menu = useRef(null);
  const selected = Array.isArray(efforts) ? efforts : [];
  const summary = selected.length ? effortSummary(selected) : t('settings.effort.unset');
  // 表格外层带 overflowX，绝对定位的菜单会被裁掉并撑出滚动条；改成视口浮层。
  const place = () => {
    const node = control.current;
    if (!node || typeof window === 'undefined') { setPlacement({ left: 8, width: 168, top: 0, maxHeight: 240 }); return; }
    const rect = node.getBoundingClientRect();
    const width = Math.max(rect.width, 168);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const down = below >= 180 || below >= above;
    const maxHeight = Math.max(120, Math.min(260, down ? below : above));
    setPlacement(down ? { left, width, top: rect.bottom + 4, maxHeight } : { left, width, bottom: window.innerHeight - rect.top + 4, maxHeight });
  };
  useEffect(() => {
    if (!open) return undefined;
    place();
    const onResize = () => place();
    const onPointerDown = event => {
      if (control.current?.contains(event.target) || menu.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onScroll = event => { if (menu.current?.contains(event.target)) return; setOpen(false); };
    const onKeyDown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); } };
    window.addEventListener('resize', onResize);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);
  return h('div', { style: { position: 'relative', display: 'inline-block' } },
    h('button', {
      type: 'button', ref: node => { control.current = node; }, disabled,
      'aria-label': t('settings.effort.aria', { index }), 'aria-expanded': open ? 'true' : 'false',
      onClick: () => { if (!open) place(); setOpen(value => !value); },
      style: { ...ui.control, height: 32, width: 'auto', padding: '0 6px', fontSize: 11, whiteSpace: 'nowrap', textAlign: 'left', cursor: disabled ? 'default' : 'pointer' },
    }, summary),
    open && placement ? h('div', {
      ref: node => { menu.current = node; }, role: 'group', 'aria-label': t('settings.effort.optionsAria', { index }),
      style: { position: 'fixed', zIndex: 30, left: placement.left, width: placement.width, top: placement.top, bottom: placement.bottom,
        maxHeight: placement.maxHeight, overflowY: 'auto', display: 'grid', gap: 6, padding: 8,
        background: 'var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1))', border: '0.5px solid var(--dsw-alias-border-l2)',
        borderRadius: 'var(--dsw-radius-md, 12px)', boxShadow: 'var(--dsw-elevation-panel)' },
    }, ...ALL_EFFORTS.map(level => h('label', { key: level, style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 } },
      h('input', {
        type: 'checkbox', checked: selected.includes(level), 'aria-label': t('settings.effort.levelAria', { level, index }),
        onChange: event => {
          const next = event.target.checked ? [...selected, level] : selected.filter(item => item !== level);
          onChange(ALL_EFFORTS.filter(item => next.includes(item)));
        },
      }),
      level))) : null);
}

// 尺寸输入：支持 500K / 1M 这类写法，也接受纯数字。
function parseSize(text) {
  const value = String(text ?? '').trim();
  if (!value) return undefined;
  const matched = /^(\d+(?:\.\d+)?)\s*([kKmM]?)$/.exec(value);
  if (!matched) return undefined;
  const amount = Number(matched[1]) * SIZE_UNITS[matched[2].toLowerCase()];
  return Number.isSafeInteger(amount) && amount > 0 ? amount : undefined;
}
function formatSize(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) return '';
  if (n % SIZE_UNITS.m === 0) return n / SIZE_UNITS.m + 'M';
  if (n % SIZE_UNITS.k === 0) return n / SIZE_UNITS.k + 'K';
  return String(n);
}
// 只读的提供商信息：模型配置弹窗里的「编辑」按钮打开的就是这里。
export function MinimaxProviderNotice({ view, form, t = zhT }) {
  const value = form?.state?.value;
  if (view === 'summary') return h('span', null, t('provider.summary'));
  const connection = value?.connection || {};
  const baseURL = DEFAULT_BASE_URL;
  const rows = [
    [t('provider.row.providerId'), PROVIDER_ID],
    [t('provider.row.displayName'), PROVIDER_NAME],
    [t('provider.row.apiAddress'), baseURL],
    [t('provider.row.apiKey'), t('provider.value.credentialStore', { ref: KEY_REF })],
    [t('provider.row.modelSource'), t('provider.value.modelSource')],
    [t('provider.row.configLocation'), t('provider.value.configLocation', { pkg: PKG_NAME })],
  ];
  return h('section', { style: { maxWidth: 680, padding: '16px 0' } },
    h('h3', null, t('provider.title')),
    h('p', { style: { opacity: 0.8, fontSize: 12, marginBottom: 12 } }, t('provider.notice', { pkg: PKG_NAME })),
    h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 12 } },
      h('tbody', null, ...rows.map(([k, v]) => h('tr', { key: k },
        h('td', { style: { padding: '4px 8px 4px 0', opacity: 0.75, whiteSpace: 'nowrap' } }, k),
        h('td', { style: { padding: '4px 0' } }, h('code', null, String(v))))))));
}

export function MinimaxSettings(props) {
  const t = typeof props?.t === 'function' ? props.t : zhT;
  const view = props?.view;
  // 插件管理器只在「组件 minimax-api」这一行注入 { state, mutate }。
  // 包详情页没有表单，也不能从这里自己去读设置。
  const form = props?.form?.state ? props.form : null;
  const remote = props?.remote;
  const [draft, setDraft] = useState(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [keyHint, setKeyHint] = useState('');
  const [message, setMessage] = useState('');
  const [discoverNotice, setDiscoverNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState(null);
  const [categoryOf, setCategoryOf] = useState({});
  const [nameOf, setNameOf] = useState({});
  const [specOf, setSpecOf] = useState({});
  const [rows, setRows] = useState(null);
  const [loaded, setLoaded] = useState(form?.state?.value ? null : { connection: {}, media: {}, modelOverrides: [] });
  const [revision, setRevision] = useState(null);
  const accepted = form?.state?.value || loaded;
  const value = draft || accepted;
  // 详情页不带表单。自动获取必须等这份配置回来，否则首屏空地址会被宿主拒绝。
  // 每次 effect 换一个 promise：严格模式先卸载再挂载时，不能让第一次的空结果关掉下一次。
  const settingsGate = useRef({ generation: 0, ready: Promise.resolve(null) });
  useEffect(() => {
    let live = true;
    keyHintRequest().then(hint => { if (live) setKeyHint(hint); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    const generation = ++settingsGate.current.generation;
    let resolveGate = () => {};
    const ready = new Promise(resolve => { resolveGate = resolve; });
    settingsGate.current.ready = ready;
    const finish = next => { if (generation === settingsGate.current.generation) resolveGate(next); };
    if (form?.state?.value || !remote?.settings?.describe) {
      finish(form?.state?.value || null);
      return () => { finish(null); };
    }
    let live = true;
    remote.settings.describe().then(found => {
      const entry = readSettingsEntry(found);
      if (!live || generation !== settingsGate.current.generation) return;
      if (!entry) {
        setMessage(t('settings.load.missing'));
        finish(null);
        return;
      }
      setLoaded(entry.value);
      setRevision(entry.revision);
      finish(entry.value);
    }).catch(error => {
      if (generation !== settingsGate.current.generation) return;
      if (live) setMessage(t('settings.load.failed', { message: error?.message || t('error.unknown') }));
      finish(null);
    });
    return () => { live = false; finish(null); };
  }, []);
  useEffect(() => { setDraft(null); }, [form?.state?.revision, revision]);
  const autoRan = useRef(false);
  const ids = discovered || [];
  // 已配置的模型即使还没点「获取模型」也要能显示和编辑。
  const savedRows = (value?.modelOverrides || []).map(o => ({
    id: o.id, displayName: o.displayName || o.id,
    contextWindow: formatSize(o.contextWindow), maxTokens: formatSize(o.maxTokens),
    image: o.imageSupported === true, efforts: Array.isArray(o.reasoningEfforts) ? o.reasoningEfforts : [],
  }));
  const rowList = rows || (savedRows.length ? savedRows : [blankChatRow()]);

  const setCredential = async (ref, secret) => {
    const response = await remote?.credentials?.set(ref, secret);
    if (response === undefined) throw new Error(t('settings.credential.writeUnavailable'));
    return response.ok ? undefined : response.error?.message || t('settings.credential.writeFailed');
  };
  const field = (section, key, label) => h('label', { key: section + key, style: ui.label }, label,
    h('input', { type: 'text', 'aria-label': label,
      value: value[section]?.[key] ?? '',
      disabled: busy,
      onChange: event => setDraft({ ...value, [section]: { ...value[section], [key]: event.target.value } }),
      style: ui.control }));

  const chatIdOptions = exclude => {
    const excluded = MEDIA_CATEGORIES;
    const saved = (value.modelOverrides || []).map(row => row.id).filter(id => id && !excluded.includes(categoryOf[id]));
    const listed = discovered ? ids.filter(id => !excluded.includes(categoryOf[id])) : [];
    const list = [...new Set([...saved, ...listed])];
    const taken = new Set(rowList.filter(r => r.id !== exclude).map(r => r.id).filter(Boolean));
    return list.filter(id => !taken.has(id) || id === exclude);
  };

  async function discover(source) {
    const current = source === undefined ? value : source;
    setDiscovering(true); setMessage(''); setDiscoverNotice(null);
    try {
      const api = remote?.llm;
      if (!api?.discoverModels) { setDiscoverNotice({ ok: false, text: t('settings.discovery.unavailable') }); return; }
      // 宿主要求发现请求带 provider 路由名或 baseURL 之一（dsh-llm 的 discoverModels 校验）。
      // 地址与协议已固定在插件后端，这里传路由名即可，不需要暴露地址。
      const request = { provider: PROVIDER_ID };
      if (keyDraft.trim()) request.apiKey = keyDraft.trim();
      const found = await api.discoverModels(SETTINGS_NS, request);
      // 远程调用返回 { ok, value }；测试和宿主直连则直接给数组。
      const listed = Array.isArray(found) ? found : (found?.ok ? found.value : undefined);
      if (!Array.isArray(listed)) {
        const raw = found?.error?.message;
        setDiscoverNotice({ ok: false, text: discoveryErrorText(t, raw) || t('settings.discovery.invalidResponse') });
        return;
      }
      const models = listed.map(m => ({
        id: m.id, name: m.name, category: m.category || defaultCategory(m.id),
        contextWindow: m.contextWindow, maxTokens: m.maxTokens,
        input: Array.isArray(m.inputModalities) ? m.inputModalities : ['text'],
      }));
      const byCategory = new Map();
      const names = new Map();
      const specs = new Map();
      for (const m of models) {
        byCategory.set(m.id, m.category || '');
        names.set(m.id, m.name || m.id);
        specs.set(m.id, {
          contextWindow: m.contextWindow,
          maxTokens: m.maxTokens,
          image: Array.isArray(m.input) && m.input.length ? m.input.includes('image') : defaultImageSupported(m.id),
          efforts: defaultReasoningEfforts(m.id),
        });
      }
      setDiscovered(models.map(m => m.id));
      setCategoryOf(Object.fromEntries(byCategory));
      setNameOf(Object.fromEntries(names));
      setSpecOf(Object.fromEntries(specs));
      const nextRows = (current?.modelOverrides || []).map(o => ({
        id: o.id, displayName: o.displayName || names.get(o.id) || o.id,
        contextWindow: formatSize(o.contextWindow), maxTokens: formatSize(o.maxTokens),
        image: o.imageSupported !== undefined ? o.imageSupported === true : specs.get(o.id)?.image === true,
        efforts: Array.isArray(o.reasoningEfforts) && o.reasoningEfforts.length ? o.reasoningEfforts : defaultReasoningEfforts(o.id),
      }));
      setRows(nextRows.length ? nextRows : [blankChatRow()]);
      setDiscoverNotice({ ok: models.length > 0, text: t('settings.discovery.found', { count: models.length }) });
    } catch (error) {
      setDiscoverNotice({ ok: false, text: t('settings.discovery.failed', { message: discoveryErrorText(t, error?.message) || t('error.unknown') }) });
    } finally { setDiscovering(false); }
  }

  const updateRow = (index, patch) => setRows(rowList.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  function addRow() {
    const used = new Set(rowList.map(r => r.id));
    const candidate = chatIdOptions().find(id => !used.has(id)) || '';
    const spec = specOf[candidate] || {};
    setRows([...rowList, {
      id: candidate, displayName: nameOf[candidate] || candidate,
      contextWindow: spec.contextWindow ? formatSize(spec.contextWindow) : '',
      maxTokens: spec.maxTokens ? formatSize(spec.maxTokens) : '',
      image: spec.image === true, efforts: Array.isArray(spec.efforts) ? spec.efforts : defaultReasoningEfforts(candidate),
    }]);
  }
  const removeRow = index => setRows(rowList.filter((_, i) => i !== index));
  function pickRowModel(index, id) {
    const spec = specOf[id] || {};
    updateRow(index, {
      id, displayName: nameOf[id] || id,
      contextWindow: spec.contextWindow ? formatSize(spec.contextWindow) : '',
      maxTokens: spec.maxTokens ? formatSize(spec.maxTokens) : '',
      image: spec.image === true,
      efforts: Array.isArray(spec.efforts) ? spec.efforts : defaultReasoningEfforts(id),
    });
  }

  // 进入页面后只自动获取一次。先等已保存地址，再确认凭据库里已有密钥。
  // 详情页首屏没有表单，空 baseURL 会被宿主拒绝成 “provider route or a baseURL”。
  useEffect(() => {
    if (autoRan.current || !remote?.credentials?.describe) return undefined;
    let live = true;
    (async () => {
      const source = await settingsGate.current.ready;
      if (!live || autoRan.current) return;
      let found;
      try { found = await remote.credentials.describe([KEY_REF]); }
      catch { return; }
      if (!live || autoRan.current) return;
      const payload = found?.ok ? found.value : found;
      const info = payload?.[KEY_REF] || payload;
      if (info?.configured !== true) return;
      autoRan.current = true;
      return discover(source || {});
    })().catch(() => {});
    return () => { live = false; };
  }, []);

  const keyFailure = keyFailureOf(keyDraft, t);
  if (view === 'summary') return h('span', null, t('settings.summary'));
  function configuredRows() { return rowList.filter(row => row.id); }
  function overrideOps() {
    const ops = [];
    for (const row of configuredRows()) {
      const contextWindow = parseSize(row.contextWindow);
      const maxTokens = parseSize(row.maxTokens);
      if (contextWindow === undefined) { setMessage(t('settings.validation.contextWindow', { id: row.id })); return undefined; }
      if (maxTokens === undefined) { setMessage(t('settings.validation.maxTokens', { id: row.id })); return undefined; }
      const previous = (value.modelOverrides || []).find(x => x.id === row.id) || {};
      const next = { ...previous, id: row.id, displayName: row.displayName || row.id, imageSupported: !!row.image, contextWindow, maxTokens, reasoningEfforts: row.efforts };
      if (previous.displayName !== next.displayName || (previous.imageSupported === true) !== next.imageSupported
        || previous.contextWindow !== contextWindow || previous.maxTokens !== maxTokens
        || JSON.stringify(previous.reasoningEfforts || []) !== JSON.stringify(row.efforts)) ops.push(next);
    }
    return ops;
  }

  async function commit(ops, note) {
    const writer = form?.mutate || remote?.settings?.mutate;
    const expected = form?.state?.revision ?? revision;
    if (typeof writer !== 'function') { setMessage(t('settings.writeUnavailable')); return false; }
    setBusy(true); setMessage('');
    try {
      const landed = form ? await form.mutate(ops, expected) : await remote.settings.mutate(SETTINGS_NS, ops, expected);
      if (form ? landed === false : landed?.ok === false) { setMessage(t('settings.save.rejected')); return false; }
      if (!form) {
        // 详情页的远程调用返回 { ok, value: { value: 配置节, revision, … } } 这一层 namespace view。
        // 把 view 当配置节会让已保存的配置回退成默认值，并让下一次保存继续用旧 revision 撞冲突。
        const view = landed?.value;
        if (view?.value) { setLoaded(view.value); setRevision(view.revision ?? revision); }
      }
      setDraft(null);
      setMessage(note);
      return true;
    } catch { setMessage(t('settings.save.failed')); return false; }
    finally { setBusy(false); }
  }
  async function saveConnection() {
    if (keyFailure) { setMessage(keyFailure); return; }
    const connection = {
      ...(value.connection || {}),
      apiKeyEnv: KEY_REF,
      apiKey: '',
    };
    // 旧配置里的 plan / baseURL / api 已不再使用，保存时一并清掉。
    delete connection.plan;
    delete connection.baseURL;
    delete connection.api;
    const saved = await commit([{ op: 'set', path: ['connection'], value: connection }], t(keyDraft.trim() ? 'settings.save.addressPending' : 'settings.save.addressDone'));
    if (!saved) return;
    if (keyDraft.trim()) {
      const failure = await setCredential(KEY_REF, keyDraft.trim());
      if (failure) { setMessage(t('settings.save.keyFailed', { message: failure })); return; }
      setKeyDraft('');
      setMessage(t('settings.save.credentialDone', { ref: KEY_REF }));
    }
    setKeyHint(await keyHintRequest());
  }
  async function saveChat() {
    if (!discovered && !configuredRows().length) { setMessage(t('settings.save.needModels')); return; }
    const pending = overrideOps();
    if (pending === undefined) return;
    const savingRows = configuredRows();
    // 表格就是对话模型名单。删掉的行不能再并回，否则选择器和再次进入详情仍是全部模型。
    const nextRows = savingRows.map(row => {
      const previous = (value.modelOverrides || []).find(x => x.id === row.id) || {};
      return { ...previous, id: row.id, displayName: row.displayName || row.id, imageSupported: !!row.image,
        contextWindow: parseSize(row.contextWindow), maxTokens: parseSize(row.maxTokens), reasoningEfforts: row.efforts };
    });
    await commit([
      { op: 'set', path: ['modelOverrides'], value: nextRows },
      { op: 'unset', path: ['media', 'defaultModel'] },
    ], t('settings.save.chatCount', { count: savingRows.length }));
  }

  const cellInput = { ...ui.control, height: 32, padding: '0 8px' };
  const cell = { padding: '8px 6px', borderBottom: '0.5px solid var(--dsw-alias-border-l4)', verticalAlign: 'middle' };
  const chatOptions = id => chatIdOptions(id);
  // 表格与紧凑布局共用同一批控件，aria-label 与行为保持一致。
  const rowSelect = (row, index, style) => h('select', {
    value: row.id, disabled: busy, 'aria-label': t('settings.table.modelIdAria', { index }),
    onChange: event => pickRowModel(index, event.target.value), style: style || { ...cellInput, width: 168, maxWidth: 168 },
  },
    h('option', { value: '' }, chatOptions(row.id).length ? t('settings.table.selectModel') : t('settings.getModelsFirst')),
    ...chatOptions(row.id).map(id => h('option', { key: id, value: id }, id)));
  const rowDisplayName = (row, index, style) => h('input', {
    type: 'text', value: row.displayName ?? '', disabled: busy, 'aria-label': t('settings.table.displayNameAria', { index }),
    onChange: event => updateRow(index, { displayName: event.target.value }), style: style || { ...cellInput, width: 120 },
  });
  const rowImage = (row, index) => h('input', {
    type: 'checkbox', checked: !!row.image, disabled: busy, 'aria-label': t('settings.table.imagesAria', { index }),
    onChange: event => updateRow(index, { image: event.target.checked }),
  });
  const rowContext = (row, index, style) => h('input', {
    type: 'text', value: row.contextWindow ?? '', disabled: busy, placeholder: '500K', 'aria-label': t('settings.table.contextAria', { index }),
    onChange: event => updateRow(index, { contextWindow: event.target.value }), style: style || { ...cellInput, width: 64 },
  });
  const rowMaxTokens = (row, index, style) => h('input', {
    type: 'text', value: row.maxTokens ?? '', disabled: busy, placeholder: '32K', 'aria-label': t('settings.table.maxOutputAria', { index }),
    onChange: event => updateRow(index, { maxTokens: event.target.value }), style: style || { ...cellInput, width: 64 },
  });
  const rowEffort = (row, index) => h(EffortPicker, { index, efforts: row.efforts, disabled: busy, onChange: efforts => updateRow(index, { efforts }), t });

  return h('section', { style: ui.page },
    h('section', { style: ui.card },
      h('h3', { style: ui.titleRow }, h(SectionIcon, { kind: 'connection' }), h('span', null, t('settings.connection'))),
      h('p', { style: ui.hint }, t('settings.channelHint')),
      h('label', { style: ui.label }, t('settings.apiKey'),
        h('input', { type: 'password', autoComplete: 'new-password', value: keyDraft, disabled: busy, placeholder: t('settings.apiKeyPlaceholder'),
          'aria-label': t('settings.apiKey'), onChange: event => setKeyDraft(event.target.value), style: ui.control })),
      keyFailure ? h('p', { role: 'alert', style: ui.alert }, keyFailure) : null,
      keyHint ? h('p', { style: ui.hint }, t('settings.keyHint'),
        h('code', { style: { fontFamily: 'var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)', fontSize: 12 } }, keyHint)) : null,
      h('p', { style: ui.hint }, t('settings.credentialHint', { ref: KEY_REF })),
      h('div', { style: ui.row },
        h('button', { type: 'button', disabled: busy || discovering, onClick: () => discover(), style: ui.button }, discovering ? t('settings.action.gettingModels') : t('settings.action.getModels')),
        discoverNotice ? h('span', { role: 'status', style: { flex: '1 1 220px', minWidth: 0, color: discoverNotice.ok ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-error-primary)', fontSize: 13 } }, discoverNotice.text) : null,
        h('button', { type: 'button', disabled: busy || form?.state?.writable === false, onClick: saveConnection, style: { ...ui.primary, marginLeft: 'auto' } }, busy ? t('settings.action.saving') : t('settings.action.saveConnection')))),
    h(MinimaxQuotaSection, { t }),
    h('section', { style: ui.card },
      h('h3', { style: ui.titleRow }, h(SectionIcon, { kind: 'chat' }), h('span', null, t('settings.chatModels'))),
      h('p', { style: ui.hint }, t('settings.chatHint')),
      h('p', { style: ui.hint }, discovered ? t('settings.discoveredCount', { count: ids.length }) : t('settings.chatEmptyHint')),
      h('div', { style: { overflowX: 'auto', minWidth: 0, maxWidth: '100%' } },
        h('table', { style: ui.table },
          h('thead', null, h('tr', null, ...['', 'settings.table.modelId', 'settings.table.displayName', 'settings.table.images', 'settings.table.context', 'settings.table.maxOutput', 'settings.table.effort'].map(label => h('th', { key: label || 'actions', style: ui.head }, label ? t(label) : '')))),
          h('tbody', null, ...rowList.map((row, index) => h('tr', { key: index },
            h('td', { style: cell }, h('button', {
              type: 'button', disabled: busy, title: t('settings.action.delete'),
              'aria-label': t('settings.table.deleteRowAria', { index: index + 1 }), onClick: () => removeRow(index),
              style: { ...ui.danger, width: 28, height: 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
            }, h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
              h('path', { d: 'M2.8 4.2h10.4M6.4 4.2V2.9h3.2v1.3M4.4 4.2l.6 8.3a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.6-8.3', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' })))),
            h('td', { style: cell }, rowSelect(row, index)),
            h('td', { style: cell }, rowDisplayName(row, index)),
            h('td', { style: cell }, rowImage(row, index)),
            h('td', { style: cell }, rowContext(row, index)),
            h('td', { style: cell }, rowMaxTokens(row, index)),
            h('td', { style: cell }, rowEffort(row, index))))),
          rowList.length ? null : h('tfoot', null, h('tr', null, h('td', { colSpan: 7, style: { ...cell, color: 'var(--dsw-alias-label-tertiary)' } }, t('settings.table.noRows')))))),
      h('div', { style: ui.row },
        h('button', { type: 'button', disabled: busy || !discovered, 'aria-label': t('settings.action.addRow'), onClick: addRow, style: ui.button }, t('settings.action.add')),
        h('button', { type: 'button', disabled: busy || form?.state?.writable === false, onClick: saveChat, style: { ...ui.primary, marginLeft: 'auto' } }, busy ? t('settings.action.saving') : t('settings.action.saveChat')))),
    h(MinimaxTasksSection, {
      t,
      autoCleanDays: Number(value?.media?.autoCleanInvalidDays) || 0,
      onSaveAutoClean: days => commit([{ op: 'set', path: ['media', 'autoCleanInvalidDays'], value: days }], ''),
    }),
    form?.state?.writable === false ? h('p', { role: 'alert', style: ui.alert }, t('settings.writableBlocked')) : null,
    h(Toast, { message }));
}
// 上游没给类别时按模型 ID 判断媒体类别（与后端分类规则保持同一套命名习惯）。
function defaultCategory(id) {
  const key = String(id || '');
  for (const category of MEDIA_CATEGORIES) {
    if (matchesMediaCategory(key, undefined, category)) return category;
  }
  return 'chat';
}
function capabilityView(keys, summaryKey) {
  return function CapabilityView({ view, t = zhT }) {
    if (view === 'summary') return h('span', null, t(summaryKey));
    return h('section', { style: ui.card },
      h('h3', { style: ui.title }, t('settings.capabilities')),
      h('ul', { style: { margin: 0, paddingLeft: 18, display: 'grid', gap: 10, fontSize: 13, lineHeight: 1.5 } },
        ...keys.map(key => h('li', { key, style: { whiteSpace: 'pre-wrap' } }, t(key)))));
  };
}
// ── M Plan 用量 ────────────────────────────────────────────────────────────
// 额度查询需要 API Key，而密钥只存在 dsh 凭据库里、值不过网，所以查询必须留在宿主：
// 前端调用宿主暴露的 /api/minimaxQuota/quota（Typert 网关把宿主 Service 转成 HTTP 端点）。
const QUOTA_NAMESPACE = 'minimaxQuota';
const QUOTA_ENDPOINT = QUOTA_NAMESPACE + '/quota';
// 「模型」页卡片的连接测试端点（宿主用已保存的 Key 请求一次模型列表）。
const PROBE_ENDPOINT = 'minimaxProbe/test';
// 密钥掩码提示端点（宿主只回前 6 位 + 后 6 位，完整密钥不过网）。
const KEY_HINT_ENDPOINT = 'minimaxProbe/keyHint';
// 每分钟联网刷新一次；倒计时用服务端返回的重置时间重算，前端不再自己走 30 秒计时器。
const QUOTA_REFRESH_MS = 60 * 1000;

/**
 * 调用宿主的额度接口。
 * @returns {Promise<object>} 宿主返回的额度快照（ok 为 false 时带 code 与 message）。
 */
async function quotaRequest() {
  const rpcId = 'minimax-quota-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const response = await fetch('/api/' + QUOTA_ENDPOINT, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId, method: QUOTA_ENDPOINT, payload: { args: {} } }),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const body = await response.json();
  if (!body || body.type !== 'server-response' || !body.result) throw new Error('bad response');
  if (body.result.ok === false) {
    const error = new Error(body.result.error?.message || 'quota failed');
    error.code = body.result.error?.code;
    throw error;
  }
  return body.result.value;
}

/**
 * 调用宿主的连接测试接口。
 * @returns {Promise<object>} 成功时带 latencyMs / models；失败时抛带 code 的 Error。
 */
/**
 * 取已保存密钥的掩码提示（宿主只回前 6 位 + 后 6 位）。
 * @returns {Promise<string>} 掩码提示；没有密钥或宿主还没有这个接口时为空串。
 */
async function keyHintRequest() {
  const rpcId = 'minimax-keyhint-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  try {
    const response = await fetch('/api/' + KEY_HINT_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId, method: KEY_HINT_ENDPOINT, payload: { args: {} } }),
    });
    if (!response.ok) return '';
    const body = await response.json();
    const hint = body?.result?.value?.hint;
    return typeof hint === 'string' ? hint : '';
  } catch { return ''; }
}

async function probeRequest() {
  const rpcId = 'minimax-probe-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const response = await fetch('/api/' + PROBE_ENDPOINT, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId, method: PROBE_ENDPOINT, payload: { args: {} } }),
  });
  if (response.status === 404 || response.status === 405) {
    const error = new Error('probe endpoint missing');
    error.code = 'endpoint-missing';
    throw error;
  }
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const body = await response.json();
  if (!body || body.type !== 'server-response' || !body.result) throw new Error('bad response');
  if (body.result.ok === false) {
    const error = new Error(body.result.error?.message || 'probe failed');
    error.code = body.result.error?.code;
    throw error;
  }
  const value = body.result.value;
  if (!value || value.ok !== true) {
    const error = new Error(value?.message || 'probe failed');
    error.code = value?.code;
    error.latencyMs = value?.latencyMs;
    throw error;
  }
  return value;
}

/**
 * 窗口的剩余百分比，夹在 0–100。
 * @param {object} window 额度窗口。
 * @returns {number|null} 百分比，或没有该数值时的 null。
 */
export function quotaPercent(window) {
  const value = window?.percentRemaining;
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
}

/**
 * 简易摘要：两个窗口各自的已用百分比带短标签，一眼能看出 5 小时与周用量。
 * @param {object} data 宿主返回的额度快照。
 * @param {Function} t 翻译函数。
 * @returns {string} 形如「5 小时 75% · 周 25%」；缺一侧数据时该侧显示占位符。
 */
export function quotaRowValue(data, t) {
  const percent = window => {
    const value = quotaUsedPercent(window);
    return value === null ? '—' : Math.round(value) + '%';
  };
  return t('quota.rowValue', {
    short5h: t('quota.short5h'),
    percent5h: percent(data?.interval5h),
    shortWeekly: t('quota.shortWeekly'),
    percentWeekly: percent(data?.weekly),
  });
}

/**
 * 已用百分比：优先由剩余百分比反推；没有百分比时用 used / total。
 * @param {object} window 额度窗口。
 * @returns {number|null} 0–100 的已用百分比，或没有可用数据时的 null。
 */
export function quotaUsedPercent(window) {
  const remainingPercent = quotaPercent(window);
  if (remainingPercent !== null) return 100 - remainingPercent;
  const used = Number(window?.used);
  const total = Number(window?.total);
  if (Number.isFinite(used) && Number.isFinite(total) && total > 0) {
    return Math.max(0, Math.min(100, (used / total) * 100));
  }
  return null;
}

/**
 * 浮层的视口坐标。面板用 fixed 定位，宽度按视口夹取：窗口变窄时不会被挡住。
 * @param {object|null} anchor 触发行，用来对齐浮层底边。
 * @returns {{left: number, bottom: number, width: number, maxHeight: number}|null} 视口坐标；量不到触发行时为 null。
 */
export function quotaPanelPosition(anchor) {
  if (typeof window === 'undefined') return { left: 8, bottom: 0, width: 264, maxHeight: 320 };
  const rect = anchor?.getBoundingClientRect?.();
  if (!rect) return null;
  const width = Math.max(160, Math.min(264, window.innerWidth - 16));
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  // 面板朝上展开：底边贴着按钮上沿，最高不超过按钮上方的可用空间。
  const bottom = Math.max(8, window.innerHeight - rect.top + 6);
  const maxHeight = Math.max(160, rect.top - 12);
  return { left, bottom, width, maxHeight };
}

/**
 * 数字的本地化写法。
 * @param {number|undefined} value 数值。
 * @returns {string} 本地化数字，或占位符。
 */
function quotaNumber(value) {
  return Number.isFinite(value) ? value.toLocaleString() : '—';
}

/**
 * 把重置时间换成「还有多久」的文案：最多两个单位（天+小时 / 小时+分 / 分）。
 * @param {string|undefined} resetAt ISO 时间串。
 * @param {number} now 当前时间戳（毫秒）。
 * @param {Function} t 翻译函数。
 * @returns {string} 例如「2 小时 5 分后重置」；时间缺失或解析不了时返回空串。
 */
export function quotaResetIn(resetAt, now, t) {
  if (typeof resetAt !== 'string' || !resetAt) return '';
  const target = new Date(resetAt).getTime();
  if (!Number.isFinite(target)) return '';
  const remaining = target - now;
  if (!Number.isFinite(remaining) || remaining <= 60 * 1000) return t('quota.resetSoon');
  const days = Math.floor(remaining / 86400000);
  const hours = Math.floor(remaining / 3600000) % 24;
  const minutes = Math.floor(remaining / 60000) % 60;
  const parts = [];
  if (days > 0) {
    parts.push(t('quota.unitDays', { count: days }));
    if (hours > 0) parts.push(t('quota.unitHours', { count: hours }));
  } else if (hours > 0) {
    parts.push(t('quota.unitHours', { count: hours }));
    if (minutes > 0) parts.push(t('quota.unitMinutes', { count: minutes }));
  } else {
    parts.push(t('quota.unitMinutes', { count: minutes }));
  }
  return t('quota.resetIn', { duration: parts.join(' ') });
}

// 浮层要挂到 body 上：对话输入框的工具行开了 container-type（等同 contain: layout），
// 里面的 fixed 定位会相对那一行而不是视口。宿主没提供 react-dom 时退回文档流渲染。
let ReactDOM = {};
try { ReactDOM = require('react-dom'); } catch { /* 宿主未提供 react-dom */ }
function portal(node) {
  if (typeof document === 'undefined' || !document.body) return node;
  return ReactDOM.createPortal ? ReactDOM.createPortal(node, document.body) : node;
}

const quotaStyles = {
  // 浮层：标题、两个限额行、刷新按钮。
  panel: { position: 'fixed', zIndex: 40, boxSizing: 'border-box', display: 'grid', gap: 10, padding: 12, border: 0, borderRadius: 'var(--dsw-radius-lg, 16px)', background: 'var(--dsw-alias-bg-layer-2, #fff)', boxShadow: 'var(--dsw-elevation-panel)', color: 'var(--dsw-alias-label-primary)', overflowY: 'auto', overscrollBehavior: 'contain' },
  panelTitle: { margin: 0, fontSize: 12, fontWeight: 600 },
  panelRow: { display: 'grid', gap: 4 },
  panelHead: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  panelLabel: { margin: 0, fontSize: 11, color: 'var(--dsw-alias-label-secondary)' },
  panelUsed: { margin: 0, fontSize: 11, color: 'var(--dsw-alias-label-secondary)', fontVariantNumeric: 'tabular-nums' },
  panelMeta: { margin: 0, fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' },
  track: { height: 4, borderRadius: 999, overflow: 'hidden', background: 'var(--dsw-alias-fill-l2, #8882)' },
  fill: { display: 'block', height: '100%', borderRadius: 999, background: 'var(--dsw-alias-brand-primary, currentColor)' },
  refresh: { justifySelf: 'start', padding: '4px 10px', font: 'inherit', fontSize: 11, color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-1, transparent)', border: '0.5px solid var(--dsw-alias-border-l2, #8885)', borderRadius: 'var(--dsw-radius-sm, 8px)', cursor: 'pointer' },
  // 输入框里的简易用量胶囊：与模型选择器同一行的紧凑控件。
  chipRoot: { position: 'relative', display: 'flex', alignItems: 'center', minWidth: 0 },
  chip: { display: 'inline-flex', alignItems: 'center', gap: 6, height: 28, padding: '0 10px', font: 'inherit', fontSize: 12, lineHeight: 1, color: 'var(--dsw-alias-label-secondary)', background: 'transparent', border: '0.5px solid var(--dsw-alias-border-l3, #8885)', borderRadius: 'var(--dsw-radius-sm, 8px)', cornerShape: 'round', cursor: 'pointer', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  chipIcon: { flex: 'none', width: 13, height: 13, color: 'var(--dsw-alias-label-tertiary)' },
};

/**
 * 一个额度窗口的展示行：限额名称与已用百分比同一行（百分比靠右）、进度条按已用量填充、
 * 已用计数与「还有多久重置」（满额也显示）。
 * @param {object} props 组件属性。
 * @returns {object} React 元素。
 */
function QuotaWindowRow({ label, window, t, now }) {
  const usedPercent = quotaUsedPercent(window);
  // 重置倒计时始终显示；它只随联网刷新重算，不靠前端自己的 tick。
  const reset = quotaResetIn(window?.resetAt, Number.isFinite(now) ? now : Date.now(), t);
  return h('div', { style: quotaStyles.panelRow },
    h('div', { style: quotaStyles.panelHead },
      h('p', { style: quotaStyles.panelLabel }, label),
      h('p', { style: quotaStyles.panelUsed }, usedPercent === null ? t('quota.unknown') : t('quota.used', { percent: Math.round(usedPercent) }))),
    h('div', { style: quotaStyles.track, 'aria-hidden': 'true' },
      h('div', { style: { ...quotaStyles.fill, width: (usedPercent === null ? 0 : usedPercent) + '%' } })),
    Number.isFinite(window?.used) ? h('p', { style: quotaStyles.panelMeta }, t('quota.usedOf', { used: quotaNumber(window.used), total: quotaNumber(window.total) })) : null,
    reset ? h('p', { style: quotaStyles.panelMeta }, reset) : null);
}

/**
 * 两个限额窗口的明细：浮层与设置页共用同一份渲染。
 * @param {object} props 组件属性。
 * @returns {object} React 元素。
 */
function QuotaLimitRows({ data, t, now }) {
  return h('div', { style: { display: 'grid', gap: 10 } },
    h(QuotaWindowRow, { label: t('quota.window5h'), window: data?.interval5h, t, now }),
    h(QuotaWindowRow, { label: t('quota.windowWeekly'), window: data?.weekly, t, now }));
}

/**
 * 额度快照状态。hidden 表示这个 Key 根本没有 M Plan 额度（按量付费 Key 或非官方地址），
 * 这种情况下界面不该显示用量，只在设置页说明一句。
 * @returns {{status: string, data: object|null, message: string, refresh: () => void}} 快照状态。
 */
export function useQuotaSnapshot() {
  const [state, setState] = useState({ status: 'loading', data: null, message: '' });
  const alive = useRef(true);
  const loader = useRef(null);
  const load = async () => {
    try {
      const value = await quotaRequest();
      if (!alive.current) return;
      if (!value || value.ok === false) {
        const code = value?.code;
        // 按量付费 Key 没有 M Plan 额度，自建地址也查不了：这两种情况不显示用量。
        if (code === 'subscription-required' || code === 'unsupported-host') {
          setState({ status: 'hidden', data: null, message: value?.message || '' });
          return;
        }
        setState({ status: 'error', data: null, message: value?.message || '' });
        return;
      }
      setState({ status: 'ready', data: value, message: '' });
    } catch (error) {
      if (!alive.current) return;
      setState({ status: 'error', data: null, message: error?.message || '' });
    }
  };
  loader.current = load;
  useEffect(() => {
    alive.current = true;
    void load();
    const timer = setInterval(() => { void loader.current?.(); }, QUOTA_REFRESH_MS);
    // 浏览器里 setInterval 返回数字（没有 unref，空操作）；Node 下不让定时器吊住进程。
    timer?.unref?.();
    return () => { alive.current = false; clearInterval(timer); };
  }, []);
  return { ...state, refresh: () => load() };
}

/**
 * 刷新图标（圆形箭头）。iconRef 由调用方传进来再挂到 svg 上：
 * React 18 不会把 ref 转交给函数组件，直接在调用处写 ref 拿不到节点。
 */
function RefreshIcon({ iconRef, ...rest }) {
  return h('svg', { ...rest, ref: iconRef },
    h('path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.5-3.7', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
    h('path', { d: 'M13.4 2.4v3h-3', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }));
}

/**
 * 手动刷新按钮的动效：点击后图标旋转、按钮禁用，至少转半秒（快速返回的请求也有反馈）；悬停变色；卸载时停掉动画。
 * @param {() => Promise<unknown>} refresh 实际的刷新函数。
 * @returns {object} iconProps 给图标元素，buttonProps 给按钮元素，hover 表示鼠标是否悬停在按钮上。
 */
function useRefreshSpin(refresh) {
  const [refreshing, setRefreshing] = useState(false);
  const [hover, setHover] = useState(false);
  const iconRef = useRef(null);
  const spinRef = useRef(null);
  const stop = () => { spinRef.current?.cancel?.(); spinRef.current = null; };
  const run = async () => {
    stop();
    spinRef.current = iconRef.current?.animate?.([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 600, iterations: Infinity, easing: 'linear' }) || null;
    setRefreshing(true);
    const started = Date.now();
    try { await refresh(); }
    finally {
      const rest = 500 - (Date.now() - started);
      if (rest > 0) await new Promise(resolve => setTimeout(resolve, rest));
      stop(); setRefreshing(false);
    }
  };
  useEffect(() => () => stop(), []);
  return {
    hover,
    iconProps: { iconRef, width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', style: { transformBox: 'fill-box', transformOrigin: 'center', flex: 'none' } },
    buttonProps: {
      disabled: refreshing, 'aria-busy': refreshing ? 'true' : undefined,
      onClick: () => { void run(); },
      onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false),
    },
  };
}

/**
 * 订阅会话的模型目录快照：模型选择器当前选中的 provider 与模型。
 * @param {object|undefined} directory 宿主共享的模型目录 store。
 * @returns {object|null} 目录快照；没有目录时为 null。
 */
function useModelDirectory(directory) {
  const [state, setState] = useState(() => directory?.getSnapshot?.() ?? null);
  useEffect(() => {
    if (!directory) return undefined;
    const update = () => setState(directory.getSnapshot());
    update();
    const unsubscribe = directory.subscribe(update);
    return () => { if (typeof unsubscribe === 'function') unsubscribe(); };
  }, [directory]);
  return state;
}

/**
 * 对话输入框里、模型选择器左侧的用量入口：只有当前会话选的是 MiniMax 提供商的模型才出现。
 * 选中别的厂商模型时整枚胶囊不渲染，也不发起额度查询。
 * @param {object} props 组件属性（directory 是模型目录 store，t 为翻译函数）。
 * @returns {object|null} React 元素。
 */
export function MinimaxQuotaChip(props) {
  const t = typeof props?.t === 'function' ? props.t : zhT;
  const state = useModelDirectory(props?.directory);
  const provider = state?.current?.provider;
  if (provider !== MINIMAX_PROVIDER_ID) return null;
  return h(MinimaxUsageChip, { t });
}

/**
 * 简易用量胶囊：两个窗口的已用百分比一眼可见，点开是局部的 MiniMax 用量浮层。
 * 按量付费 Key 没有 M Plan 额度，这种情况下不显示。
 * @param {object} props 组件属性（t 为翻译函数）。
 * @returns {object|null} React 元素。
 */
export function MinimaxUsageChip({ t = zhT }) {
  const { status, data, message, refresh } = useQuotaSnapshot();
  const spin = useRefreshSpin(refresh);
  const [open, setOpen] = useState(false);
  const anchor = useRef(null);
  const root = useRef(null);
  const panelNode = useRef(null);
  const [, bump] = useState(0);
  // 浮层是浮在页面上的：点外面或按 Esc 收起来，焦点还在按钮上。
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = event => {
      const target = event.target;
      if (root.current?.contains?.(target) || panelNode.current?.contains?.(target)) return;
      setOpen(false);
    };
    const onKeyDown = event => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);
  // 视口尺寸变化后重新量一次浮层位置。
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const update = () => bump(value => value + 1);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  if (status === 'hidden') return null;
  const now = Date.now();
  const title = t('quota.title');
  const summary = status === 'ready' ? quotaRowValue(data, t) : status === 'error' ? t('quota.unavailable') : t('quota.loading');
  // 胶囊上只放得下摘要，状态用最短的写法。
  const compact = status === 'ready' ? summary : status === 'error' ? '—' : '…';
  const position = open ? quotaPanelPosition(anchor.current) : null;
  const button = h('button', {
    type: 'button',
    ref: node => { anchor.current = node; },
    style: quotaStyles.chip,
    'aria-label': title + ' · ' + summary,
    'aria-expanded': open ? 'true' : 'false',
    title: status === 'error' && message ? message : summary,
    // 按下时不让输入框失焦：宿主自己的控件也是这么做的。
    onMouseDown: event => { event.preventDefault(); },
    onClick: () => setOpen(value => !value),
  },
    h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', 'aria-hidden': 'true', style: quotaStyles.chipIcon },
      h('path', { d: 'M2.6 11.4a6 6 0 1 1 10.8 0' }),
      h('path', { d: 'M8 8.6l2.8-3' })),
    h('span', null, compact));
  const panel = open && position ? portal(h('div', {
    ref: node => { panelNode.current = node; },
    style: { ...quotaStyles.panel, left: position.left, bottom: position.bottom, width: position.width, maxHeight: position.maxHeight },
    role: 'dialog',
    'aria-label': title,
  },
    h('p', { style: quotaStyles.panelTitle }, title),
    h(QuotaLimitRows, { data, t, now }),
    status === 'error' ? h('p', { role: 'alert', style: quotaStyles.panelMeta }, message || t('quota.unavailable')) : null,
    h('button', { type: 'button', ...spin.buttonProps, style: { ...quotaStyles.refresh, display: 'inline-flex', alignItems: 'center', gap: 6 } }, h(RefreshIcon, spin.iconProps), t('quota.refresh')))) : null;
  return h('div', { style: quotaStyles.chipRoot, ref: node => { root.current = node; } }, button, panel);
}

/**
 * 设置页里的用量卡片：两个窗口的已用百分比、进度条、重置倒计时与刷新按钮。
 * 没有 M Plan 额度时只说明一句，不留空白卡片。
 * @param {object} props 组件属性（t 为翻译函数）。
 * @returns {object} React 元素。
 */
export function MinimaxQuotaSection({ t = zhT }) {
  const { status, data, message, refresh } = useQuotaSnapshot();
  const spin = useRefreshSpin(refresh);
  const now = Date.now();
  const head = h('h3', { style: ui.titleRow }, h(SectionIcon, { kind: 'quota' }), h('span', null, t('quota.title')));
  if (status === 'hidden') {
    return h('section', { style: ui.card }, head, h('p', { style: ui.hint }, t('quota.noSubscription')));
  }
  return h('section', { style: ui.card },
    head,
    h('p', { style: ui.hint }, t('quota.settingsHint')),
    status === 'loading' ? h('p', { style: ui.hint }, t('quota.loading')) : null,
    status === 'ready' ? h(QuotaLimitRows, { data, t, now }) : null,
    status === 'error' ? h('p', { role: 'alert', style: ui.alert }, message || t('quota.unavailable')) : null,
    h('div', { style: { ...ui.row, justifyContent: 'flex-end' } },
      h('button', {
        type: 'button', ...spin.buttonProps,
        style: { ...ui.button, display: 'inline-flex', alignItems: 'center', gap: 6, background: spin.hover ? 'var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-1))' : ui.button.background },
      }, h(RefreshIcon, spin.iconProps), t('quota.refresh'))));
}

// ── 多模态生成记录 ──────────────────────────────────────────────────────────
// 任务记录与文件都在宿主进程里（前端拿不到密钥，也不该直接读磁盘），
// 所以经 /api/minimaxTasks/<方法> 调用宿主接口：列出记录、手动取回结果、删除失效记录。
const TASKS_NAMESPACE = 'minimaxTasks';
const TASKS_REFRESH_MS = 5000;

/**
 * 调用宿主的媒体任务接口。
 * @param {string} method 方法名（list / download / remove / clearInvalid）。
 * @param {object} [args] 具名参数，键与宿主方法签名一致。
 * @returns {Promise<object>} 宿主返回值。
 */
async function tasksRequest(method, args = {}) {
  const rpcId = 'minimax-tasks-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const response = await fetch('/api/' + TASKS_NAMESPACE + '/' + method, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId, method: TASKS_NAMESPACE + '/' + method, payload: { args } }),
  });
  if (response.status === 404) {
    // 宿主进程里还没有这个接口：插件的客户端更新了，但服务端要重启 DSH 才加载。
    const error = new Error('HTTP 404');
    error.code = 'endpoint-missing';
    throw error;
  }
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const body = await response.json();
  if (!body || body.type !== 'server-response' || !body.result) throw new Error('bad response');
  if (body.result.ok === false) throw new Error(body.result.error?.message || 'request failed');
  const value = body.result.value;
  if (!value || value.ok === false) throw new Error(value?.message || 'request failed');
  return value;
}

/** 上游地址还能用多久；已保存的任务不需要倒计时。 */
function remainingText(expiresAt, now, t) {
  const ms = Date.parse(expiresAt) - now;
  if (!Number.isFinite(ms)) return t('settings.tasks.remaining.unknown');
  if (ms <= 0) return t('settings.tasks.remaining.expired');
  const totalMinutes = Math.floor(ms / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const time = days ? t('settings.tasks.time.dh', { days, hours })
    : hours ? t('settings.tasks.time.hm', { hours, minutes })
      : t('settings.tasks.time.m', { minutes: Math.max(1, minutes) });
  return t('settings.tasks.remaining.left', { time });
}

function createdText(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

// 状态颜色：进行中用信息色、已保存用成功色、需要处理用警示色、已失败用错误色、过期用弱化色。
// 每个状态前还有一个同色圆点，不只靠颜色区分。
const STATUS_COLORS = {
  submitting: 'var(--dsw-alias-state-info-primary, #1565c0)',
  generating: 'var(--dsw-alias-state-info-primary, #1565c0)',
  downloading: 'var(--dsw-alias-state-info-primary, #1565c0)',
  saved: 'var(--dsw-alias-state-success-primary, #2e7d32)',
  'download-failed': 'var(--dsw-alias-state-warning-primary, #b26a00)',
  expired: 'var(--dsw-alias-label-tertiary)',
  failed: 'var(--dsw-alias-state-error-primary, #c62828)',
  'submission-unknown': 'var(--dsw-alias-state-warning-primary, #b26a00)',
};

/** 类型列的小图标：图片、视频、语音、音乐。 */
function KindIcon({ kind }) {
  const props = { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', style: { flex: 'none', color: 'var(--dsw-alias-label-tertiary)' } };
  if (kind === 'image') return h('svg', props,
    h('rect', { x: 2, y: 3, width: 12, height: 10, rx: 1.5, stroke: 'currentColor', strokeWidth: 1.3 }),
    h('circle', { cx: 5.6, cy: 6.4, r: 1.1, fill: 'currentColor' }),
    h('path', { d: 'M3 11.5l3-3 2.4 2.2 1.8-1.6 2.8 2.4', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }));
  if (kind === 'video') return h('svg', props,
    h('rect', { x: 2, y: 3.5, width: 12, height: 9, rx: 1.5, stroke: 'currentColor', strokeWidth: 1.3 }),
    h('path', { d: 'M6.6 6v4l3.4-2z', fill: 'currentColor' }));
  if (kind === 'speech') return h('svg', props,
    h('path', { d: 'M3 7v2M6 4.5v7M9 6v4M12 5v6', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }));
  return h('svg', props,
    h('path', { d: 'M6 12V4l6-1.2V10', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }),
    h('circle', { cx: 4.6, cy: 12, r: 1.6, fill: 'currentColor' }),
    h('circle', { cx: 10.6, cy: 10, r: 1.6, fill: 'currentColor' }));
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
  return (value / 1024 / 1024).toFixed(1) + ' MB';
}

// 操作结果用浮层提示：固定在视口底部居中，页面滚到哪里都看得到，几秒后自动消失。
const TOAST_MS = 6000;
/** @param {object} props message 为空时不渲染。 */
function Toast({ message }) {
  if (!message) return null;
  return h('div', {
    role: 'status', 'aria-live': 'polite',
    style: { position: 'fixed', left: '50%', bottom: 28, transform: 'translateX(-50%)', zIndex: 60, maxWidth: 'min(560px, calc(100vw - 48px))', padding: '10px 16px', borderRadius: 'var(--dsw-radius-lg, 16px)', background: 'var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1))', border: '0.5px solid var(--dsw-alias-border-l2)', boxShadow: 'var(--dsw-elevation-prominent)', color: 'var(--dsw-alias-label-primary)', fontSize: 13, lineHeight: 1.5 },
  }, message);
}
/** 提示出现后过一会儿自动清掉。 */
function useToastDismiss(message, clear) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(clear, TOAST_MS);
    timer?.unref?.();
    return () => clearTimeout(timer);
  }, [message]);
}

/** 工作区目录只显示最后一段，完整路径放在悬停提示里。 */
function baseName(path) {
  return String(path || '').split(/[\\/]/).filter(Boolean).pop() || String(path || '');
}
/**
 * 工作区筛选项的文字：默认只显示最后一段；有同名时逐级带上父目录，直到能区分。
 * @param {string} path 工作区完整路径。
 * @param {string[]} all 全部工作区路径。
 * @returns {string} 选项文字。
 */
function workspaceLabel(path, all) {
  const split = value => String(value || '').split(/[\\/]/).filter(Boolean);
  const segments = split(path);
  const name = segments.at(-1) || String(path || '');
  const sameName = all.filter(other => split(other).at(-1) === name);
  if (sameName.length < 2) return name;
  const separator = String(path).includes('\\') ? '\\' : '/';
  for (let depth = 2; depth <= segments.length; depth++) {
    const label = segments.slice(-depth).join(separator);
    const distinct = new Set(sameName.map(other => split(other).slice(-depth).join(separator)));
    if (distinct.size === sameName.length) return label;
  }
  return String(path);
}

// ── 时间段选择 ──────────────────────────────────────────────────────────────
// 宿主没有给插件用的日期组件，这里自己画一个悬浮日历面板：先点起始、再点结束，
// 起止同一天就是选某一天；选完结束日期自动收起。日期一律用本地时区的 YYYY-MM-DD。
const PANEL_WIDTH = 292;
const PANEL_HEIGHT = 392;
// 生成记录表格的固定高度（像素）。
const TABLE_HEIGHT = 300;
const pad2 = value => String(value).padStart(2, '0');
const dayKey = date => date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());

/**
 * 时间段选择器。
 * @param {object} props value 为 { from, to }（YYYY-MM-DD，可空）；onChange 回新的 { from, to }。
 * @returns {object} React 元素。
 */
function DateRangePicker({ value, onChange, t, disabled }) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => { const base = new Date(); return { year: base.getFullYear(), month: base.getMonth() }; });
  const [position, setPosition] = useState({ top: 8, left: 8 });
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const openPanel = () => {
    const rect = triggerRef.current?.getBoundingClientRect?.();
    const viewportWidth = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 800 : window.innerHeight;
    const left = rect ? Math.max(8, Math.min(rect.left, viewportWidth - PANEL_WIDTH - 8)) : 8;
    const top = rect ? Math.max(8, Math.min(rect.bottom + 6, viewportHeight - PANEL_HEIGHT - 8)) : 8;
    const base = value.from ? new Date(value.from + 'T00:00:00') : new Date();
    setCursor({ year: base.getFullYear(), month: base.getMonth() });
    setPosition({ top, left });
    setOpen(true);
  };
  // 悬浮面板的焦点与关闭：打开时焦点进面板，Tab 在面板内循环，Esc 或点外面收起，收起后焦点回到按钮。
  useEffect(() => {
    if (!open) return undefined;
    const panel = panelRef.current;
    panel?.focus?.();
    const focusable = () => Array.from(panel?.querySelectorAll?.('button:not([disabled])') || []);
    const onKeyDown = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); return; }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    const onPointerDown = event => {
      const target = event.target;
      if (panel?.contains?.(target) || triggerRef.current?.contains?.(target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onPointerDown, true);
      triggerRef.current?.focus?.();
    };
  }, [open]);
  const pick = date => {
    const key = dayKey(date);
    const completing = !!value.from && !value.to;
    if (!completing) onChange({ from: key, to: '' });
    else if (key < value.from) onChange({ from: key, to: value.from });
    else onChange({ from: value.from, to: key });
    if (completing) setOpen(false);
  };
  const quick = days => {
    const end = new Date(); const start = new Date();
    start.setDate(end.getDate() - (days - 1));
    onChange({ from: dayKey(start), to: dayKey(end) });
    setOpen(false);
  };
  const summary = value.from && value.to ? t('settings.tasks.range.between', { from: value.from, to: value.to })
    : value.from ? t('settings.tasks.range.from', { from: value.from }) : t('settings.tasks.range.all');
  const first = new Date(cursor.year, cursor.month, 1);
  const offset = (first.getDay() + 6) % 7;
  const total = new Date(cursor.year, cursor.month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let day = 1; day <= total; day++) cells.push(new Date(cursor.year, cursor.month, day));
  while (cells.length % 7) cells.push(null);
  const todayKey = dayKey(new Date());
  const edge = key => key === value.from || key === value.to;
  const inRange = key => !!value.from && !!value.to && key > value.from && key < value.to;
  const navStyle = { ...ui.button, width: 28, height: 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
  const chipStyle = { ...ui.button, height: 28, padding: '0 10px', fontSize: 12 };
  const panel = open ? h('div', {
    ref: node => { panelRef.current = node; }, role: 'dialog', 'aria-label': t('settings.tasks.range.label'), tabIndex: -1,
    'data-month': cursor.year + '-' + pad2(cursor.month + 1),
    style: { position: 'fixed', top: position.top, left: position.left, width: PANEL_WIDTH, zIndex: 50, display: 'grid', gap: 8, padding: 12, border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-lg, 16px)', background: 'var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1))', boxShadow: 'var(--dsw-elevation-prominent)', color: 'var(--dsw-alias-label-primary)', outline: 'none' },
  },
    h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
      h('button', { type: 'button', 'aria-label': t('settings.tasks.range.prev'), onClick: () => setCursor(previous => (previous.month === 0 ? { year: previous.year - 1, month: 11 } : { year: previous.year, month: previous.month - 1 })), style: navStyle }, '‹'),
      h('span', { style: { fontSize: 13, fontWeight: 600 } }, t('settings.tasks.range.monthTitle', { year: cursor.year, month: cursor.month + 1 })),
      h('button', { type: 'button', 'aria-label': t('settings.tasks.range.next'), onClick: () => setCursor(previous => (previous.month === 11 ? { year: previous.year + 1, month: 0 } : { year: previous.year, month: previous.month + 1 })), style: navStyle }, '›')),
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, fontSize: 11, color: 'var(--dsw-alias-label-tertiary)', textAlign: 'center' } },
      ...String(t('settings.tasks.range.weekdays')).split(',').map((label, index) => h('span', { key: index }, label))),
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 } },
      ...cells.map((date, index) => (date ? h('button', {
        key: dayKey(date), type: 'button', 'aria-label': dayKey(date), 'aria-pressed': edge(dayKey(date)) ? 'true' : undefined,
        onClick: () => pick(date),
        style: {
          height: 34, padding: 0, fontSize: 12, cursor: 'pointer', borderRadius: 8,
          border: dayKey(date) === todayKey ? '0.5px solid var(--dsw-alias-brand-primary)' : 0,
          background: edge(dayKey(date)) ? 'var(--dsw-alias-brand-primary)' : inRange(dayKey(date)) ? 'var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12))' : 'transparent',
          color: edge(dayKey(date)) ? 'var(--dsw-alias-bg-base, #fff)' : 'inherit',
        },
      }, date.getDate()) : h('span', { key: 'blank-' + index })))),
    h('p', { style: { ...ui.hint, margin: 0 } }, t('settings.tasks.range.hint')),
    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
      h('button', { type: 'button', onClick: () => quick(1), style: chipStyle }, t('settings.tasks.range.today')),
      h('button', { type: 'button', onClick: () => quick(7), style: chipStyle }, t('settings.tasks.range.7d')),
      h('button', { type: 'button', onClick: () => quick(30), style: chipStyle }, t('settings.tasks.range.30d')),
      h('button', { type: 'button', onClick: () => { onChange({ from: '', to: '' }); setOpen(false); }, style: { ...chipStyle, marginLeft: 'auto' } }, t('settings.tasks.range.clear')))) : null;
  return h('div', { style: { display: 'grid', gap: 6 } },
    h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, t('settings.tasks.col.created')),
    h('button', {
      ref: node => { triggerRef.current = node; }, type: 'button', 'aria-label': t('settings.tasks.col.created'),
      'aria-expanded': open ? 'true' : 'false', disabled,
      onClick: () => (open ? setOpen(false) : openPanel()),
      style: { ...ui.control, height: 32, maxWidth: 220, display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, cursor: 'pointer', textAlign: 'left' },
    }, h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, summary), h('span', { 'aria-hidden': 'true' }, '▾')),
    panel);
}
/** 文件所在目录。 */
function dirOf(file) {
  return String(file || '').replace(/[\\/][^\\/]+$/, '');
}
// 宿主 open-in-app 的文件管理器条目（Windows 资源管理器、macOS Finder、Linux xdg-open）。
const FILE_MANAGER_APPS = ['explorer', 'finder', 'filemanager'];

/** 当前平台对应的文件管理器条目。 */
function fileManagerApp() {
  const hint = typeof navigator === 'undefined' ? '' : String(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '');
  if (/win/i.test(hint)) return 'explorer';
  if (/mac|darwin/i.test(hint)) return 'finder';
  return 'filemanager';
}

/**
 * 用宿主自带的 open-in-app 在文件管理器里打开目录：点了就直接开，不先查应用列表（少一次往返）。
 * 直接开失败时再按宿主给出的应用列表试一次；宿主没有这个能力时抛错，由调用方提示手动打开。
 */
async function openFolderRequest(path) {
  const open = app => fetch('/open-in-app/open', {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ app, path }),
  });
  let response = await open(fileManagerApp());
  if (response.ok) return;
  const appsResponse = await fetch('/open-in-app/apps', { credentials: 'same-origin' });
  if (!appsResponse.ok) throw new Error('HTTP ' + response.status);
  const catalog = await appsResponse.json();
  const app = FILE_MANAGER_APPS.find(id => Array.isArray(catalog?.apps) && catalog.apps.includes(id));
  if (!app) throw new Error('宿主没有可用的文件管理器');
  response = await open(app);
  if (!response.ok) throw new Error('HTTP ' + response.status);
}

/**
 * 设置页的「多模态生成」区块：全部生成记录、状态、下载剩余时间，以及手动下载 / 删除 / 清理失效记录。
 * @param {object} props 组件属性（t 为翻译函数）。
 * @returns {object} React 元素。
 */
export function MinimaxTasksSection({ t = zhT, autoCleanDays = 0, onSaveAutoClean }) {
  const [state, setState] = useState({ status: 'loading', tasks: [], message: '' });
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [keepDays, setKeepDays] = useState(180);
  const [savedDialog, setSavedDialog] = useState(false);
  const savedDialogRef = useRef(null);
  const savedTriggerRef = useRef(null);
  const [filter, setFilter] = useState({ kind: '', status: '', from: '', to: '', workspace: '' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [detailId, setDetailId] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const confirmRef = useRef(null);
  const confirmOpenRef = useRef(false);
  confirmOpenRef.current = confirmDelete;
  const [refreshing, setRefreshing] = useState(false);
  const [hover, setHover] = useState(false);
  const iconRef = useRef(null);
  const spinRef = useRef(null);
  const dialogRef = useRef(null);
  const triggerRef = useRef(null);
  const alive = useRef(true);
  const loader = useRef(null);
  const load = async () => {
    try {
      const value = await tasksRequest('list');
      if (alive.current) setState({ status: 'ready', tasks: Array.isArray(value.tasks) ? value.tasks : [], message: '' });
    } catch (error) {
      if (!alive.current) return;
      setState(previous => ({ status: previous.tasks.length ? 'ready' : 'error', tasks: previous.tasks, message: error?.code === 'endpoint-missing' ? t('settings.tasks.endpointMissing') : error?.message || '' }));
    }
  };
  loader.current = load;
  // 手动刷新：图标旋转到请求返回；至少转半秒，快速返回的请求也有反馈。
  const stopSpin = () => { spinRef.current?.cancel?.(); spinRef.current = null; };
  const refreshNow = async () => {
    stopSpin();
    spinRef.current = iconRef.current?.animate?.([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 600, iterations: Infinity, easing: 'linear' }) || null;
    setRefreshing(true);
    const started = Date.now();
    try { await load(); }
    finally {
      const rest = 500 - (Date.now() - started);
      if (rest > 0) await new Promise(resolve => setTimeout(resolve, rest));
      stopSpin(); setRefreshing(false);
    }
  };
  useEffect(() => {
    alive.current = true;
    void load();
    const timer = setInterval(() => { void loader.current?.(); }, TASKS_REFRESH_MS);
    // 浏览器里 setInterval 返回数字（没有 unref，空操作）；Node 下不让定时器吊住进程。
    timer?.unref?.();
    return () => { alive.current = false; clearInterval(timer); stopSpin(); };
  }, []);
  // 失败时把原因说出来：宿主还没有接口（没重启）时明确提示重启，别让人以为点了没反应。
  const describeError = error => (error?.code === 'endpoint-missing' ? t('settings.tasks.endpointMissing') : error?.message || t('error.unknown'));
  useToastDismiss(notice, () => setNotice(''));
  const act = async (key, method, args, describe) => {
    setBusy(key);
    try {
      const value = await tasksRequest(method, args);
      if (alive.current) setNotice(describe(value));
      return true;
    } catch (error) {
      if (alive.current) setNotice(describeError(error));
      return false;
    } finally {
      if (alive.current) setBusy('');
    }
    await load();
  };
  // 详情弹窗的焦点：打开时把焦点放进去，Tab 在弹窗内循环，Esc 关闭，关闭后焦点回到「详情」按钮。
  useEffect(() => {
    if (!detailId) return undefined;
    const node = dialogRef.current;
    const focusable = () => Array.from(node?.querySelectorAll?.('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') || []).filter(element => !element.disabled);
    focusable()[0]?.focus?.();
    const onKeyDown = event => {
      if (confirmOpenRef.current) return; // 删除确认框在最上面，键盘交给它
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setDetailId(''); return; }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => { document.removeEventListener('keydown', onKeyDown, true); triggerRef.current?.focus?.(); };
  }, [detailId]);
  // 删除确认框的焦点：打开时焦点进框，Tab 在框内循环，Esc 关闭。
  useEffect(() => {
    if (!confirmDelete) return undefined;
    const panel = confirmRef.current;
    panel?.focus?.();
    const focusable = () => Array.from(panel?.querySelectorAll?.('button:not([disabled])') || []);
    const onKeyDown = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setConfirmDelete(false); return; }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => { document.removeEventListener('keydown', onKeyDown, true); };
  }, [confirmDelete]);
  const now = Date.now();
  const all = state.tasks;
  // 批量清理已保存记录：点按钮弹窗，在弹窗里选保留时间、看条数与占用，再确认删除。
  const savedTargets = all.filter(task => task.status === 'saved' && Date.parse(task.createdAt) < Date.now() - keepDays * 24 * 3600 * 1000);
  const savedBytes = savedTargets.reduce((sum, task) => sum + (task.files || []).reduce((inner, file) => inner + (Number(file.size) || 0), 0), 0);
  useEffect(() => {
    if (!savedDialog) return undefined;
    const panel = savedDialogRef.current;
    panel?.focus?.();
    const focusable = () => Array.from(panel?.querySelectorAll?.('button:not([disabled]), select:not([disabled])') || []);
    const onKeyDown = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setSavedDialog(false); return; }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => { document.removeEventListener('keydown', onKeyDown, true); savedTriggerRef.current?.focus?.(); };
  }, [savedDialog]);
  // 删除确认：对话框保持打开并显示处理中，成功才关闭；失败时提示原因，对话框留着可以再试。
  const confirmSavedDelete = async () => {
    setBusy('saved');
    try {
      const value = await tasksRequest('removeSavedBefore', { days: keepDays });
      if (alive.current) setNotice(t('settings.tasks.message.clearedSaved', { count: value.removed, size: formatBytes(value.bytes) }));
      setSavedDialog(false);
    } catch (error) {
      if (alive.current) setNotice(describeError(error));
    } finally {
      if (alive.current) setBusy('');
    }
    await load();
  };
  const confirmRecordDelete = async () => {
    if (!detailId) return;
    setBusy(detailId);
    try {
      await tasksRequest('remove', { taskId: detailId, force: true });
      if (alive.current) setNotice(t('settings.tasks.message.removed'));
      setConfirmDelete(false); setDetailId('');
    } catch (error) {
      if (alive.current) setNotice(describeError(error));
    } finally {
      if (alive.current) setBusy('');
    }
    await load();
  };
  const cell = { padding: '8px 6px', borderBottom: '0.5px solid var(--dsw-alias-border-l4)', verticalAlign: 'middle', fontSize: 12 };
  const cleanupLabel = { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' };
  // 表格超过最大高度时内部滚动，表头吸顶。
  const headStyle = { ...ui.head, position: 'sticky', top: 0, zIndex: 1, background: 'var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2))' };
  const smallButton = { ...ui.button, height: 28, padding: '0 10px' };
  // 筛选与分页都在前端做：列表本身不大，没必要为每个组合各发一次请求。
  const workspaces = [...new Set(all.map(task => task.workspace).filter(Boolean))].sort();
  const matches = task => {
    if (filter.kind && task.kind !== filter.kind) return false;
    if (filter.status && task.status !== filter.status) return false;
    if (filter.workspace && task.workspace !== filter.workspace) return false;
    if (filter.from || filter.to) {
      // 时间段：按本地日期算，含起止当天；不填的一端不限。
      const created = Date.parse(task.createdAt);
      if (!Number.isFinite(created)) return false;
      if (filter.from && created < new Date(filter.from + 'T00:00:00').getTime()) return false;
      if (filter.to && created > new Date(filter.to + 'T23:59:59.999').getTime()) return false;
    }
    return true;
  };
  // 列表固定按创建时间倒序（由宿主返回），这里只做筛选与分页。
  const tasks = all.filter(matches);
  const pageCount = Math.max(1, Math.ceil(tasks.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visible = tasks.slice((safePage - 1) * pageSize, safePage * pageSize);
  // 改筛选条件就回到第一页，否则会停在一个空页上。
  const updateFilter = patch => { setFilter(previous => ({ ...previous, ...patch })); setPage(1); };
  const row = task => {
    const status = h('td', { style: cell },
      h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, color: STATUS_COLORS[task.status] || 'inherit' } },
        h('span', { 'aria-hidden': 'true', style: { width: 6, height: 6, borderRadius: '50%', background: 'currentColor', flex: 'none' } }),
        h('span', { title: task.error || undefined }, t('settings.tasks.status.' + task.status))),
      task.status !== 'saved' && task.status !== 'expired' && task.expiresAt ? h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 11 } }, remainingText(task.expiresAt, now, t)) : null);
    const open = h('button', {
      type: 'button', 'aria-label': t('settings.tasks.action.detail') + ' ' + task.id,
      onClick: event => { triggerRef.current = event?.currentTarget || null; setConfirmDelete(false); setDetailId(task.id); },
      style: smallButton,
    }, t('settings.tasks.action.detail'));
    const remove = task.canDelete ? h('button', {
      type: 'button', disabled: !!busy, 'aria-label': t('settings.tasks.action.delete') + ' ' + task.id,
      onClick: () => act(task.id, 'remove', { taskId: task.id }, () => t('settings.tasks.message.removed')),
      style: { ...ui.danger, height: 28, padding: '0 10px' },
    }, busy === task.id ? t('settings.tasks.action.working') : t('settings.tasks.action.delete')) : null;
    const workspace = h('td', { style: cell, title: task.workspace || undefined }, task.workspace ? baseName(task.workspace) : t('settings.tasks.workspace.unknown'));
    return h('tr', { key: task.id },
      h('td', { style: cell }, createdText(task.createdAt)),
      h('td', { style: cell }, h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } }, h(KindIcon, { kind: task.kind }), t('settings.tasks.kind.' + task.kind))),
      status,
      workspace,
      h('td', { style: cell }, h('div', { style: { display: 'flex', gap: 6 } }, open, remove)));
  };
  const select = (key, label, options) => h('label', { style: { ...ui.label, minWidth: 0 } }, label,
    h('select', {
      value: filter[key], 'aria-label': label, disabled: !!busy,
      onChange: event => updateFilter({ [key]: event.target.value }),
      style: { ...ui.control, height: 32, maxWidth: 200 },
    }, ...options.map(option => h('option', { key: option.value, value: option.value }, option.label))));
  const option = (value, label) => ({ value, label });
  const filters = h('div', { style: { ...ui.row, alignItems: 'flex-end' } },
    h(DateRangePicker, {
      value: { from: filter.from, to: filter.to }, t, disabled: !!busy,
      onChange: next => updateFilter({ from: next.from, to: next.to }),
    }),
    select('kind', t('settings.tasks.col.kind'), [option('', t('settings.tasks.filter.all')), ...['image', 'video', 'speech', 'music'].map(kind => option(kind, t('settings.tasks.kind.' + kind)))]),
    select('status', t('settings.tasks.col.status'), [option('', t('settings.tasks.filter.all')), ...['submitting', 'generating', 'downloading', 'saved', 'download-failed', 'expired', 'failed', 'submission-unknown'].map(status => option(status, t('settings.tasks.status.' + status)))]),
    select('workspace', t('settings.tasks.col.workspace'), [option('', t('settings.tasks.filter.all')), ...workspaces.map(path => option(path, workspaceLabel(path, workspaces)))]),
    h('button', {
      type: 'button', disabled: !!busy || refreshing, 'aria-label': t('settings.tasks.action.refresh'), title: t('settings.tasks.action.refresh'),
      'aria-busy': refreshing ? 'true' : undefined,
      onClick: () => { void refreshNow(); },
      onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false),
      style: { ...ui.button, height: 32, padding: '0 10px', marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, background: hover ? 'var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-1))' : ui.button.background },
    }, h('svg', { ref: node => { iconRef.current = node; }, width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', style: { transformBox: 'fill-box', transformOrigin: 'center', flex: 'none' } },
      h('path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.5-3.7', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
      h('path', { d: 'M13.4 2.4v3h-3', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' })),
    t('settings.tasks.action.refresh')));
  // 表头与筛选始终显示：没有记录时表体给一行空状态，而不是整块藏起来。
  const emptyRow = h('tr', { key: 'empty' },
    h('td', { colSpan: 5, style: { ...cell, color: 'var(--dsw-alias-label-tertiary)' } }, all.length ? t('settings.tasks.noMatch') : t('settings.tasks.empty')));
  // 表格区域固定高度：记录多少都不改变区块高度，超出的部分在内部滚动。
  const table = h('div', { style: { overflowX: 'auto', overflowY: 'auto', height: TABLE_HEIGHT, minWidth: 0, maxWidth: '100%' } },
    h('table', { style: ui.table },
      h('thead', null, h('tr', null, ...['created', 'kind', 'status', 'workspace', 'actions'].map(column => h('th', { key: column, style: headStyle }, t('settings.tasks.col.' + column))))),
      h('tbody', null, ...(visible.length ? visible.map(row) : [emptyRow]))));
  // 分页：记录多时不把整张表铺开。条数也放在这一行。
  const countText = tasks.length === all.length ? t('settings.tasks.count.all', { total: all.length }) : t('settings.tasks.count.filtered', { shown: tasks.length, total: all.length });
  const pager = h('div', { style: { ...ui.row, justifyContent: 'flex-end', alignItems: 'center' } },
    h('span', { style: { ...ui.hint, marginRight: 'auto' } }, countText + ' · ' + t('settings.tasks.page.info', { page: safePage, pages: pageCount })),
    h('select', {
      value: String(pageSize), 'aria-label': t('settings.tasks.page.size'), disabled: !!busy,
      onChange: event => { setPageSize(Number(event.target.value)); setPage(1); },
      style: { ...ui.control, height: 28, maxWidth: 110 },
    }, ...[10, 20, 50].map(size => h('option', { key: size, value: String(size) }, t('settings.tasks.page.sizeOption', { size })))),
    h('button', { type: 'button', disabled: safePage <= 1 || !!busy, onClick: () => setPage(safePage - 1), style: smallButton }, t('settings.tasks.page.prev')),
    h('button', { type: 'button', disabled: safePage >= pageCount || !!busy, onClick: () => setPage(safePage + 1), style: smallButton }, t('settings.tasks.page.next')));
  // 详情弹窗：完整信息与手动下载都在这里，列表只留必要字段。
  const detail = detailId ? all.find(task => task.id === detailId) : null;
  // 打开文件夹：点了直接开，不设忙碌状态、也不弹成功提示；只有打不开时才提示手动打开的路径。
  const openFolder = async file => {
    const dir = dirOf(file);
    try {
      await openFolderRequest(dir);
    } catch (error) {
      if (alive.current) setNotice(t('settings.tasks.message.folderFailed', { message: error?.message || '' }) + dir);
    }
  };
  const field = (label, value) => h('div', { style: { display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr)', gap: 8, fontSize: 13, lineHeight: 1.6 } },
    h('span', { style: { color: 'var(--dsw-alias-label-tertiary)' } }, label),
    h('span', { style: { minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' } }, value));
  const dialog = detail ? h('div', {
    role: 'presentation',
    style: { position: 'fixed', inset: 0, zIndex: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'var(--dsw-alias-bg-scrim, rgba(0, 0, 0, 0.4))' },
    onMouseDown: event => { if (event.target === event.currentTarget) setDetailId(''); },
  },
    h('div', {
      ref: node => { dialogRef.current = node; }, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('settings.tasks.detail.title'),
      style: { width: 'min(720px, 100%)', maxHeight: '80vh', overflowY: 'auto', display: 'grid', gap: 12, padding: 20, border: 0, borderRadius: 'var(--dsw-radius-xl, 20px)', background: 'var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1))', boxShadow: 'var(--dsw-elevation-prominent)', color: 'var(--dsw-alias-label-primary)' },
    },
      h('h3', { style: ui.titleRow }, h(SectionIcon, { kind: 'tasks' }), h('span', null, t('settings.tasks.kind.' + detail.kind) + ' · ' + (detail.model || '—'))),
      field(t('settings.tasks.detail.status'), t('settings.tasks.status.' + detail.status) + (detail.error ? '：' + detail.error : '')),
      detail.upstreamStatus ? field(t('settings.tasks.detail.upstreamStatus'), detail.upstreamStatus) : null,
      field(t('settings.tasks.detail.id'), detail.id),
      field(t('settings.tasks.detail.workspace'), detail.workspace || t('settings.tasks.workspace.unknown')),
      field(t('settings.tasks.detail.created'), createdText(detail.createdAt) + ' · ' + t('settings.tasks.detail.updated') + ' ' + createdText(detail.updatedAt)),
      field(t('settings.tasks.detail.remaining'), (detail.status === 'saved' ? t('settings.tasks.remaining.saved') : remainingText(detail.expiresAt, now, t)) + (detail.expiresAt && detail.status !== 'saved' ? '（' + createdText(detail.expiresAt) + '）' : '')),
      field(t('settings.tasks.detail.prompt'), detail.prompt || '—'),
      detail.params ? field(t('settings.tasks.detail.params'), JSON.stringify(detail.params, null, 2)) : null,
      field(t('settings.tasks.detail.files'), detail.files?.length ? detail.files.map(file => file.path + '（' + file.mime + '，' + file.size + ' 字节）').join('\n') : t('settings.tasks.detail.noFiles')),
      field(t('settings.tasks.detail.downloadUrls'), detail.downloadUrls?.length ? detail.downloadUrls.join('\n')
        : detail.status === 'saved' ? t('settings.tasks.detail.downloadUrls.none')
          : t('settings.tasks.detail.downloadUrls.pending')),
      h('div', { style: { ...ui.row, justifyContent: 'flex-end' } },
        detail.files?.length ? h('button', {
          type: 'button', disabled: !!busy, onClick: () => { void openFolder(detail.files[0].path); }, style: ui.button,
        }, t('settings.tasks.action.openFolder')) : null,
        detail.canDownload ? h('button', {
          type: 'button', disabled: !!busy,
          onClick: () => act(detail.id, 'download', { taskId: detail.id }, value => t('settings.tasks.message.downloaded', { status: t('settings.tasks.status.' + value.task?.status) })),
          style: ui.primary,
        }, busy === detail.id ? t('settings.tasks.action.working') : detail.status === 'saved' ? t('settings.tasks.action.redownload') : t('settings.tasks.action.download')) : null,
        // 失效记录直接删；已保存的记录弹出确认框，因为会删掉已保存的文件。
        detail.canDelete || detail.status === 'saved' ? h('button', {
          type: 'button', disabled: !!busy,
          onClick: () => {
            if (detail.status === 'saved') { setConfirmDelete(true); return; }
            void act(detail.id, 'remove', { taskId: detail.id, force: false }, () => t('settings.tasks.message.removed')).then(() => setDetailId(''));
          },
          style: ui.danger,
        }, busy === detail.id ? t('settings.tasks.action.working') : detail.status === 'saved' ? t('settings.tasks.action.deleteSaved') : t('settings.tasks.action.delete')) : null,
        h('button', { type: 'button', onClick: () => setDetailId(''), style: ui.button }, t('settings.tasks.detail.close'))))) : null;
  // 删除已保存记录的确认框：会连同插件存储里的文件一起删，不可恢复。
  const deleteConfirmNode = confirmDelete && detail ? h('div', {
    role: 'presentation',
    style: { position: 'fixed', inset: 0, zIndex: 45, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'var(--dsw-alias-bg-scrim, rgba(0, 0, 0, 0.4))' },
    onMouseDown: event => { if (event.target === event.currentTarget) setConfirmDelete(false); },
  },
    h('div', {
      ref: node => { confirmRef.current = node; }, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('settings.tasks.delete.title'), tabIndex: -1,
      style: { width: 'min(380px, 100%)', display: 'grid', gap: 12, padding: 20, border: 0, borderRadius: 'var(--dsw-radius-xl, 20px)', background: 'var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1))', boxShadow: 'var(--dsw-elevation-prominent)', color: 'var(--dsw-alias-label-primary)', outline: 'none' },
    },
      h('h3', { style: ui.title }, t('settings.tasks.delete.title')),
      h('p', { style: { ...ui.hint, margin: 0 } }, t('settings.tasks.delete.text')),
      h('div', { style: { ...ui.row, justifyContent: 'flex-end' } },
        h('button', { type: 'button', disabled: !!busy, onClick: () => setConfirmDelete(false), style: ui.button }, t('settings.tasks.detail.close')),
        h('button', {
          type: 'button', disabled: !!busy, style: ui.danger,
          onClick: () => { void confirmRecordDelete(); },
        }, busy === detail.id ? t('settings.tasks.action.working') : t('settings.tasks.action.confirmDelete'))))) : null;
  // 批量清理已保存记录的弹窗：选保留时间 → 看将删除的条数与占用 → 确认。
  const savedDialogNode = savedDialog ? h('div', {
    role: 'presentation',
    style: { position: 'fixed', inset: 0, zIndex: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'var(--dsw-alias-bg-scrim, rgba(0, 0, 0, 0.4))' },
    onMouseDown: event => { if (event.target === event.currentTarget) setSavedDialog(false); },
  },
    h('div', {
      ref: node => { savedDialogRef.current = node; }, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('settings.tasks.savedCleanup.title'), tabIndex: -1,
      style: { width: 'min(420px, 100%)', display: 'grid', gap: 12, padding: 20, border: 0, borderRadius: 'var(--dsw-radius-xl, 20px)', background: 'var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1))', boxShadow: 'var(--dsw-elevation-prominent)', color: 'var(--dsw-alias-label-primary)', outline: 'none' },
    },
      h('h3', { style: ui.title }, t('settings.tasks.savedCleanup.title')),
      h('label', { style: ui.label }, t('settings.tasks.savedCleanup.range'),
        h('select', {
          value: String(keepDays), 'aria-label': t('settings.tasks.savedCleanup.range'),
          onChange: event => setKeepDays(Number(event.target.value)), style: ui.control,
        }, ...[7, 30, 90, 180].map(days => h('option', { key: days, value: String(days) }, t('settings.tasks.savedCleanup.days', { days }))))),
      h('p', { style: { ...ui.hint, margin: 0 } }, savedTargets.length ? t('settings.tasks.message.confirmSaved', { count: savedTargets.length, size: formatBytes(savedBytes) }) : t('settings.tasks.message.noneSaved')),
      h('p', { style: { ...ui.hint, margin: 0 } }, t('settings.tasks.cleanup.hint')),
      h('div', { style: { ...ui.row, justifyContent: 'flex-end' } },
        h('button', { type: 'button', disabled: !!busy, onClick: () => setSavedDialog(false), style: ui.button }, t('settings.tasks.detail.close')),
        h('button', { type: 'button', disabled: !!busy || !savedTargets.length, onClick: () => { void confirmSavedDelete(); }, style: ui.danger }, busy === 'saved' ? t('settings.tasks.action.working') : t('settings.tasks.savedCleanup.confirm'))))) : null;
  return h('section', { style: ui.card },
    h('h3', { style: ui.titleRow }, h(SectionIcon, { kind: 'tasks' }), h('span', null, t('settings.tasks.title'))),
    h('p', { style: ui.hint }, t('settings.tasks.hint')),
    state.status === 'loading' ? h('p', { style: ui.hint }, t('settings.tasks.loading')) : null,
    state.status === 'error' ? h('p', { role: 'alert', style: ui.alert }, t('settings.tasks.failed', { message: state.message || t('error.unknown') })) : null,
    filters,
    table,
    pager,
    dialog,
    deleteConfirmNode,
    savedDialogNode,
    h('div', { style: { display: 'grid', gap: 10, borderTop: '0.5px solid var(--dsw-alias-border-l4)', paddingTop: 12 } },
      h('h4', { style: { margin: 0, fontSize: 13, fontWeight: 600 } }, t('settings.tasks.cleanup.title')),
      // 两行两列：第一行 失效记录 + 自动清理；第二行 下载失败重试 + 清理已保存。
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, alignItems: 'end' } },
        h('div', { style: { display: 'grid', gap: 6 } },
          h('span', { style: cleanupLabel }, t('settings.tasks.cleanup.invalid')),
          h('button', {
            type: 'button', disabled: !!busy, style: { ...ui.button, justifySelf: 'start' },
            onClick: () => act('clear', 'clearInvalid', {}, value => (value.removed ? t('settings.tasks.message.cleared', { count: value.removed }) : t('settings.tasks.message.none'))),
          }, busy === 'clear' ? t('settings.tasks.action.working') : t('settings.tasks.action.clear'))),
        h('div', { style: { display: 'grid', gap: 6 } },
          h('span', { style: cleanupLabel }, t('settings.tasks.autoClean.label')),
          h('select', {
            value: String(autoCleanDays), 'aria-label': t('settings.tasks.autoClean.label'), disabled: !!busy,
            onChange: async event => {
              const days = Number(event.target.value);
              const saved = await onSaveAutoClean?.(days);
              if (saved) setNotice(days ? t('settings.tasks.autoClean.saved', { days }) : t('settings.tasks.autoClean.savedOff'));
            },
            style: { ...ui.control, height: 32, maxWidth: 160 },
          }, ...[0, 7, 30, 90].map(days => h('option', { key: days, value: String(days) }, days ? t('settings.tasks.autoClean.days', { days }) : t('settings.tasks.autoClean.off'))))),
        h('div', { style: { display: 'grid', gap: 6 } },
          h('span', { style: cleanupLabel }, t('settings.tasks.retryFailed.label')),
          h('button', {
            type: 'button', disabled: !!busy || !all.some(task => task.status === 'download-failed'), style: { ...ui.button, justifySelf: 'start' },
            onClick: () => act('retry', 'retryFailedDownloads', {}, value => t('settings.tasks.message.retried', { retried: value.retried, saved: value.saved, failed: value.failed })),
          }, busy === 'retry' ? t('settings.tasks.action.working') : t('settings.tasks.retryFailed.button'))),
        h('div', { style: { display: 'grid', gap: 6 } },
          h('span', { style: cleanupLabel }, t('settings.tasks.savedCleanup.label')),
          h('button', {
            type: 'button', disabled: !!busy, style: { ...ui.button, justifySelf: 'start' },
            ref: node => { savedTriggerRef.current = node; },
            onClick: () => setSavedDialog(true),
          }, t('settings.tasks.savedCleanup.run')))),
      h('p', { style: { ...ui.hint, margin: 0 } }, t('settings.tasks.cleanup.hint'))),
    h(Toast, { message: notice }));
}

// 「模型」页里 MiniMax 行的插件名标签。宿主只允许通过 provider-card 槽位扩展卡片内部，
// 槽位内容默认另起一行；这里测量行名位置后绝对定位，视觉上贴在 MiniMax 后面，和「自定义」标签同一观感。
function ProviderCardBadge(props) {
  const t = typeof props?.t === 'function' ? props.t : zhT;
  const provider = props?.provider;
  const displayName = provider?.displayName || 'MiniMax';
  const [pos, setPos] = useState(null);
  const [probe, setProbe] = useState({ status: 'testing' });
  const chip = useRef(null);
  const started = useRef(false);
  useEffect(() => {
    const node = chip.current;
    if (!node || typeof node.closest !== 'function') return undefined;
    const card = node.closest('li');
    if (!card) return undefined;
    const name = Array.from(card.querySelectorAll('span')).find(el => el.children.length === 0 && (el.textContent || '').trim() === displayName);
    if (!name) return undefined;
    // 「编辑」按钮原本打开宿主的只读内联编辑器；改成直接切到 MiniMax 设置页签。
    // 捕获阶段拦截，阻止宿主的 onClick 再把编辑器打开。
    const onEditClick = event => {
      const target = event.target;
      const edit = target && typeof target.closest === 'function' ? target.closest('button[aria-label*="(minimax-api)"]') : null;
      if (!edit) return;
      const scope = card.closest('[role="dialog"]') || document;
      const tabLabel = t('settings.section.label');
      const tab = Array.from(scope.querySelectorAll('button')).find(button => (button.textContent || '').trim() === tabLabel);
      if (!tab) return;
      event.preventDefault();
      event.stopPropagation();
      tab.click();
    };
    card.addEventListener('click', onEditClick, true);
    const previous = card.style.position;
    const computed = typeof getComputedStyle === 'function' ? getComputedStyle(card) : null;
    if (!computed || computed.position === 'static') card.style.position = 'relative';
    const place = () => {
      const cr = card.getBoundingClientRect();
      const nr = name.getBoundingClientRect();
      const h = node.getBoundingClientRect().height || 18;
      const borderLeft = parseFloat(computed?.borderLeftWidth || '0') || 0;
      const borderTop = parseFloat(computed?.borderTopWidth || '0') || 0;
      setPos({ left: nr.right - (cr.left + borderLeft) + 8, top: nr.top - (cr.top + borderTop) + (nr.height - h) / 2 });
    };
    place();
    window.addEventListener('resize', place);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    observer?.observe(card);
    // 设置页的行列表是 flex 列。把带「自定义」rowTag 的行排到本行之后（order: 1），
    // 这样 MiniMax 会出现在自定义 provider 前面；只改展示顺序，不动宿主数据。
    const list = card.parentElement;
    const originalOrder = new Map();
    const reorder = () => {
      if (!list) return;
      for (const item of Array.from(list.children)) {
        if (item === card || !item.style) continue;
        const custom = !!item.querySelector?.('span[class*="rowTag"]');
        if (custom) {
          if (!originalOrder.has(item)) originalOrder.set(item, item.style.order);
          item.style.order = '1';
        } else if (originalOrder.has(item)) {
          item.style.order = originalOrder.get(item);
          originalOrder.delete(item);
        }
      }
    };
    reorder();
    const mutations = list && typeof MutationObserver === 'function' ? new MutationObserver(reorder) : null;
    mutations?.observe(list, { childList: true });
    return () => {
      window.removeEventListener('resize', place);
      observer?.disconnect();
      mutations?.disconnect();
      for (const [item, order] of originalOrder) item.style.order = order;
      card.removeEventListener('click', onEditClick, true);
      card.style.position = previous;
    };
  }, [displayName]);
  // 打开「模型」页即测一次；没有按钮。StrictMode 下也只发一次请求。
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    setProbe({ status: 'testing' });
    probeRequest().then(value => {
      setProbe({ status: 'ok', latencyMs: value.latencyMs });
    }).catch(error => {
      setProbe(error?.code === 'endpoint-missing' ? { status: 'unknown' } : { status: 'error', message: error?.message || '' });
    });
  }, []);
  const status = probe.status;
  const label = status === 'ok'
    ? t('probe.ok', { ms: Math.max(0, Math.round(Number(probe.latencyMs) || 0)) })
    : status === 'error'
      ? t('probe.fail', { message: probe.message || t('error.unknown') })
      : status === 'unknown' ? t('probe.unavailable')
        : status === 'testing' ? t('probe.testing') : t('probe.untested');
  const dotColor = status === 'ok'
    ? 'var(--dsw-alias-state-success-primary)'
    : status === 'error' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-tertiary)';
  return h('div', { ref: node => { chip.current = node; }, style: { position: 'absolute', zIndex: 1, pointerEvents: 'none', display: 'inline-flex', alignItems: 'center', gap: 6, ...(pos || { left: 0, top: 0, visibility: 'hidden' }) } },
    h('span', {
      title: t('settings.providerTag'),
      style: { display: 'inline-block', padding: '1px 6px', border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 'var(--dsw-radius-xs, 4px)', fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap', background: 'var(--dsw-alias-settings-card-fill, transparent)' },
    }, t('settings.providerTag')),
    h('span', {
      role: 'img', title: label, 'aria-label': label,
      style: { width: 8, height: 8, borderRadius: '50%', background: dotColor, flex: 'none', display: 'inline-block', pointerEvents: 'auto' },
    }));
}export function apply(ctx) {
  // 字典命名空间：官方 locale 服务可用时注册 zh/en，语言切换后槽位组件自动重渲染。
  if (typeof ctx.locale?.register === 'function') {
    ctx.effect(() => ctx.locale.register('minimaxApi', { zh, en }), 'minimax-api: dictionaries');
  }
  // 非 React 场景（documentPreview 标题）用绑定的翻译函数；旧宿主没有 locale 时回退中文。
  const t = typeof ctx.locale?.bind === 'function' ? ctx.locale.bind('minimaxApi') : zhT;
  // 槽位声明 locale: 'minimaxApi' 才会注入 t；旧宿主不支持时省略该字段。
  const locale = typeof ctx.locale?.register === 'function' ? 'minimaxApi' : undefined;
  const slotOptions = options => (locale ? { ...options, locale } : options);
  const page = props => MinimaxSettings({ ...props, remote: ctx.remote });
  // 插件设置只在设置弹窗的 MiniMax 页签里；插件详情页不放设置表单，只保留各组件的能力说明。
  // 这个槽位不提供 form，配置页自己走 remote.settings 读改写。
  ctx.slots.inject('settings.section', () => ctx.slots.register(slotOptions({ name: 'settings.section', id: PKG_NAME, order: 27, label: () => t('settings.section.label') }), page));
  // 「模型」页 MiniMax 行内的插件名标签；key 必须是 provider 目录项的 settingsNs。
  ctx.slots.inject('settings.models.provider-card', () => ctx.slots.register(slotOptions({ name: 'settings.models.provider-card', key: SETTINGS_NS }), ProviderCardBadge));
  ctx.slots.inject('plugins.row.config', () => ctx.slots.register(slotOptions({ name: 'plugins.row.config', key: PKG_NAME + '#minimax-api' }), capabilityView(CHAT_CAPABILITY_KEYS, 'settings.cap.chatSummary')));
  ctx.slots.inject('plugins.row.config', () => ctx.slots.register(slotOptions({ name: 'plugins.row.config', key: PKG_NAME + '#dsh-minimax-media' }), capabilityView(MEDIA_CAPABILITY_KEYS, 'settings.cap.mediaSummary')));
  for (const key of tools) ctx.slots.inject('tool.call.toolview', () => ctx.slots.register(slotOptions({ name: 'tool.call.toolview', key }), MinimaxToolCard));
  ctx.effect(() => ctx.documentPreviews.register({ id: MEDIA_ID, extensions: ['mp4', 'mp3', 'wav'], binaryExtensions: ['mp4', 'mp3', 'wav'], priority: 'extension', title: () => t('media.title'), loading: 'bytes-complete', wrap: false }));
  ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register(slotOptions({ name: 'sidebar.right.tab.document', key: MEDIA_ID }), MediaPreview));
  // 对话输入框里、模型选择器左侧的简易用量。数据来自宿主接口 /api/minimaxQuota/quota，密钥不过网。
  // 模型目录由宿主的模型选择插件提供（ctx.modelDirectories）：只有选中 MiniMax 提供商的模型才显示这枚胶囊。
  // 拿不到模型目录或旧宿主没有这个槽位时，只少一枚胶囊，不影响插件其余功能。
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['modelDirectories'], (scope) => {
    scope.slots.inject('conversation.input.right', () => scope.slots.register(
      slotOptions({
        name: 'conversation.input.right', id: QUOTA_ID, order: 20,
        inject: (sessionId) => {
          try {
            return { directory: scope.modelDirectories.directoryFor(sessionId).store };
          } catch {
            return {};
          }
        },
      }),
      MinimaxQuotaChip,
    ));
  });
}
