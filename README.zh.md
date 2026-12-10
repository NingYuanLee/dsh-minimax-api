# dsh-minimax-api

为 DeepSeek Harness 接入原生 MiniMax：既可以用订阅 Key（M Plan）也可以用按量付费 API Key 对话，还能通过官方 MiniMax API 使用生图、视频、语音与语音转文字工具，并在模型选择器旁与设置页查看 M Plan 用量。

[![CI](https://github.com/NingYuanLee/dsh-minimax-api/actions/workflows/ci.yml/badge.svg)](https://github.com/NingYuanLee/dsh-minimax-api/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/dsh-minimax-api.svg)](https://www.npmjs.com/package/dsh-minimax-api) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE) [![Node >=22.19](https://img.shields.io/badge/node-%3E%3D22.19.0-339933.svg)](#兼容性与限制) [![dsh](https://img.shields.io/badge/dsh-%3E%3D0.2.1--rc.2%20%3C0.3.0--0%20%7C%7C%20%3E%3D0.2.2--0%20%3C0.3.0--0-6f42c1)](#兼容性与限制) [![topic: dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-6f42c1.svg)](https://github.com/topics/dsh-plugin) [![powered by dsh](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

[English](README.md) | 中文

> **已发布到 npm。** `dsh plugin add dsh-minimax-api` 安装已发布的包；git clone 或本地目录同样可用 —— 见[安装](#安装)。

一个插件，一条 MiniMax 连接。对话模型出现在模型选择器里；图片、视频、语音、音乐模型不进入选择器，而是通过工具调用。任何对话模型 —— MiniMax 或其他厂商 —— 都能调用这些工具。插件只访问 MiniMax 官方开放平台，把 API Key 存在 dsh 凭据服务里，生成的媒体保存在本地。输入框里模型选择器旁的 MiniMax 用量胶囊显示 5 小时窗口与周窗口的已用比例，`设置 → MiniMax API` 标签页可以集中修改连接与文本模型，并列出全部多模态生成记录。它不是 OAuth 客户端，不签发凭据、也不发放额度，且不读取任何 MiniMax 命令行令牌。

## 能力概览

| 方面 | 当前范围 |
| --- | --- |
| 对话提供方 | 注册原生 dsh LLM 提供方：路由 `minimax-api`，显示名 **MiniMax**。流式文本与工具调用走官方 pi-ai 适配器，可选 OpenAI 兼容或 Anthropic 兼容通道。 |
| 模型清单 | 对话模型：`GET {root}/v1/models` 发现，与插件内置常量合并。媒体模型：来自官方接口规格 —— 文档站的 `llms.txt` 索引与各媒体接口的 OpenAPI JSON，启动时拉取，缓存在插件数据目录下的 `specs/`，有效期 24 小时，`minimax_models(refresh=true)` 强制刷新；拉不到时退回插件内置的媒体清单，工具照常可用。只有对话模型进入选择器。支持按模型覆盖。 |
| 接入方式 | 五种：按量付费（国际 / 国内）与 M Plan 订阅（国际 / 国内），以及自定义地址。切换预设会同时填好 API 地址与对话协议。 |
| 设置页 | 设置只在 `设置 → MiniMax API` 页签里（插件详情页不放设置表单）：API Key、密钥自检、超时、文本模型表（模型选择器的唯一来源）与「多模态生成」区块。文案跟随 dsh 语言（英文或中文）。 |
| 输入框用量 | 对话输入框里模型选择器左侧有一枚 MiniMax 用量胶囊，直接显示 5 小时窗口与周窗口的已用比例；点开是局部用量浮层，可看已用/总量与重置倒计时。只有会话用的是 MiniMax 模型时才出现这枚胶囊：换成别的厂商模型，胶囊消失且不会发起额度查询。`设置 → MiniMax API` 页签里另有一张用量卡片。两处都每分钟联网刷新一次。按量付费 Key 没有 M Plan 额度，胶囊会自动隐藏，设置页只说明一句。 |
| 连接探测 | 打开「模型」页时在宿主侧用已保存的 Key 请求一次 `GET /v1/models`，只在插件标签后显示一个灰/绿/红圆点；悬停可看延迟或失败原因，Key 不会进入浏览器。 |
| 媒体任务持久化 | 媒体任务按会话隔离，重启后仍在。下载先写 `.part` 临时文件再改名。下载失败可以只重试下载，不重新生成，不会重复计费。上游地址有效期：图片 24 小时、v1 视频 1 小时、异步语音 9 小时；H3 视频任务记录可查询 7 天。 |
| 生成记录 | 全部是本地记录（插件发起生成时落盘，不是官方接口查询），结果只保存在插件的媒体目录（任务结果的 `files` 字段）。设置页的「多模态生成」区块列出类型、状态、工作区、创建时间与操作（模型在详情里），可按类型、状态、工作区、创建时间筛选；列表按创建时间倒序并分页显示（每页 10 / 20 / 50 条）。「详情」弹窗显示任务 ID、工作区、提示词、参数、文件、地址失效时间、上游原始状态与原始下载地址，并提供「打开文件夹」「下载 / 重新下载」：有效期内可以多次重新下载，不会重新生成。失效记录（生成失败、提交中断，或结果已生成但地址过期且没下载）有「删除」按钮，「清理失效记录」一次清掉全部失效记录；已保存的记录在弹窗里二次确认后删除，也可以用「清理 N 天前的已保存记录」批量清理（先显示条数与占用空间，再点一次确认）。设置项「自动清理失效记录」默认关闭，开启后每天清一次 N 天前的失效记录。区块每 5 秒自动刷新，也可以手动刷新。任务创建时会记下工作区（会话的工作目录）、提示词与参数摘要。 |
| 结果呈现 | 工具结果卡片、文件预览，以及 MP4 / MP3 / WAV 的侧栏播放器。卡片与播放器跟随 dsh 语言。 |

插件注册两个组件：`minimax-api`（对话、模型清单、设置页）与 `dsh-minimax-media`（媒体工具），合计 15 个工具：

| 工具 | 作用 |
| --- | --- |
| `minimax_models` | 刷新模型清单，按能力分组返回：`models` 是对话模型（来自 `/v1/models`），`media` 是媒体模型（来自官方接口规格，标注来源与抓取时间）。`refresh=true` 强制重拉；可选 `verify_key` 用一次 `GET /v1/models` 校验地址与密钥。 |
| `minimax_quota` | 查询 M Plan 额度余量与重置时间（5 小时窗口与周窗口）。只支持订阅 Key，按量付费 Key 会被拒绝。 |
| `minimax_generate_image` | 文生图。`model` 必填：H3-Image 系列走 `/v1/images/generations`（`size`，或宽高比加 `area`），image-01 系列走 `/v1/image_generation`（宽高比，或宽高成对）。 |
| `minimax_edit_image` | 图生图。`model` 必填：H3-Image 系列走 `/v1/images/edits`（1–16 张参考图），image-01 系列走 `/v1/image_generation`（1–5 张人像主体参考）。 |
| `minimax_generate_video` | 视频生成。`model` 必填：H3 系列走 `/v2/video_generation`（文生视频、首帧、尾帧，参考图片 ≤9 / 参考视频 ≤3 / 参考音频 ≤3，以及 `generate_audio` 音频开关），Hailuo 与 01 系列走 `/v1/video_generation`（6 秒或 10 秒）。 |
| `minimax_list_voices` | 查询当前账号可用的 `voice_id`（`system` / `voice_cloning` / `voice_generation` / `all`）。 |
| `minimax_speak` | 同步文字转语音：`text` 最多 10000 字，`model`、`voice_id`、语速、音量、音高、情绪与格式。 |
| `minimax_speak_long` | 异步长文本语音：`text` 最多 100000 字，返回任务 id，用 `minimax_media_status` 取回。 |
| `minimax_transcribe` | 语音转文字：上传音频文件并返回转写文本。只有一个模型（`asr-1.0`），可省略 `model`。 |
| `minimax_generate_music` | 文本生成音乐。官方已退役 —— 见[音乐能力已退役](#音乐能力已退役)。 |
| `minimax_media_list` | 列出当前会话创建过的媒体任务。 |
| `minimax_media_status` | 查询任务状态并在结果就绪时下载保存：`task_id`。 |
| `minimax_media_retry_download` | 重试下载失败的结果，不重新生成：`task_id`。 |
| `minimax_docs` | 按页面路径或关键词读取 MiniMax 官方文档页原文，截断到 2 万字符。 |
| `minimax_api_call` | 直接调用官方规格里的同步 JSON 接口（`operation` 写成「METHOD 路径」，`body` 按该接口的官方规格填写），请求体先按规格校验再发送。multipart、流式与异步接口不开放。 |

媒体工具**没有默认模型**：每次调用都要显式传 `model`，只有接口本身只有一个模型时（语音识别 `asr-1.0`）才可以省略。工具描述末尾会列出当前可用模型及每个模型的限制说明；省略 `model` 时工具报错并列出可用模型。请求体在发出前按官方规格校验（类型、枚举、取值范围、必填、未知字段），因此「某个变体支持哪些分辨率」这类模型级差异由上游判定，插件不再按模型在本地拦截。媒体工具对当前步骤可见时，插件还会注入一段系统提示：用户明确要求图片、视频、配音、朗读或转写时直接调用工具，从工具描述列出的模型里选，不确定时先调用 `minimax_models`，异步任务用 `minimax_media_status` 取回。

不提供：实时语音对话（音频进 / 音频出）、语音克隆、声音设计（它们的响应带音频，不通过通用调用开放）、MiniMax 服务端联网搜索工具，以及图片理解接口。视频任务提交后在进程内轮询，但结果卡片是快照、不会自行刷新 —— 需要用 `minimax_media_status` 取回成片；完整的记录列表在设置页的「多模态生成」区块里。模型分类基于规则，不构成保证。

## 兼容性与限制

| 组件 | 要求 | 已验证情况 |
| --- | --- | --- |
| dsh | `engines.dsh` 要求 `>=0.2.1-rc.2 <0.3.0-0 \|\| >=0.2.2-0 <0.3.0-0` | 已在 `0.2.2-rc.1` 的独立 Web profile 实测安装、加载、两个组件运行与设置页渲染；对话与媒体调用仍需真实 Key —— 见 [VALIDATION.md](VALIDATION.md) |
| Node.js | `>=22.19.0` | CI 在 Linux 与 Windows 上跑 Node 22.19 与 24 |
| MiniMax | 官方开放平台，国际 `api.minimax.io` 或国内 `api.minimaxi.com` / `api.minimax.cn` | 对话已用真实 Key 在国内 M Plan 路线实测跑通；媒体端点仅依据官方文档 —— 见 [VALIDATION.md](VALIDATION.md) |
| 其他 dsh 0.2.x | 在 `engines.dsh` 区间内 | 未逐版本验证 |

`engines.dsh` 是兼容性闸门；`peerDependencies` 只固定源码用到的 SDK 包，不决定兼容性，dsh 升级后需要重跑集成测试。

## 连接方式与两种 Key

MiniMax 签发两类凭据，插件在协议层把它们同等对待：

| | 按量付费 API Key | M Plan 订阅 Key |
| --- | --- | --- |
| 前缀 | 常规 Key | `sk-cp-…` |
| 请求头 | `Authorization: Bearer <key>` | **完全相同** —— `Authorization: Bearer sk-cp-…` |
| 域名 | 相同域名 | 相同域名 |
| 计费 | 扣账户余额 | 扣 M Plan 额度，再扣积分，再扣余额 |
| 可用模型档位 | 全部可用模型 | 由订阅档位决定哪些模型可调 |

两类 Key 使用同一套协议，差别只在计费来源与可用模型档位。插件把 Key 存在 dsh 凭据服务中，引用名固定为 `MINIMAX_API_KEY`，配置里不落明文。

国内两个官方域名等价：`api.minimaxi.com`（预设默认）与 `api.minimax.cn`（当前国内 OpenAPI 规范列出的域名）。对话、媒体与额度查询在两者上行为一致；需要另一个写法时用 `custom` 手填。

### 接入方式

`connection.plan` 会同时填好 API 地址与对话协议：

| 预设 | API 地址 | 对话协议 |
| --- | --- | --- |
| `payg-global` —— 按量付费（国际） | `https://api.minimax.io/v1` | `openai-completions` |
| `payg-cn` —— 按量付费（国内） | `https://api.minimaxi.com/v1` | `openai-completions` |
| `coding-global` —— M Plan（国际） | `https://api.minimax.io/anthropic` | `anthropic-messages` |
| `coding-cn` —— M Plan（国内） | `https://api.minimaxi.com/anthropic` | `anthropic-messages` |
| `custom` —— 自定义地址 | 空 | `openai-completions` |

官方主机上地址与协议是配对的：`/v1` 说 OpenAI 兼容，`/anthropic` 说 Anthropic 兼容。在设置页切换协议会自动把地址改成对应路径，切换接入方式则两者一起填；自定义地址不会被改写。

设置页默认就是 **`coding-cn` + `anthropic-messages`**，即新装好就指向 `https://api.minimaxi.com/anthropic`——国内 M Plan 走官方推荐协议。协议选择在地址左边，改协议时地址会跟着换。

**官方推荐 Anthropic 兼容通道**（文档里标注「推荐」，SDK 示例也以它为主）。它用同一把 Bearer Key 提供同样两款模型，而且是唯一让思考深度走 `output_config.effort` 的通道。想按推荐默认值用，选 `coding-global` / `coding-cn`；两类 Key 在这条通道上都能用。

### M Plan 额度

`minimax_quota` 调用 `GET https://www.minimax.io/v1/token_plan/remains`（国内为 `https://www.minimax.cn/v1/token_plan/remains`），返回 5 小时滚动窗口与周窗口的余量、已用量与重置时间；服务端给出按模型拆分时也会一并返回。

- **只有订阅 Key 能查。** 按量付费 Key 会被服务端拒绝，工具会如实说明，而不是静默失败。
- 文本、图像、语音等非视频能力同时受两个窗口限制；视频模型只受周窗口限制；未用完的额度不结转。
- 上游没有公开字段表。实测（订阅 Key）返回的结构是：窗口数据在 `model_remains[]` 里（每项一个模型），剩余比例由 `current_interval_remaining_percent` / `current_weekly_remaining_percent` 直接给出，计数在该格式下为 0。插件按这套实测结构解析；多个模型时取最紧的那个窗口。早期那种「计数在顶层、`current_*_usage_count` 是剩余」的形状仍作为回退支持。最终以 MiniMax 控制台用量页为准。
- 额度按需读取，不做轮询也不缓存。

**模型选择器旁的用量**：对话输入框里、模型选择器左侧有一枚 MiniMax 用量胶囊——只有会话选中 MiniMax 模型时才出现，换成别的厂商模型就消失、也不会发起额度查询；不用点开就能同时看到 5 小时与周限额的已用百分比，点开是局部的用量浮层，写着两个限额的已用量、已用百分比与还有多久重置。`设置 → MiniMax API` 页签里另有一张用量卡片，写着同样的数字。两处都每分钟联网刷新一次，也可以手动刷新。

**设置弹窗里的 MiniMax 页签**：`设置 → MiniMax API` 打开连接、文本模型与生成记录视图；模型行保持单行表格、列宽不够时横向滚动；删除按钮是图标，不占文字宽度。插件详情页只保留各组件的能力说明。

- 查询需要 API Key，而密钥只存在 dsh 凭据库里、值不过网，所以查询在宿主进程里执行，网页端只调宿主的 `/api/minimaxQuota/quota`。
- 按量付费 Key 本来就没有 M Plan 额度，这种情况下胶囊不显示，设置页的卡片只说明一句，而不是报错占位。

## 安装

**从 npm 安装（推荐）：**

```powershell
dsh --profile minimax-test --from-default-profile web --dump-config
dsh plugin --profile minimax-test add dsh-minimax-api
```

**从 git 安装：**

```powershell
dsh --profile minimax-test --from-default-profile web --dump-config
dsh plugin --profile minimax-test add "git+https://github.com/NingYuanLee/dsh-minimax-api.git"
```

**从本地目录安装（开发）：**

```powershell
git clone https://github.com/NingYuanLee/dsh-minimax-api.git
cd dsh-minimax-api
npm install --ignore-scripts
dsh --profile minimax-test --from-default-profile web --dump-config
dsh plugin --profile minimax-test add "$PWD"   # bash/zsh: "$(pwd)"
```

`--dump-config` 会基于默认 profile 创建新 profile 并打印合并后的配置，不会启动服务。`dsh plugin add` 会把该 bundle 记录到 profile 里，不需要手改 YAML。本包没有 `prepare` 或 `postinstall` 脚本，安装过程不执行任何构建代码，也不需要 `allowBuilds` 条目。

用该 profile 启动 dsh：

```powershell
dsh --profile minimax-test --no-open
```

建议先放在独立 profile 里试用，把提供方、工具和设置隔在日常环境之外。想完全隔离，可以把 `DSH_HOME` 指向一个临时目录。

## 更新与卸载

git 安装的更新方式是先移除再添加新提交；本地目录安装用 `git pull` 加 `npm install --ignore-scripts`；npm 安装在移除并重新添加插件后取到新版本。之后重启 dsh。

```powershell
dsh plugin --profile minimax-test remove dsh-minimax-api
```

卸载会把插件的各层从 profile 中移除：提供方、15 个工具和设置页都会消失。但**已生成的媒体与任务记录不会被删除，凭据也不会被删除**。要清掉文件请自行删除数据目录：

```powershell
Remove-Item -Recurse -Force "$env:DSH_HOME\plugins\dsh-minimax-api"
```

不再需要的话，请一并删除 dsh 中的凭据。

## 配置

常规设置请用插件设置页。也可以在 profile 的 `cordis.patch.yml` 里手写配置，但并非必需：

```yaml
- id: minimax-api
  name: dsh-minimax-api
  config:
    connection:
      plan: coding-cn
      baseURL: https://api.minimaxi.com/anthropic
      api: anthropic-messages
      apiKeyEnv: MINIMAX_API_KEY
      verify: true
      timeoutMs: 60000
    media:
      dataDir: ''
```

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `connection.plan` | `coding-cn` | 接入方式：`payg-global`、`payg-cn`、`coding-global`、`coding-cn`、`custom`，用于填 `baseURL` 与 `api`。默认是国内 M Plan + 官方推荐的 Anthropic 兼容。 |
| `connection.baseURL` | `https://api.minimaxi.com/anthropic` | API 地址。非本机地址必须使用 HTTPS，路径会被规整成 `/v1` 或 `/anthropic`。 |
| `connection.apiKey` | 空 | 直接填写调用密钥，优先于凭据引用。仅供本地测试，正常使用请留空。 |
| `connection.apiKeyEnv` | `MINIMAX_API_KEY` | dsh 凭据服务中的引用名。 |
| `connection.api` | `anthropic-messages` | 对话协议：`openai-completions`、`openai-responses` 或 `anthropic-messages`。 |
| `connection.verify` | `true` | 保存设置时用已保存的密钥校验一次 `GET {root}/v1/models`。 |
| `connection.timeoutMs` | `60000` | 单次请求超时（毫秒，1000–600000）。 |
| `media.dataDir` | 空 | 媒体输出目录；留空表示 `$DSH_HOME/plugins/dsh-minimax-api`。拉取到的接口规格缓存在该目录下的 `specs/`。 |
| `media.autoCleanInvalidDays` | `0` | 自动清理 N 天前创建的失效记录（生成失败、提交中断、任务过期）；`0` 表示关闭。提交中断可能对应已计费的任务，所以默认关闭。 |
| `modelOverrides` | `[]` | 设置页写入的按模型覆盖项：类别、显示名、图片支持、上下文长度、最大输出、思考等级。下次刷新时生效。 |

媒体工具没有模型配置项：`media.imageModel`、`media.videoModel`、`media.speechModel`、`media.musicModel` 已从配置 schema 与设置页删除，profile 里残留的这些键会被忽略。每次媒体调用都要自己指定 `model`。

`connection`、`media` 与 `modelOverrides` 是 volatile 配置段：保存后 dsh 会重新加载插件层并重新发现模型清单。

设置页会把 API Key 写进 dsh 凭据服务（使用上面的引用名），配置里只保留引用。不要把 Key 手写进 YAML。

## 能力说明

### 对话模型

| 模型 | 上下文 | 推荐输出 | 图片输入 | 思考 |
| --- | --- | --- | --- | --- |
| `MiniMax-M4` | 1,000,000 | 131,072 | 支持 | 常开，档位 `low` / `medium` / `high` / `xhigh` / `max` |
| `MiniMax-M3.1-Flash` | 1,000,000 | 131,072 | 支持 | 常开，档位 `low` / `medium` / `high` / `xhigh` / `max` |
| `MiniMax-M3` | 1,000,000 | 131,072 | 支持 | 自适应，不接受档位参数 |

当 `GET /v1/models` 列出 M4 时，插件按 [MiniMax API 文档](https://platform.minimax.io/docs/api-reference/text-openai-api) 补齐图片输入和思考档位。已保存的模型配置仍然优先。

已退役、不再可调用：`MiniMax-M2`、`M2.1`、`M2.5`、`M2.7`、`M2.7-highspeed`、`M1`、`Text-01`、`VL-01`、`abab6.5`。M Plan 用户会被自动路由到 `MiniMax-M3.1-Flash`。

### 文本模型参数

MiniMax 的文本参数映射到 dsh 本来的控制点；它们按请求生效，入口是模型选择器与模型表：

| MiniMax 参数 | 插件怎么处理 | 在哪里控制 |
| --- | --- | --- |
| `max_completion_tokens`（Chat Completions）/ `max_tokens`（Anthropic）/ `max_output_tokens`（Responses） | 按所选协议把输出上限写到对应字段；不会下发已废弃的 `max_tokens`（Chat Completions 下） | dsh 每次调用决定上限；模型表的「最大输出」列是目录默认值（推荐 131072，上限 524288） |
| `reasoning_effort`（Chat Completions） | 以 `reasoning_effort` 下发 `low` / `medium` / `high` / `xhigh` / `max`；未选档位时不下发，交给服务端默认值（`max`） | 模型选择器里的推理等级；可选档位来自模型表的思考列 |
| `output_config.effort`（Anthropic 兼容） | 以 `output_config.effort` 下发同样的五个档位 | 同一个推理等级 |
| `thinking` | 只会下发 `adaptive`。Anthropic 通道强制自适应思考，因为 pi-ai 默认会发 `type: "enabled"` + `budget_tokens` 的 Anthropic 原生形式，MiniMax 不接受 | 隐式：`MiniMax-M3.1-Flash` 始终思考；`MiniMax-M3` 在选了档位时思考，否则沿用服务端默认 |
| `reasoning_content` | 作为模型的思考通道解析；不下发开关（`reasoning_split` 默认就是拆分形态） | 只读 |
| `temperature` / `top_p` | 不作为可调项下发；MiniMax 本来也忽略这两个值（固定 1 与 0.95） | 不可用 —— 上游会忽略 |
| `service_tier`、`reasoning_split`、文本接口的 `seed` | 未暴露：适配器没有对应字段 | 不可用 |

两条通道的差异需要知道：`MiniMax-M3` 在 OpenAI 兼容通道默认自适应思考，在 Anthropic 兼容通道默认不思考；`MiniMax-M3.1-Flash` 在两条通道都拒绝 `thinking: disabled`。插件因此从不下发「关闭思考」的请求。

对话模型清单由 `GET {root}/v1/models` 与插件内置常量合并得到。媒体模型清单是另一条来源：来自官方接口规格，因此会随上游变化，而不是写死在插件里。

### 媒体模型

| 能力 | 接口 | 官方规格列出的模型 |
| --- | --- | --- |
| 图片，文生图 | `POST /v1/images/generations`（H3-Image）· `POST /v1/image_generation`（image-01） | `MiniMax-H3-Image`、`MiniMax-H3-Image-Highspeed`、`image-01`、`image-01-live` |
| 图片，按参考图编辑 | `POST /v1/images/edits`（H3-Image，1–16 张参考图）· `POST /v1/image_generation`（image-01，1–5 张人像主体参考） | 同上 |
| 视频，v2 接口 | `POST /v2/video_generation` | `MiniMax-H3`、`MiniMax-H3-Highspeed`、`MiniMax-H3-Lite`、`MiniMax-H3-Max` |
| 视频，v1 接口 | `POST /v1/video_generation` | `MiniMax-Hailuo-2.3`、`MiniMax-Hailuo-2.3-Fast`、`MiniMax-Hailuo-02`、`I2V-01-Director`、`I2V-01-live`、`I2V-01`、`S2V-01`、`T2V-01-Director`、`T2V-01` |
| 语音合成 | `POST /v1/t2a_v2`（同步）· `POST /v1/t2a_async_v2`（异步） | `speech-2.8-hd`、`speech-2.8-turbo`、`speech-2.6-hd`、`speech-2.6-turbo`、`speech-02-hd`、`speech-02-turbo`、`speech-01-hd`、`speech-01-turbo` |
| 语音转文字 | `POST /v1/speech_to_text` | `asr-1.0` |
| 音乐 | `POST /v1/music_generation` | `music-3.0`、`music-2.6`、`music-cover` —— 已退役，见下 |

这份清单在启动时从官方规格拉取并缓存 24 小时，因此会跟随上游变化，而不是写死的表格；当前可用模型以各工具描述末尾的模型备注与 `minimax_models` 为准。没有默认模型，设置页也没有模型选择器：每次媒体调用都要指定 `model`，省略时工具报错并列出可用模型。只有接口本身只有一个模型时（语音识别 `asr-1.0`）才可以省略。

请求体在发出前按官方规格校验 —— 类型、枚举、取值范围、必填与未知字段 —— 因此某个模型接受什么由规格与上游决定。插件不再按模型在本地拦截：某个变体不支持的分辨率、不接受画风的模型、超出范围的宽高比，都由上游拒绝而不是本地拒绝。仍然保留的本地规则：

- 提示词不能为空，并执行接口级的长度上限；
- `width` 与 `height` 必须成对；给了宽高就不下发宽高比；
- 文生视频必须给具体画幅；
- 带首帧或尾帧时画幅固定为 `adaptive`；
- 尾帧必须与首帧成对。

H3-Image 系列的文生图用 `size`（宽x高）或 `aspect_ratio` 加 `area` 控制尺寸，单次 1–10 张；图片编辑支持 1–16 张参考图。image-01 系列走旧接口，用宽高比或显式的 `width`/`height` 成对参数，参考图通过 `subject_reference` 传；`image-01-live` 另有画风设置。各模型的限制 —— 单次能出几张、枚举取值与范围 —— 以工具描述里的模型备注和官方规格为准。

视频生成是三步异步流程：创建任务、查询任务、下载文件。插件会保留任务 id，因此 `minimax_media_status` 能在不重复提交的前提下取回成片。

### 音乐能力已退役

MiniMax 已退役音乐模型，并且自 **2026-08-20** 起音乐 API 不再向新用户开放 —— 只有存量付费账号仍可调用。`minimax_generate_music` 工具为这些账号保留，和其他媒体工具一样需要显式指定 `model`；新账号会在服务端收到错误。请把音乐当作遗留能力，而不是可依赖的能力。

## 权限与隐私

- **网络：** 访问你配置的 MiniMax 端点，以及 MiniMax 官方文档站。发现调用 `GET {root}/v1/models`，对话走所选通道，媒体工具调用同一主机下的生图、视频、语音、语音转文字与音乐接口。媒体模型清单从文档站读取（`llms.txt` 与各媒体接口的 OpenAPI JSON），`minimax_docs` 也从同一站点读取文档页。没有遥测、没有分析统计、没有第三方服务。
- **凭据：** Key 存在 dsh 凭据服务中，引用名 `MINIMAX_API_KEY`；不会写进 YAML、日志、任务记录或仓库。媒体下载请求发往 MiniMax 自家的文件域名，不携带额外凭据。
- **文件：** 生成的媒体写入 `$DSH_HOME/plugins/dsh-minimax-api`（或 `media.dataDir`）。任务记录里可能含有时效性的上游地址，请按私密信息对待。
- **数据出境：** 你在提示词里写的提示词、附带的参考图、用于转写的音频、要合成的文本，都会原样发给 MiniMax 处理。插件不做过滤、脱敏或二次托管。
- **本插件不做的事：** 读取或复用 MiniMax 命令行令牌、安装或运行其他插件、安装时拉取运行时依赖、调用服务端联网搜索工具、语音克隆与声音设计。

安装任何 dsh 插件都等于以你的用户权限运行第三方代码，工具审批并不能沙箱化插件代码 —— 安装前请审阅源码。安全问题请通过 [SECURITY.md](SECURITY.md) 反馈。

## 使用

- **对话：** 在模型选择器里选择 **MiniMax**。只有对话模型在列；设置页的模型表就是选择器看到的内容，删一行并保存即可隐藏该模型。
- **图片：** 调用时指定 `model`；一次调用即生成并保存；用绝对本地路径内联展示 —— `![alt](<D:/path/result-1.png>)`。dsh Web 通过 `/api/file` 提供该文件，单文件上限 20 MiB。
- **视频：** 指定 `model` 并提交任务后，用返回的 `task_id` 反复调用 `minimax_media_status`，直到结果保存完成或任务失败；状态卡片不会自行刷新。提交状态未知的任务不要重复提交，否则会重复计费。
- **语音：** `minimax_speak` 处理 1 万字符以内的文本并写出音频文件；`minimax_speak_long` 提交异步长文本任务并返回任务 id，用 `minimax_media_status` 取回；两者都要显式指定 `model`，`minimax_list_voices` 返回可传给它们的 `voice_id`。`minimax_transcribe` 上传本地音频并返回转写文本。
- **生成记录：** `设置 → MiniMax API` 的「多模态生成」区块列出全部本地生成记录，可按类型、状态、创建时间、工作区筛选；「详情」弹窗里有完整信息、「打开文件夹」与「下载 / 重新下载」（有效期内可多次下载，不会重新生成），「删除」移除失效记录，「清理失效记录」一次清掉全部失效记录。
- **展示：** 视频与音频出现在工具结果卡片播放器里。不要用 Markdown 图片语法内联它们 —— 聊天不会渲染，只会显示裂图。

## 故障排查

以下四项全部通过即安装成功：

1. `dsh --profile minimax-test --dump-config` 列出 `minimax-api` 层。
2. 插件页显示本插件的两个组件（`minimax-api` 与 `dsh-minimax-media`）均为运行中。
3. `minimax_models` 返回分类后的模型 ID。
4. 执行 `dsh plugin --profile minimax-test remove dsh-minimax-api` 后，各层与组件消失。

| 现象 | 处理 |
| --- | --- |
| `dsh plugin add` 失败或报 404 | 改用上面的 git 或本地目录方式；这条路不依赖 npm registry。 |
| 插件已列出但加载不了 | 你的 dsh 不在 `>=0.2.1-rc.2 <0.3.0-0 \|\| >=0.2.2-0 <0.3.0-0` 区间，升级到 0.2.x 版本。 |
| 设置页报 401 或 403 | Key 或地址不对。重新保存 Key，并核对预设地址（`api.minimax.io` 还是 `api.minimaxi.com`）。 |
| 提示「该地址没有开放模型列表接口」 | 该地址没有开放 `GET /v1/models`，自检会被跳过，改用内置模型常量。 |
| 连接被拒或超时 | 端点不可达，或账户余额不足。`timeoutMs` 决定单次请求上限。 |
| 模型选择器里没有 MiniMax 模型 | `/v1/models` 返回的内容没有被分类为 chat；用 `minimax_models` 刷新并补覆盖项。 |
| 模型没被发现或类别不对 | 先 `minimax_models` 刷新，再在设置页里改类别。 |
| 对话正常但媒体调用失败 | 账号没有该模型或该能力的权限 —— 新账号调用音乐就会这样失败。 |
| 视频一直处于生成中 | 用 `minimax_media_status` 查询；提交状态未知的任务不要重复提交。 |
| 任务已完成但下载失败 | 用 `minimax_media_retry_download`，它只重试下载，绝不重新生成。 |

更多实测结论与限制：[VALIDATION.md](VALIDATION.md)。

## 开发与测试

```bash
npm install --ignore-scripts
npm test             # 自动化测试
npm run check        # 源码语法检查
npm run build        # 由 src/client.js 重新构建 lib/client.js
npm pack --dry-run
```

CI（`.github/workflows/ci.yml`）在 Linux 与 Windows 上以 Node 22.19 与 24 运行：安装依赖、测试、语法检查、构建、校验 `lib/client.js` 与构建产物一致、以及打包试运行。推送 `v*` 标签会触发 `.github/workflows/release.yml`：校验标签与 `package.json` 版本一致、重复上述检查、把打包产物挂到 GitHub Release，并通过 trusted publishing（OIDC）发布到 npm —— workflow 里不存放任何 npm 令牌，由 GitHub 现场签发短时 OIDC 令牌。

trusted publishing 需要为该包登记一次。用 npm CLI 11.16 及以上版本可以直接在命令行登记（需先登录 npm）：

```bash
npm trust github dsh-minimax-api --file release.yml --repo NingYuanLee/dsh-minimax-api --allow-publish
```

`--file` 只写 workflow 文件名，`--repo` 写 `owner/repo`，`--allow-publish` 表示允许该 trusted publisher 执行 `npm publish`（`npm stage publish` 始终允许）。也可以在 npmjs.com 网页上登记：**Packages → `dsh-minimax-api` → Settings → Trusted publishing**

| 字段 | 填写内容 |
| --- | --- |
| Organization or user | `NingYuanLee` |
| Repository | `dsh-minimax-api` |
| Workflow filename | `release.yml` |
| Environment name | 留空 |

Workflow filename 只写文件名 —— `release.yml`，要与 `.github/workflows/release.yml` 完全一致，大小写也必须相同。

### 本地手动发布

npm 已吊销全部 classic token，granular access token 也不能直接发布新版本，因此本地发布走 `npm login --auth-type=web` 建立的两小时会话令牌：

```bash
npm login --auth-type=web   # 打开命令打印出来的链接，在浏览器里完成 WebAuthn / TOTP
npm publish --otp <code>    # <code> 是验证器里的 6 位一次性验证码
```

发布时必须完成 2FA 一次性验证码授权；不带 `--otp` 时 `npm publish` 会在命令行里交互提问。令牌与验证码不要写进仓库、日志或提交信息。

延伸阅读：[docs/connection-and-keys.md](docs/connection-and-keys.md) 讲接入方式、两类 Key 与模型状态；[docs/media-workflow.md](docs/media-workflow.md) 讲媒体任务生命周期；[docs/minimax-api-notes.md](docs/minimax-api-notes.md) 是本插件所依据的上游 API 调研笔记。这些页面只存在于仓库中 —— `docs/` 不在发布包的 `files` 白名单里。

## 社区、许可与免责声明

- Bug 与功能请求：[Issues](https://github.com/NingYuanLee/dsh-minimax-api/issues)（仓库自带 bug 报告与功能请求模板）。
- 安全问题：[SECURITY.md](SECURITY.md) —— 请使用 GitHub 私密漏洞报告。
- 许可：[MIT](LICENSE)。版权所有 (c) 2026 NingYuanLee。
- 仓库：<https://github.com/NingYuanLee/dsh-minimax-api>。这是社区插件项目，不是 DeepSeek 或 MiniMax 的官方产品。“API接入” 指插件通过官方 API 用你自己的 Key 访问 MiniMax，并不等于实现了 MiniMax 的全部产品能力。
