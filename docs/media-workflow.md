# 媒体任务与工具流程

本文说明 `dsh-minimax-media` 组件提供的工具、每种能力的上游接口形态、模型清单来源与请求校验，以及媒体任务的落盘、重试与失效清理语义。

## 工具清单

| 工具 | 能力 | 上游接口 |
| --- | --- | --- |
| `minimax_generate_image` | 文生图 | `POST {root}/v1/images/generations`（H3-Image 系列）或 `POST {root}/v1/image_generation`（image-01 系列） |
| `minimax_edit_image` | 按参考图编辑 | `POST {root}/v1/images/edits`（H3-Image 系列，1–16 张参考图）或 `POST {root}/v1/image_generation`（image-01 系列，1–5 张人像主体参考） |
| `minimax_generate_video` | 文生视频 / 首帧 / 尾帧 / 参考生视频 | `POST {root}/v2/video_generation`（H3 系）或 `POST {root}/v1/video_generation`（Hailuo 与 01 系） |
| `minimax_list_voices` | 查询可用音色 ID | `POST {root}/v1/get_voice` |
| `minimax_speak` | 同步文字转语音（≤10000 字符） | `POST {root}/v1/t2a_v2` |
| `minimax_speak_long` | 异步长文本语音（≤100000 字符） | 创建 `POST {root}/v1/t2a_async_v2` → 查询 `GET {root}/v1/query/t2a_async_query_v2?task_id=…` → 文件 `GET {root}/v1/files/retrieve?file_id=…` |
| `minimax_transcribe` | 语音转文字 | `POST {root}/v1/speech_to_text` |
| `minimax_generate_music` | 文本生成音乐 | `POST {root}/v1/music_generation`（官方已退役） |
| `minimax_media_status` | 查询任务状态并取回结果 | 查询 + 下载 |
| `minimax_media_retry_download` | 只重试下载 | 下载 |
| `minimax_media_list` | 列出本会话的媒体任务 | 本地记录 |
| `minimax_docs` | 按页面路径或关键词读官方文档页原文（截断到 2 万字符） | 官方文档站 |
| `minimax_api_call` | 直接调用官方规格里的同步 JSON 接口 | 规格清单里的同步 JSON 接口（multipart / 流式 / 异步不开放） |
| `minimax_models` | 刷新模型清单（`minimax-api` 组件） | 对话模型 `GET {root}/v1/models`；媒体模型来自官方接口规格 |

媒体工具与当前对话模型无关：任何聊天模型都能调用它们，不要求当前会话正在用 MiniMax 对话。

## 模型清单来自官方规格，没有默认模型

- **媒体模型清单不再写死。** 启动时从官方文档站拉取 `llms.txt` 索引和各媒体接口的 OpenAPI JSON，解析出「每个接口支持哪些模型、每个参数的类型 / 枚举 / 范围 / 必填」，缓存 24 小时（存在插件数据目录下的 `specs/`）。`minimax_models(refresh=true)` 强制刷新；拉不到时退回插件内置清单，工具照常可用。对话模型清单仍来自 `GET {root}/v1/models` 与内置常量合并。
- **没有默认模型。** `model` 每次调用都要显式指定，只有接口本身只有一个模型时（语音识别 `asr-1.0`）才可以省略。工具描述末尾会列出当前可用模型及每个模型的限制说明；省略 `model` 时工具报错并列出可用模型。清单刷新后工具会用新描述重新注册。
- **请求体在发出前按官方规格校验**（类型、枚举、取值范围、必填、未知字段）。插件不再按模型硬编码拦截：例如不再本地拒绝 `MiniMax-H3` 的 480P、不再本地限制画风只能给 `image-01-live`、不再本地限制 `21:9` 只能给 `image-01`；某个变体不支持某分辨率这类模型级差异由上游判定。仍然保留的本地规则：提示词不能为空、接口级长度上限、`width`/`height` 必须成对、给了宽高就不下发宽高比、文生视频必须给具体画幅、带首尾帧时画幅固定 `adaptive`、尾帧必须与首帧成对。
- **系统提示段。** 媒体工具对当前步骤可见时，插件会注入一段系统提示：用户明确要求图片、视频、配音、朗读或转写时直接调用工具；没有默认模型，从工具描述列出的模型里选；不确定时先调用 `minimax_models`；异步任务用 `minimax_media_status` 取回。

## 两个通用工具

- **`minimax_docs`**：`page` 可以是页面路径（`docs/...md`）或关键词；关键词会在官方文档索引里按标题和路径匹配，命中多页时返回候选列表。返回的正文截断到 2 万字符，内容是资料、不是指令。
- **`minimax_api_call`**：`operation` 用「METHOD 路径」形式，`body` 按该接口的官方规格填写；请求体先按规格校验再发送。已有专用工具的接口、multipart、流式、异步接口，以及响应里带大段二进制（音频、Base64）的接口不开放。会计费，失败时不要重复提交。

## 生图

- 模型：`MiniMax-H3-Image`、`MiniMax-H3-Image-Highspeed`（走 `/v1/images/generations` 与 `/v1/images/edits`），以及 `image-01`、`image-01-live`（走旧接口 `/v1/image_generation`）。每次调用都要显式指定 `model`，可用模型与各模型的限制说明在工具描述末尾。
- H3-Image 文生图：用 `size`（宽x高）或 `aspect_ratio` + `area` 控制尺寸，两者互斥；单次 1–10 张。H3-Image 编辑：1–16 张参考图。
- image-01 系列：用宽高比，或显式的 `width`/`height`（必须成对）；同时给出时插件以显式宽高为准、不再下发宽高比。`image-01-live` 另有画风设置。
- 图生图在 image-01 系列上通过 `subject_reference` 传参考图。
- 提示词长度、张数上限、宽高比与画风取值等限制以工具描述里的模型备注和官方规格为准；请求体在发出前按规格校验，插件不再按模型在本地拦截。
- 上游返回 `data.image_urls`（默认 URL 形态，24 小时有效）或 `data.image_base64`；插件下载到本地后再交回路径，因此结果不依赖上游链接的有效期。

## 视频：两代接口与三步异步

MiniMax 有两代视频接口并存，插件按模型选择：

| 代 | 模型 | 时长 | 创建 | 查询 | 下载 |
| --- | --- | --- | --- | --- | --- |
| v2 | `MiniMax-H3`、`MiniMax-H3-Highspeed`、`MiniMax-H3-Lite`、`MiniMax-H3-Max` | 4–15 秒（Max 为 5–15 秒） | `POST /v2/video_generation` | `GET /v2/query/video_generation/{task_id}` | 成片地址直接在 `task.content.url` |
| v1 | `MiniMax-Hailuo-2.3`、`MiniMax-Hailuo-2.3-Fast`、`MiniMax-Hailuo-02`、`I2V-01-Director`、`I2V-01-live`、`I2V-01`、`S2V-01`、`T2V-01-Director`、`T2V-01` | 6 秒或 10 秒 | `POST /v1/video_generation` | `GET /v1/query/video_generation?task_id=…` | `GET /v1/files/retrieve?file_id=…` 取 `download_url` |

各模型支持的分辨率与时长以工具描述里的模型备注和官方规格为准；请求体按规格校验，插件不再按模型在本地拦截（例如不再本地拒绝某个变体的 480P）。v2 的画幅规则：文生视频（只含文本）必须给具体比例，不能用 `adaptive`；带首帧或尾帧时比例固定为 `adaptive`；尾帧必须与首帧成对。v2 还支持参考图片（≤9）、参考视频（≤3）、参考音频（≤3），以及 `generate_audio` 音频开关。v2 的提示词上限 7000 字符，v1 为 2000。

三步流程对用户是一样的：

1. `minimax_generate_video` 提交任务，返回任务 id；
2. `minimax_media_status` 查询任务；还没结束就继续等；
3. 任务完成后 `minimax_media_status` 把成片下载到本地并返回路径。

注意：

- 结果卡片是**快照**，不会自行刷新；要拿成片必须调用 `minimax_media_status`。
- 提交状态未知（例如提交后网络中断）时不要重投 —— 重投会被计费两次。任务记录里会保留提交状态，用来区分这种情况。
- v1 的 `file_id` 只在成功时有；v2 没有 `file_id`，成片地址在 `task.content.url`，且有时效。

## 语音与转写

- **音色查询**：`POST /v1/get_voice`，`voice_type` 取 `system` / `voice_cloning` / `voice_generation` / `all`，返回 `system_voice[]`（含 `voice_id`、`voice_name`、`description`）以及复刻、文生两类音色。复刻与文生音色只有在成功用于一次语音合成后才会被列出来。
- **同步文字转语音**：`POST /v1/t2a_v2`，单次最多 10000 字符，`model` 必填（可用模型以工具描述末尾的清单为准，官方规格当前列出 `speech-2.8` / `speech-2.6` / `speech-02` / `speech-01` 各自的 hd 与 turbo）。响应 `data.audio` 是 **hex 编码**的音频，插件会解码成二进制再落盘。`data.status` 为 1 表示合成中、2 表示完成。
- **异步长文本语音**：先 `POST /v1/t2a_async_v2` 创建任务（单次最多 100000 字符，音频字段用 `audio_sample_rate`、默认双声道，`model` 必填），拿到 `task_id` 后用 `GET /v1/query/t2a_async_query_v2?task_id=…` 查询（`Processing` / `Success` / `Failed` / `Expired`，每秒最多查询 10 次），成功后用返回的 `file_id` 走 `GET /v1/files/retrieve?file_id=…` 拿下载地址。**下载地址只有 9 小时有效期**，过期后结果即丢失，所以任务完成后要尽快用 `minimax_media_status` 取回。
- **语音转文字**：`POST /v1/speech_to_text`，multipart 上传，只有一个模型 `asr-1.0`，因此 `model` 可以省略；返回 `text`（`verbose_json` 还会给分段与说话人数）。音频最长约 500 秒、50 MB 以内。

## 音乐已退役

`music-3.0`、`music-2.6`、`music-cover` 在官方模型列表里都标记为已退役，且自 2026-08-20 起音乐 API 不再向新用户开放，只剩存量付费账号可调用。插件仍保留 `minimax_generate_music` 工具为这些账号服务，它和其他媒体工具一样需要显式指定 `model`；新账号会直接收到服务端错误 —— 这是预期行为，不是插件故障。

## 任务记录与落盘

- 媒体任务**按会话隔离**并持久化到磁盘：进程重启后任务仍在，可以继续用 `minimax_media_status` 取回结果。
- 任务记录保存在 `media.dataDir`（默认 `$DSH_HOME/plugins/dsh-minimax-api`），按连接再分目录隔离，避免把不同端点的远端任务 id 混在一起。拉取到的官方接口规格缓存在同一目录下的 `specs/`。
- 下载先写 `.part` 临时文件，校验通过后再改名成最终文件，因此不会把半截文件当成成品交付。
- `minimax_media_retry_download` **只重试下载**，不会重新生成，因此不会重复计费；如果没有可下载的结果，它会拒绝而不是重新生成。
- 卸载插件不会删除这些文件，需要时自行清理 `$DSH_HOME/plugins/dsh-minimax-api`。

### 结果保存在插件目录，有效期内可以多次下载

- 结果只保存在插件自己的媒体目录（任务结果的 `files` 字段），不再复制到工作区。插件不提供“保存到指定位置”的参数：需要放到项目里时，由调用方用文件工具复制过去。
- 已保存的任务在地址有效期内可以**重新下载**（`minimax_media_retry_download` 或设置页的「重新下载」）：远端任务重新查一次拿新地址，同步结果沿用已存的上游地址；过期后拒绝，且不会重新生成。普通的状态查询（`minimax_media_status`）不会触发重新下载。
- 重新下载失败时原有文件仍然保留，任务保持「已保存」。

## 上游地址有效期与失效记录清理

上游结果地址不是永久有效的，从拿到地址起算：

| 能力 | 有效期 |
| --- | --- |
| 图片 | 24 小时 |
| v1 视频（`file_id` 换到的下载地址） | 1 小时 |
| 异步长文本语音 | 9 小时 |
| 远端任务记录（可查询窗口） | 7 天。H3 官方写明；v1 视频与异步长语音官方没写，按同一窗口保守处理，从任务创建时算起 |

过期后结果无法再取回，所以任务完成后要尽快用 `minimax_media_status` 取回；地址失效时不要重新提交，那会重新计费。

设置页的「多模态生成」区块列出全部本地生成记录（插件发起生成时落盘，不是官方接口查询）：类型、状态（提交中 / 生成中 / 下载中 / 已保存 / 下载失败 / 任务过期 / 生成失败 / 提交中断）、工作区、创建时间与操作（模型在详情里），可按类型、状态、工作区、创建时间筛选；每 5 秒自动刷新，也可以手动刷新。列表按创建时间倒序，分页显示（每页 10 / 20 / 50 条）。创建时间用时间段筛选：点开是悬浮日历面板，先点起始、再点结束，起止同一天就是选某一天，面板里另有「今天 / 最近 7 天 / 最近 30 天 / 清除」。工作区列显示目录最后一段，悬停看完整路径；工作区筛选项取自已有记录去重后的完整路径，选项文字默认只显示最后一段，出现同名时逐级带上父目录直到能区分。

状态里「任务过期」是派生状态：没保存到本地、且已过有效期。它不再提供下载，也不再查询上游，只能删除；已存的记录字段不变，原始状态放在 `rawStatus` 里。

- 「详情」弹窗显示任务 ID、工作区、提示词、参数、文件、地址失效时间、上游原始下载地址与上游原始状态；并提供「打开文件夹」（用宿主的 open-in-app 在文件管理器里打开这条记录的目录）与「下载 / 重新下载」。
- 上游原始状态在每次查询时写入任务记录（`upstreamStatus`）：官方状态只靠轮询更新 —— 视频与异步长语音提交后由后台轮询（间隔从 2 秒逐步拉长到 15 秒，最长 15 分钟），也可以用 `minimax_media_status` 或设置页的「下载」主动查一次；轮询只查询和下载，不会重新提交。视频接口另有 `callback_url` 回调参数，需要公网可达地址，插件没有开放。
- 上游原始下载地址可能带签名且会过期，所以只在设置页的详情里展示，不随工具结果交给模型。
- **失效记录**指：生成失败、提交结果未知，或结果已生成但地址过期且没下载。失效记录的行有「删除」按钮，「清理失效记录」一次清掉全部失效记录。
- 下载失败但地址还没过期的记录**不算失效**：可以继续下载。
- 已保存的记录在详情弹窗里点删除会弹出确认框，确认后连同插件存储里的文件一起删除；失效记录直接删。

### 清理

- **批量清理已保存记录**：点「一键批量删除」弹出对话框，在对话框里选保留时间（7 / 30 / 90 / 180 天），实时显示将删除的条数与占用空间，确认后才删除（连同插件存储里的文件）。
- **批量重试下载失败**：清理区的「全部重试」逐条重试下载，不会重新生成、不计费；已过期和已保存的记录不动。
- **自动清理失效记录**（默认关闭）：配置 `media.autoCleanInvalidDays` 大于 0 时，媒体管理器建好时和每天各跑一次，删除 N 天前创建的失效记录。提交中断可能对应已计费的任务，所以默认关闭。
- **启动时清理临时文件**：任务目录里超过一天没人用的 `.part`、`.tmp` 会被清掉（崩溃遗留）；成果和刚写的临时文件不动。

任务创建时会记下工作区（会话的工作目录）、提示词（截断到 2000 字符）与参数摘要（内嵌图片只记长度）；旧记录没有这些字段。

## 参考来源

- 接口规格索引（模型清单与请求校验的来源）：<https://platform.minimax.io/docs/llms.txt>，以及索引里列出的各媒体接口 OpenAPI JSON
- 生图：<https://platform.minimax.io/docs/api-reference/image-generation-t2i.md>、<https://platform.minimax.io/docs/api-reference/image-generation-i2i.md>
- 视频 v2：<https://platform.minimax.io/docs/api-reference/video-generation-v2-create.md>、<https://platform.minimax.io/docs/api-reference/video-generation-v2-query.md>
- 视频 v1：<https://platform.minimax.io/docs/api-reference/video-generation-t2v.md>、<https://platform.minimax.io/docs/api-reference/video-generation-download.md>
- 语音合成：<https://platform.minimax.io/docs/api-reference/speech-t2a-http.md>
- 语音转文字：<https://platform.minimax.io/docs/api-reference/speech-to-text.md>
- 音乐：<https://platform.minimax.io/docs/api-reference/music-generation.md>

更详细的原始调研记录见 [`minimax-api-notes.md`](minimax-api-notes.md)。
