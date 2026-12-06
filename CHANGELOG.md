# Changelog

All notable changes to `dsh-minimax-api` are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added
- **`MiniMax-M4` 进入内置对话模型。** 发现接口会列出 M4，但不带输入模态与思考档位，它此前按关键字兜底成纯文本模型：模型选择器里不能贴图，也没有思考深度可选。现在按官方文档声明为 100 万上下文、文本 + 图片输入、思考档位 `low` / `medium` / `high` / `xhigh` / `max`（省略时上游默认 `max`）。`modelOverrides` 仍然优先，可以在设置里关掉图片输入。

### Fixed
- **语音合成必须给音色。** `minimax_speak` / `minimax_speak_long` 的 `voice_id` 改为必填；缺省或只给空白串时本地直接报错，并提示用 `minimax_list_voices` 查询，不再把请求发给上游。上游把 `voice_setting.voice_id` 当必填：同步接口缺省报 `2013 invalid params, empty field`，异步接口报 `no voice_id found`；官方规格拉不到时，本地的规格校验发现不了这一项。

## 0.3.1

### Fixed
- **兼容新版宿主的共享 pi-ai 服务。** 新版宿主自己持有共享适配器服务，插件改为通过 `registerChatRoute` 注册或替换 MiniMax 路由，不再自建一份适配器快照，也不再重复声明可配置 provider；旧宿主仍走原来的私有适配器路径。
- **直接填写密钥时能取到凭据。** 适配器作用域内的凭据解析改为代理：设置里直接填的 `apiKey` 优先于凭据引用。新宿主不支持直接配置 API Key 时明确报错，提示改用凭据库引用，而不是静默失败。
- **重试错误码跟新宿主对齐。** 0.2.3 起 MiniMax 的工具调用块不完整被报成 `INVALID_TOOL_ARGUMENTS`（此前只有 `MALFORMED_RESPONSE`）。显式重试码列表补上新错误码：显式列表会覆盖默认集合，漏掉新码等于关掉这条兜底。

### Changed
- **设置页去掉说明性小字。** 连接、文本模型、用量、多模态生成四个区块里重复交代背景的灰色小字全部删除（固定通道说明、模型用途说明、「先获取模型」提示、M Plan 说明、生成记录与失效记录的长段落），页面只留标题、控件和状态提示。错误、警告、加载中与操作结果等状态提示不变。
- **密钥输入框自己显示状态。** 输入框下方不再有小字说明：没存过密钥时提示直接写在框里（占位符「输入 API Key」）；聚焦时是密码框，输入过程不落屏；失焦后框里显示密钥的前 6 位与后 6 位（例如 `sk-123••••••••ijABCD`），已保存的密钥显示宿主给出的掩码。掩码规则与宿主一致：不足 18 位的密钥只显示圆点。
- **「保存地址和密钥」改名「保存密钥」。** 接入地址早已固定在插件里，页面上没有地址项；保存后的提示也只说密钥，不再提地址与凭据库。

## 0.3.0

### Added
- **媒体模型清单来自官方接口规格。** 启动时从官方文档站拉取 `llms.txt` 与各媒体接口的 OpenAPI JSON，缓存 24 小时；`minimax_models(refresh=true)` 强制刷新；拉不到时退回内置清单，工具照常可用。工具描述末尾列出当前可用模型与每个模型的限制。
- **H3-Image 文生图与图片编辑。** `minimax_generate_image` / `minimax_edit_image` 支持 MiniMax-H3-Image 系列：编辑可带 1–16 张参考图，尺寸用 `size` 或 `aspect_ratio` + `area`，单次 1–10 张。
- **H3 视频全模式。** `minimax_generate_video` 支持首帧、尾帧、参考图片 / 视频 / 音频，以及 `generate_audio` 音频开关。
- **两个新工具。** `minimax_docs` 按路径或关键词读取官方文档页原文；`minimax_api_call` 直接调用官方规格里的同步 JSON 接口（请求体先按规格校验）。
- **系统提示段。** 媒体工具对当前步骤可见时注入一段提示：用户明确要求媒体能力时直接调用工具，模型从清单里选，不确定时先刷新清单。
- **设置页「多模态生成」区块。** 列出全部本地生成记录，按创建时间倒序并分页显示（每页 10 / 20 / 50 条），可按类型、状态、工作区、创建时间段筛选。「详情」弹窗显示任务 ID、模型、工作区、提示词、参数、文件与地址失效时间，可下载的任务在弹窗里手动取回；失效记录可单条删除，另有「清理失效记录」。
- **任务记录保存工作区、提示词与参数。** 创建任务时记下会话的工作目录、提示词（截断到 2000 字符）与参数摘要（内嵌图片只记长度），重启后仍在。
- **记录详情显示上游原始下载地址。** 详情弹窗新增「原始下载地址」（可能带签名、会过期）；只在设置页展示，不随工具结果交给模型。
- **记录上游原始状态。** 每次查询任务都把官方状态原文（如 `queued` / `running` / `succeeded` / `Processing` / `Success` / `Expired`）存进任务记录，详情弹窗新增「上游状态」一行；同步接口没有官方任务状态，这一项为空。
- **有效期内可以多次重新下载。** 结果只保存在插件的媒体目录（任务结果的 `files` 字段），不再复制到工作区。已保存的任务在地址有效期内可以重新下载：远端任务重新查一次拿新地址，同步结果沿用已存地址；过期后拒绝，且不会重新生成。普通的状态查询不会触发重新下载。
- **详情弹窗新增「打开文件夹」。** 已保存的记录可以在文件管理器里打开所在目录，自己复制到需要的地方；宿主没有这个能力时提示手动打开路径。
- **已保存的记录可以清理。** 详情弹窗里的删除要二次确认，确认后连同插件存储里的文件一起删除。「清理失效记录」只清失效记录：生成失败、提交结果未知，或结果已生成但地址过期且没下载；下载失败但地址还没过期的记录不算失效，可以继续下载。
- **上游地址有效期。** 任务记录新增 `expiresAt`：图片 24 小时、v1 视频 1 小时、异步语音 9 小时、H3 任务记录 7 天。

### Changed
- **媒体模型不再有配置项。** `media.imageModel` / `videoModel` / `speechModel` / `musicModel` 从配置与设置页删除，残留的键会被忽略；`model` 由调用方每次显式指定（只有单一模型的接口可省略），省略时工具报错并列出可用模型。
- **请求按官方规格校验，不再按模型硬编码拦截。** 类型、枚举、取值范围、必填、未知字段在本地按规格校验；模型级差异（例如某个变体不支持 2K）交给上游判定。工具参数里没有被所选接口用到的，会报错而不是悄悄丢掉。
- **设置页「语言模型」改名为「文本模型」。**
- **设置页区块顺序与思考强度回显。** 区块顺序为 连接 → 用量 → 文本模型 → 多模态生成；思考强度选中档位在顺序上连续时回显成「最低-最高」（例如 `low-high`），不连续时逐个列出。
- **创建时间筛选改为时间段选择。** 点开是自绘的悬浮日历面板：先点起始、再点结束，起止同一天就是选某一天，选完自动收起；面板里有「今天 / 最近 7 天 / 最近 30 天 / 清除」。宿主没有给插件用的日期组件，所以不用浏览器原生日期输入框。
- **列表列调整。** 去掉「模型」列（详情里保留），加上「工作区」列：显示目录最后一段，悬停看完整路径。工作区筛选项取自已有记录去重后的完整路径；选项文字默认只显示最后一段，出现同名时逐级带上父目录直到能区分。
- **多模态生成区块的界面整理。** 去掉「排序」筛选，筛选顺序为 类型、状态、工作区、创建时间段；刷新按钮（图标加文字）放在筛选行末尾，点击后图标旋转、刷新中禁用，悬停变色；用量区块（设置页和输入框浮层）的刷新按钮也加了同样的旋转动效；条数文案改为「共 N 条」或「筛选出 X / 共 Y 条」并放在分页行；列表分页显示（每页 10 / 20 / 50 条），表格固定高度 300 像素、超出内部滚动且表头吸顶；状态列不再显示文件数；底部清理区改成两行两列（第一行 失效记录 + 自动清理，第二行 下载失败重试 + 清理已保存），并注明失效记录的范围；批量按钮叫「一键批量重试」「一键批量删除」。
- **插件详情页不再放设置表单。** 插件设置只在设置弹窗的 `MiniMax API` 页签里；详情页保留各组件的能力说明。
- **详情弹窗的交互。** 「打开文件夹」点了直接开：不再先查宿主的应用列表、不显示处理中状态、也不弹「已在文件管理器中打开」的提示（只有打不开时才提示手动路径）。删除已保存的记录改为弹出确认框，写明会连同文件一起删除且不可恢复。
- **所有操作都有看得见的反馈。** 操作结果改用浮层提示：固定在视口底部居中，页面滚到哪里都看得到，6 秒后自动消失（原来放在区块最底部，容易被滚动挡住）。失败时一定给出原因：宿主还没有接口（404）时明确提示「重启 DSH 后生效」，之前这种情况没有任何提示。两个删除确认框在处理时保持打开、按钮显示「处理中…」，成功才关闭，失败时提示原因并可以再试。自动清理开关保存成功后也有提示。设置页的连接与文本模型操作（保存连接、密钥自检、获取模型、保存文本模型、校验错误）的提示同样改成浮层。
- **设置页显示密钥掩码。** API Key 输入框下方显示「当前密钥：前 6 位••••••••后 6 位」，保存新密钥后立即更新。掩码由宿主生成，完整密钥不过网；不足 18 位的密钥只显示圆点。
- **批量清理已保存记录。** 点「一键批量删除」弹出对话框，在对话框里选保留时间（7 / 30 / 90 / 180 天），实时显示将删除的条数与占用空间，确认后才删除（连同插件存储里的文件）；没有符合条件的记录时只提示、确认按钮禁用。
- **批量重试下载失败。** 清理区新增「下载失败 → 全部重试」：逐条重试下载，不会重新生成、不计费；已过期和已保存的记录不动；结果显示「重试了 N 条：成功 X 条，仍失败 Y 条」。没有下载失败的记录时按钮禁用。
- **自动清理失效记录（默认关闭）。** 新增配置 `media.autoCleanInvalidDays`：开启后，媒体管理器建好时和每天各跑一次，删除 N 天前创建的失效记录（生成失败、提交中断、任务过期）。提交中断可能对应已计费的任务，所以默认关闭。
- **启动时清理崩溃遗留的临时文件。** 任务目录里超过一天没人用的 `.part`、`.tmp` 会被清掉；成果和刚写的临时文件不动。
- **状态名称更明确，新增「任务过期」。** 「失败」改为「生成失败」，「提交结果未知」改为「提交中断」；没保存到本地且已过有效期的记录显示为「任务过期」，不再提供下载、也不再查询上游，可以删除。已存的记录不变，这是派生状态。
- **远端任务统一记 7 天查询窗口。** 之前只有 H3 视频在创建时记窗口，v1 视频与异步长语音只在拿到下载地址时才记有效期，上游一直没结果或记录已被清掉时会永远停在「生成中」。现在所有远端任务创建时都记 7 天窗口（H3 官方写明，v1 与异步语音按同一窗口保守处理），到期后变成「任务过期」，可以删除。
- **用量不再挂在左侧边栏。** 侧栏底部的 MiniMax 用量行整体移除，改到两个更贴近使用的地方：对话输入框里模型选择器左侧的一枚简易用量胶囊，以及 `设置 → MiniMax API` 页签顶部的一张用量卡片。
- **输入框里的用量只在选中 MiniMax 模型时出现。** 胶囊读会话的模型目录（宿主的 `ctx.modelDirectories`），当前选择的提供商不是 `minimax-api` 时整枚胶囊不渲染，也不发起额度查询；换回 MiniMax 模型立刻恢复。
- **输入框里的用量可点开局部浮层。** 胶囊显示 5 小时窗口与周窗口的已用百分比；点开是挂在页面上的局部 MiniMax 用量浮层，写着两个限额的已用量、百分比与重置倒计时，可以手动刷新。浮层挂到 body 上，不会被输入框的行容器裁掉。
- **设置页新增用量卡片。** 与浮层同一份数据与渲染，附刷新按钮；按量付费 Key 没有 M Plan 额度时只说明一句，不留空白卡片。

### Removed
- 设置页的图片 / 视频 / 语音模型选择器与「保存媒体模型」按钮。

### Fixed
- `MiniMax-H3` 的 480P 不再被本地拒绝（上游已支持）。
- **上游「地址已过期」的返回不再被当成网络问题。** 下载失败时会读一小段响应体，识别对象存储返回的 403 + XML（如 `AccessDenied` / `Request has expired.`），报「上游地址已过期」并带上上游的 Code 与 Message；同时把记录的有效期记成现在：已保存的任务不再提供「重新下载」（原有文件仍在），下载失败的任务变成「任务过期」可以删除。其它下载失败也会带上 HTTP 状态与上游原因。旧记录没有有效期字段，所以之前不知道地址已过期、仍然能点重新下载。

## 0.2.2

### Changed
- **Tool descriptions carry only what the schema does not.** The media and model tools no longer repeat every parameter in prose; the descriptions keep the cross-parameter rules (model-specific limits, the `adaptive` ratio rules, retry and double-billing warnings) and leave ranges, defaults and formats to the parameter schema the model already receives.
- **Short settings copy.** Connection, credential, model, error and capability hints are shorter; the capability list is one line per tool instead of a multi-line input/output block.
- **README de-duplication.** Removed a repeated statement about the model table and tightened the text-parameter introduction; no facts changed.

### Fixed
- **The plugin page no longer quotes outdated media limits.** The capability descriptions claimed a 60,000-character prompt, `n` 1–4 and a 1–15 s default duration, none of which any tool enforces; those numbers are gone.

## 0.2.1

### Changed
- **Repository links follow the GitHub rename.** The GitHub repository is now `NingYuanLee/dsh-minimax-api`, and `repository`, `homepage` and `bugs` in the npm metadata, the CI badge, the git install and clone commands, and the Issues/Repository links all point at it. The trusted publisher is registered for this repository, so pushing a `v*` tag publishes the package from CI through OIDC.

## 0.2.0

### Added
- **MiniMax section in the settings dialog.** The plugin registers a `MiniMax API` section through `settings.section`, so the connection, chat-model and media configuration can be edited from `Settings → MiniMax` as well as from the plugin page. The section has no `form` prop and reads/writes through `remote.settings`; the model rows keep the single-line table with horizontal scrolling when the column is narrow, and the delete action is now an icon-only button so the row needs less width.
- **M Plan balance in the left sidebar.** The sidebar foot now carries a MiniMax balance row: it shows the official MiniMax waveform mark, the `MiniMax` label and the remaining percentages of both the 5-hour and the weekly limit inline (for example `MiniMax · 5h 82% · Week 45%`), so the weekly share is visible without clicking. Opening it shows a panel with both limits, the remaining counts and how long until each limit resets. The widget refreshes itself every five minutes and can be refreshed by hand. Querying needs the API key, and keys never leave the dsh credential store, so the query runs in the host process and the web client calls the host over `/api/minimaxQuota/quota`; no key crosses the wire. A pay-as-you-go key has no M Plan quota at all, so the row hides itself instead of showing an error.

### Fixed
- **The MiniMax provider card tests connectivity automatically.** Opening the Models page fires one host-side probe with the saved key (`/v1/models`, via `/api/minimaxProbe/test`) and shows only an independent gray/green/red dot next to the plugin tag; no button and no visible result copy. Hovering the dot reveals the latency or failure reason, and the key never reaches the browser.
- **The MiniMax row's Edit button opens the MiniMax settings tab.** Clicking 编辑 on the Models-page row now switches the settings dialog to the MiniMax section instead of opening the host's read-only inline editor; the redirect is suppressed if that tab is unavailable.
- **MiniMax sorts before custom providers on the Models page.** The provider-card extension gives rows carrying the host's custom tag a flex `order: 1`, so MiniMax stays in the default group ahead of custom routes. Display-only; host data and provider registration are unchanged.
- **The MiniMax row on the Models page carries a plugin tag.** A `settings.models.provider-card` registration keyed by `minimax-api` renders a small `插件 · dsh-minimax-api` chip immediately after the provider name, matching the host's own row-tag styling.
- **The balance popover no longer gets clipped by the sidebar.** The panel was a `264px` content-box placed inside the sidebar, so padding pushed its rendered width to `288px`, and the sidebar clips overflow — the right edge of the panel was cut off. It is now viewport-fixed with a border-box width clamped to the viewport, its height is capped to the room above the row, and it follows the row when the sidebar scrolls or the window resizes.
- **M Plan quota parsing now matches the real response.** The live `/v1/token_plan/remains` answer keeps the window data inside `model_remains[]` (one entry per model) and reports the remaining share as `current_interval_remaining_percent` / `current_weekly_remaining_percent`, with the counters at zero. The previous parser only understood top-level counters, so a real subscription account reported empty windows. The counter-shaped response is still parsed as a fallback, and when several models are listed the tightest window wins.

### Changed
- **The settings tab is named `MiniMax API`.** The section label and the Models-page Edit redirect use the new name.
- **Settings page: language models, split media sections, floating effort menu.** Chat models are now labeled language models. Language models and media models are both always open: the language-model table no longer collapses, and media models are split into always-open image, video and speech cards. Every section title gets an icon. The reasoning-effort menu now renders as a viewport-fixed popup, so it no longer adds a scrollbar to the model table or gets clipped; it closes on outside click and Escape.
- **Renamed to `dsh-minimax-api`.** The package name, plugin display name (`MiniMax API接入` / `MiniMax API Access`), Cordis layer ids (`minimax-api`, `dsh-minimax-media`), LLM provider route, settings namespace and default media directory are now `minimax-api`-based. Existing model selections and saved plugin settings keyed to `minimax-byapi` are not migrated: after upgrading, re-select the MiniMax models and save the connection settings again. Old generated media stays in `$DSH_HOME/plugins/dsh-minimax-byapi`; new files go to `$DSH_HOME/plugins/dsh-minimax-api`. The GitHub repository was renamed to `dsh-minimax-api` as well.
- **The sidebar usage row matches the native account row.** It is 44px tall with the same 6px padding, 12px radius and 14px label as the user row, and the MiniMax mark is 24px tall; collapsed, it is a 44×44 icon button.
- **Balance is now usage.** The sidebar row label, panel title and accessible name read `MiniMax 用量` / `MiniMax usage`, matching the used-quota display inside.
- **The usage display shows used quota.** Each limit's percentage now sits right-aligned on the limit-name row and reports usage (`已用 75%` / `75% used`), the bar fills by usage, and the counts line shows used/total, matching the official console. The sidebar row's inline summary also reports used percentages (`5h 75% · w 25%`).
- **Quota refreshes over the network every minute.** The balance widget now re-queries `/api/minimaxQuota/quota` once a minute instead of every five minutes, and the 30-second local countdown tick is gone: the reset countdown is recomputed from the server's `resetAt` on each fetch. The reset countdown is shown for both windows at any percentage, including 100%.
- **Shorter copy on the configuration page.** The connection, credential, chat and error hints were tightened, and the media model notes now keep only the essentials; the English strings got the same treatment.
- **Music is gone from the media settings.** MiniMax retired the music models (closed to new users since 2026-08-20), so the 生成音乐 picker was removed from both the plugin page and the settings tab; the `minimax_generate_music` tool stays registered for accounts that can still call it.
- **Media model pickers show their notes inline.** The four media pickers no longer use a native `<select>` (an `<option>` cannot color part of its text): they open a small listbox where each entry shows the model id and its note in parentheses in a muted color, so the description is readable at the point of choice. The list is viewport-fixed and flips above the control when there is no room below, so the settings dialog's scroll container does not clip it.
- **Reset times read as a countdown.** The balance panel shows how long until each limit resets (`2 小时 5 分后重置` / `Resets in 2h 5m`) instead of an absolute timestamp; the text is recomputed from each quota refresh.
- **The plugin icon is the official mark.** `icon.svg` (and the media component's `assets/media.svg`) no longer draw a gradient tile with a generic letter M; both embed the official MiniMax waveform mark taken from the brand logo on minimax.io.
- The release workflow now publishes to npm through [trusted publishing (OIDC)](https://docs.npmjs.com/trusted-publishers) instead of a repository npm secret: the workflow holds no npm token and asks GitHub for a short-lived OIDC token through `id-token: write`. The trusted publisher is registered once per package, on npmjs.com (organization or user `NingYuanLee`, repository `dsh-minimax-api`, workflow filename `release.yml`, environment empty) or with `npm trust github dsh-minimax-api --file release.yml --repo NingYuanLee/dsh-minimax-api --allow-publish`, and a local release now goes through `npm login --auth-type=web` (two-hour session token) plus `npm publish --otp <code>`.

## 0.1.2

### Changed
- Unify the README badge row (CI, npm, MIT license, Node, DSH range, `dsh-plugin` topic, powered by dsh) so the badge states the same range as `engines.dsh`.

## 0.1.1

### Fixed

- **The declared host range excluded the host the plugin is verified on.** `engines.dsh` was `>=0.2.1-rc.2 <0.3.0-0`, which — by the same prerelease rule that affected the peer ranges — does not admit `0.2.2-rc.1`, the dsh build this plugin is developed and verified against. The range now covers both prerelease tuples: `>=0.2.1-rc.2 <0.3.0-0 || >=0.2.2-0 <0.3.0-0`. The Discover index publishes this range to users, so it has to name the hosts the plugin actually runs on.

## 0.1.0

First release. The plugin is renamed and reworked from the previous Grok gateway plugin to talk to the official MiniMax open platform, then corrected against the official API reference (`platform.minimax.cn/docs/api-reference`).

### Added

- Native dsh LLM provider under the route `minimax-byapi`, display name **MiniMax**, serving chat through the official pi-ai adapter.
- Five connection presets in `connection.plan`: `payg-global`, `payg-cn`, `coding-global`, `coding-cn` and `custom`. Each preset fills the API base URL and the chat protocol — the OpenAI-compatible `/v1` route for pay-as-you-go, the Anthropic-compatible `/anthropic` route for M Plan.
- Support for both MiniMax key types with one protocol: the pay-as-you-go API key and the M Plan subscription key (`sk-cp-…`) are both sent as `Authorization: Bearer <key>`. The difference is billing and model tier, not the wire format.
- Model discovery through `GET {root}/v1/models`, merged with the plugin's built-in model constants so media models stay listed even when the endpoint only returns chat models. Models are auto-categorized as chat, image, video, speech, music, research or unknown; only chat models enter the model picker.
- Built-in chat model metadata for `MiniMax-M3.1-Flash` and `MiniMax-M3` (1,000,000 context, 131,072 recommended output, image input, reasoning-effort levels for M3.1-Flash).
- Media tools in the `dsh-minimax-media` component: `minimax_generate_image`, `minimax_edit_image`, `minimax_generate_video`, `minimax_list_voices`, `minimax_speak`, `minimax_speak_long`, `minimax_transcribe`, `minimax_generate_music`, `minimax_media_status`, `minimax_media_retry_download`, `minimax_media_list`; plus `minimax_models` and `minimax_quota` in the `minimax-byapi` component. Thirteen tools in total.
- MiniMax-native media calls: image generation with aspect-ratio and `n` (1–9) control and `subject_reference` for image-to-image, the v2 video endpoint for the MiniMax-H3 family (4–15 s), the v1 video endpoint for the Hailuo family (6 s or 10 s), text-to-speech, and speech-to-text with `asr-1.0`.
- Durable, session-scoped media tasks: task records survive restarts, downloads are written to a `.part` file and renamed after validation, and a failed download can be retried without regenerating the result, so nothing is billed twice.
- Settings page with access mode, API address, API key, key verification, timeout, the chat-model table and media-model selection. The API key is written to the dsh credential service under the reference name `MINIMAX_API_KEY`; the configuration keeps only the reference.
- English and Chinese README, a bilingual settings page, tool result cards and media player that follow the dsh interface language.
- `minimax_quota` reads the M Plan remaining quota from `GET https://www.{minimax.io|minimax.cn}/v1/token_plan/remains` — the 5-hour and weekly windows with total, remaining, used, percentage and reset time, plus a per-model split when the server returns one. It reports a readable error for a pay-as-you-go key, which the endpoint refuses.
- Voice tooling: `minimax_list_voices` lists the `voice_id` values an account can use (`system` / `voice_cloning` / `voice_generation` / `all`), and `minimax_speak_long` runs asynchronous long-form speech through `/v1/t2a_async_v2` → `/v1/query/t2a_async_query_v2` → `/v1/files/retrieve`, up to 100,000 characters per call.
- `reasoning_effort` is now sent explicitly with `supportsReasoningEffort` on the Chat Completions route, and the output cap always uses `max_completion_tokens` (the deprecated `max_tokens` is never sent). Covered by a request-body test.
- Image parameters: `style_type` / `style_weight` for `image-01-live`, an explicit `width` / `height` pair for `image-01`, and `aigc_watermark` for images and videos. Local validation rejects a style on the wrong model, `21:9` on `image-01-live`, and an unpaired or out-of-range pixel size.
- Video v2 parameters: `aigc_watermark`, `prompt_expansion_mode` (MiniMax-H3-Max only), the per-model resolution and duration rules, and the ratio rules — text-to-video requires a concrete ratio, image-to-video is fixed to `adaptive`, and `MiniMax-H3-Lite` rejects `adaptive`. The v2 prompt limit is 7000 characters while v1 stays at 2000.
- A "Text model parameters" section in both READMEs and the parameter table in `VALIDATION.md`, listing what the plugin controls and what the adapter cannot send (`service_tier`, `reasoning_split`, disabling thinking on MiniMax-M3, text `seed`).

### Changed

- The plugin was renamed from `dsh-grok-byapi` to `dsh-minimax-byapi`; the package name, display name (`MiniMax ByAPI`), the two component ids (`minimax-byapi` and `dsh-minimax-media`) and the credential reference (`MINIMAX_API_KEY`) all follow the new provider.
- The credential reference renamed from `GROK_ALL_API_KEY` to `MINIMAX_API_KEY`.
- The default access mode is now `coding-cn` with `anthropic-messages`: a fresh install points at `https://api.minimaxi.com/anthropic`, the China M Plan route on the protocol MiniMax recommends. `connection.baseURL` and `connection.api` follow that default. Both China hosts answer identically (`api.minimaxi.com` and `api.minimax.cn`); the preset uses `api.minimaxi.com`, and switching to the other spelling is a `custom` address.
- The settings page puts the API protocol selector to the left of the address field, and changing it rewrites the official address path.
- Image width/height versus aspect ratio: the official rule is that `aspect_ratio` wins when both are given; the plugin instead honours the explicit pixel size and stops sending `aspect_ratio`, so an explicit value is never silently dropped. Documented in both READMEs.
- The media data directory is now `$DSH_HOME/plugins/dsh-minimax-byapi`.
- Documentation was rewritten for MiniMax: bilingual README, `SECURITY.md`, `VALIDATION.md` and the API research notes under `docs/`.

### Fixed

- **Every chat request failed with "pi-ai request header preparation failed".** The plugin applies the official pi-ai adapter to a scope of its own, and that scope did not answer the host's request-header seam: pi-ai `0.2.2-rc.1` composes every provider route's headers through `ctx.waterfall("llm-pi-ai/request-headers", …)`. The route therefore registered and the models were listed, but the first request threw a `TypeError` before any byte reached MiniMax. The scope now delegates that seam to the host context and forwards any other member the official adapter captures, so a later pi-ai release cannot break the route the same way again.
- **The declared peer ranges rejected the host's own versions.** `package.json` pinned `@deepseek-ai/cordis` to `~4.0.4`, `@deepseek-ai/schemastery` to `~3.18.4` and the `dsh-*` peers to `>=0.2.1-0 <0.3.0`, while the host ships cordis `4.1.0`, schemastery `3.19.0` and the `0.2.2-rc.1` line. The `dsh-*` range rejected the host outright: npm only lets a prerelease satisfy a range whose comparators mention that same `[major, minor, patch]` tuple. The ranges now match the sibling plugins — `>=4.0.4 <5.0.0`, `>=3.18.4 <4.0.0` and `>=0.2.1-0 <0.3.0-0 || >=0.2.2-0 <0.3.0-0` — and the development tree resolves to the host's versions, so the test suite exercises the same pi-ai the host runs.
- **The API address now follows the protocol.** On the official hosts `/v1` and `/anthropic` are paired with the OpenAI-compatible and Anthropic-compatible protocols; switching the protocol rewrites the path and re-derives the access mode from the address-plus-protocol pair, so the settings page can no longer produce "`/v1` with `anthropic-messages`". Custom endpoints are left untouched.
- **Text parameters on the Anthropic-compatible route.** pi-ai's default thinking form (`type: "enabled"` with `budget_tokens`) is not accepted by MiniMax; the plugin now forces adaptive thinking, so the request carries `thinking: { type: "adaptive" }` and `output_config.effort` instead. Verified by a request-body test.
- **Missing H3 video variants.** `MiniMax-H3-Highspeed` and `MiniMax-H3-Lite` were absent from the built-in catalog, so they could not be selected even though the v2 endpoint serves them.
- **`image-01-live` was described as image-to-image only.** The official OpenAPI allows it for text-to-image and gives it a `style` object; the note is corrected and the style parameters are exposed.

### Removed

- The Grok-specific gateway integration, the Grok Imagine media component and every `grok_*` tool.
- The video-editing and video-extension tools of the previous plugin.
- The Grok demo assets under `docs/assets/`, the screenshot manifest and the old planning documents.

### Known limitations

- Music generation is retired upstream: MiniMax closed the music API to new users on 2026-08-20 and lists all music models as retired. The tool stays for existing paying accounts only.
- Realtime voice conversation (audio-in / audio-out), voice cloning, voice design and MiniMax's server-side web search tool are not provided.
- Video results are snapshots: the result card does not refresh itself, the finished file has to be fetched with `minimax_media_status`.
- An end-to-end chat turn with a real MiniMax key has been performed (2026-11-06); media generation has not — see `VALIDATION.md`.

[Keep a Changelog]: https://keepachangelog.com/en/1.1.0/
[semantic versioning]: https://semver.org/spec/v2.0.0.html
