# 合筌 GROUP WORK

**Windows x64 · v0.9.1**　[下载便携版](https://github.com/Chemkoishi/GroupWork/releases/download/v0.9.1/GroupWork-0.9.1-windows-x64-portable.zip)　[下载精简版](https://github.com/Chemkoishi/GroupWork/releases/download/v0.9.1/GroupWork-0.9.1-windows-x64-lite.zip)　[发行说明与校验值](https://github.com/Chemkoishi/GroupWork/releases/tag/v0.9.1)

在同一个本地窗口里，让多个 AI 独立回答、交接工作或共同评审。比如先由后端角色提出实现方案，再请两位评审分别检查正确性和可靠性，最后让总控整理验收清单。

支持 ChatGPT、Codex、Antigravity、Gemini 网页与手机，以及自行配置的模型 API。你可以导入已有对话，为不同项目保留各自的记忆。合筌独立运行，不修改 Codex 桌面版。

![合筌的四人分工组](docs/group-chat.png)

## 安装和第一次使用

1. **便携版**自带 Node.js 24.22.2。**精简版**需要已安装 Node.js 24 或更高版本。请从上方发行版下载 ZIP，完整解压后双击 **合筌.exe**。保留同目录下的程序文件。GitHub 自动生成的 Source code 压缩包需要自行构建。
2. 合筌优先打开 Edge 应用窗口，找不到 Edge 时使用系统浏览器。服务默认只监听 [本机地址](http://127.0.0.1:18763/)。端口若被其他程序占用，会依次尝试后续的本机端口。界面里的地址和按钮随端口切换，本文中的快捷链接按默认端口编写。
3. 点击「连接设置」登录已有服务，或使用「模型与 API」添加一个模型。点击左侧成员开始私聊。若窗口没有打开，请双击 **start.cmd** 查看实际服务地址。
4. 关闭所有窗口约 15 分钟后，空闲服务自动退出。临时通道或任务尚未结束时，服务会继续运行。也可以从「连接设置 → 本机 → 退出合筌服务」立即退出。

## 导入模型与 API

[打开模型与 API](http://127.0.0.1:18763/#models) → 「导入配置」→ 检查服务地址、协议、模型 ID 和密钥来源 → 勾选并确认。导入会新建私聊，不会自动加入已有群聊。要让模型参加群聊，请点群名称，在成员列表中勾选。通过「角色与分工」可以把同一个模型分配给不同角色。

| 配置形式 | 支持内容 |
| --- | --- |
| [JSON 示例](examples/models.json) | 支持单条、数组、profiles、providers 和同一服务的 models 列表。地址字段可用 baseURL、base_url、baseUrl 或 base。 |
| [.env 示例](examples/.env.example) | 支持 OPENAI、ANTHROPIC、GEMINI 前缀的 MODEL、BASE_URL、API_KEY 等字段。按纯文本处理，不执行命令或变量替换。 |
| [Codex TOML 示例](examples/config.toml) | 读取当前 model、model_provider 和匹配的 model_providers 配置，忽略 MCP、钩子和执行权限。不会复制 Codex 登录令牌。 |
| 本机发现 | 点击 Ollama 或 LM Studio，通过回环地址分别查询 11434 或 1234 端口的模型目录。请先启动对应服务并加载模型。 |

协议标识为 `openai`（兼容 Chat Completions）、`responses`（OpenAI Responses）、`gemini`（Google Gemini API）、`anthropic`（Anthropic Messages）。基础地址应包含接口版本，例如 `https://example.org/v1`。允许在本机回环地址使用 HTTP。远程服务需用 HTTPS，不跟随重定向。若服务不支持标准流式响应，可在模型编辑页关闭流式输出。

配置文件仅在本机解析。请仅导入可信文件，在确认前检查目标主机。密钥可以在编辑页输入，Windows 上用当前用户 DPAPI 加密保存。官方基础地址还可显式选择对应的环境变量。导出的 JSON 不含密钥。更换地址或协议时请重新输入或清除旧密钥。配置代表对模型服务的连接，不包含模型权重或平台额度。

![模型与 API 管理](docs/models.png)

## 本机自动检测

[连接设置 → 本机](http://127.0.0.1:18763/#local) 会显示当前运行时、端口、数据目录及工具路径。可重新检测，或在 Windows 文件选择器中手动指定可信的 codex.exe、agy.exe 和 cloudflared.exe。旧程序路径失效时会重新搜索。项目目录失效时使用空白工作目录，需重新选择可信项目才能允许编辑。

| 环境变量 | 用途 |
| --- | --- |
| `GROUPWORK_DATA`、`GROUPWORK_PORT` | 自定义应用数据目录或固定的回环端口 |
| `GROUPWORK_WORKSPACE` | 未指定项目时使用的工作目录 |
| `GROUPWORK_CODEX_BIN`、`GROUPWORK_AGY_BIN`、`GROUPWORK_CLOUDFLARED_BIN` | 服务程序的绝对路径。手动选择的程序优先。 |
| `CODEX_HOME`、`GROUPWORK_GEMINI_HOME` | Codex 数据根目录与包含 antigravity、antigravity-cli 的 Gemini 根目录 |

## 导入会话与续聊

打开 [导入会话](http://127.0.0.1:18763/#import)，选择平台。点击标题预览，使用复选框批量选择。可以指定同一平台已有的角色继续对话。导入后会在私聊栏出现独立副本。合筌不会改写原应用，也不会在导入时向模型发送内容。

| 来源 | 如何导入 |
| --- | --- |
| Codex | 自动读取本机 Codex 分页历史和归档索引，支持搜索标题。也可选择 CLI JSONL 或 JSON。只提取用户文字和助手最终回答，跳过命令记录、工具输出和中间进度。 |
| Antigravity | 自动查找本机 Antigravity 桌面版和 agy 的可搜索文本，按步骤顺序还原。索引可能未涵盖全部消息，缺失或格式不兼容时可改用 JSON、Markdown 或 TXT。 |
| ChatGPT | 在 [ChatGPT 数据控制](https://help.openai.com/zh-hans-cn/articles/7260999-exporting-your-chatgpt-history-and-data) 请求导出后选择 ZIP、conversations.json 或 conversations-000.json 等多个分卷。取当前分支，跳过隐藏节点。套餐授权只用于模型调用，不能读取网页历史。 |
| Gemini 网页与手机 | 通过 [Google Takeout](https://takeout.google.com/) 导出 Gemini 应用的活动，优先选 JSON。可导入 ZIP、MyActivity.json、MyActivity.html 或带角色的 JSON。可识别同一会话编号时合并并按时间排序，否则保留独立问答。 |

- 文件只在本机解析。单个文本文件或一个 ZIP 内的单个分卷最多 192 MB，所选文本解压后总计最多 384 MB。每次确认导入的会话副本上限 24 MB，超出时请减少勾选的会话数。文件型导入也支持每轮用「用户：」「助手：」标注的 Markdown 和 TXT。
- 再次打开同一批记录时，已导入的版本会标为「已导入」。源会话有新内容时可重新导入为新副本。不会双向同步、恢复工具状态、下载图片或复制原附件。未提供时间时不虚构原消息时间。
- 任何消息可用书签提取记忆。导入后第一次继续聊天时，只有相应 AI 会收到近期上下文。Gemini 网页与手机默认不传历史，可单独勾选「向 Gemini 附带这次私聊的近期记录和记忆」。有敏感内容时先检查待发送范围。
- 选择「… → 删除对话」或「清空消息」会移除该导入副本，不影响提供商的原会话、导出文件或你已经另存的记忆。导入文本不计入本机新增用量。导入原文按会话保存在应用数据目录下的 imports 文件夹，属于明文数据。

## 共享记忆和跨会话协作

打开 [记忆面板](http://127.0.0.1:18763/#memory)。默认按会话隔离，群内角色共用本群记忆。旧版记忆会按置顶背景条目继续使用。

1. **当前群聊或私聊**　手动添加「决定、约束、待办、背景」，或从消息书签加入。可置顶、搜索、编辑、归档，保留最近 6 次修改以便恢复。点击来源可定位原消息。完成编辑后点「保存记忆」。
2. **跨会话共享本**　创建并关联一个有意义的名称，例如「项目 A」。在另一个私聊或群聊中选择同一本并保存。只有本中的条目共享，不会公开原聊天。可以将本地条目复制到已关联的共享本。若解除关联，本中资料仍供其他已关联会话使用。
3. **提炼建议**　按关键词在本机提取近期陈述中的决定、约束和待办，不额外调用模型。候选句需要手动采纳与保存。请先核对语义和敏感信息。
4. **发送预览**　输入问题预览匹配情况，可选精简模式。置顶条目优先，再结合问题相关性、类别和更新时间排列。按标准化文本去重，每轮最多附带 8000 字符记忆。超出预算时跳过整条并显示原因。精简模式下背景和待办仅在匹配问题或已置顶时带入。归档不删除原聊天，如原句仍在近期对话内，它仍可能作为普通历史出现。

## 在当前群里使用多个角色

1. 进入已有群聊，点击顶部「添加角色」，或点击左侧群名旁的「＋」。也可直接打开 [群成员与角色分工](http://127.0.0.1:18763/#team)。
2. 选择底层 AI，点击「一键添加四个角色」，再点「保存到当前群」。这样会在原群加入总控、后端、评审 1、评审 2，保留群名、原有讨论和群记忆。默认用角色替换该 AI 的普通成员席位。如希望普通成员也发言，先勾选保留席位。其他成员不受影响。
3. 点击角色名可修改本群角色的职责，点复制图标可再增加一位评审。用上下箭头调整接力顺序，例如后端先作答、两位评审依次检查、总控最后总结。不同群可以使用同样的名称。
4. 在群里发送 `@后端 @评审1 @评审2 检查这次变更`。默认能看到近期群聊。开启「独立评审」后，该角色只参考自己参与的历史问答、共享记忆及本轮接力内容。同一 AI 的多个角色会分别消耗额度。并行回复每轮最多同时请求六位成员，其余排队。
5. 点群名下的角色或顶部的角色标签，进入该角色的主对话。这里展示它参与的公开问答，并参考群记忆。点角色旁的「＋」可开多个独立话题，每个话题都有自己的消息、记忆和草稿。单独追问不会自动进入群聊。选中回答并确认「转发到群聊」只复制该条回答，不会再次调用模型。

![在已有群里安排角色与接力顺序](docs/group-roles.png)

移出成员会隐藏其群内对话。通过「添加已有成员」重新加入同一角色可以恢复这些对话。删除群聊同时删除本群专属角色和群内对话。全局角色和独立私聊不受影响。

## 全局角色和多个私聊

- 打开 [角色与分工](http://127.0.0.1:18763/#role)，选择 AI，点击「一键创建四人分工组」。系统会创建一个新群和四个独立角色。总控协调需求和验收，后端负责实现，评审 1 检查业务逻辑与回归风险，评审 2 检查可靠性、权限和性能。
- 也可以自定义角色名称与职责，勾选「同时加入当前群」。在群聊设置里可混用来自不同 AI 的角色。同一账号的四个角色会分别发起请求，消耗同一份额度。
- 左侧成员或角色名称旁的「＋」用于新开独立私聊。可从右上角「…」重命名或删除附加对话。不同私聊的历史、记忆、草稿互相独立。角色说明在该角色的多个私聊和群聊间共用。
- 输入 `@后端 @评审 1 @评审 2` 可一次点名多人。使用「依次接力」时还可以把总控放到最后进行总结。角色的职责通过提示词实现，多个对话共用提供商的登录及所选工作目录。

## 额度与使用记录

打开 [用量统计](http://127.0.0.1:18763/#usage)。合筌从 Codex 本地 app-server 的 `account/rateLimits/read` 和 Antigravity 的 [agy usage](https://antigravity.google/docs/cli/commands/usage/) 读取实际可见的时间窗口，换算为剩余百分比，按本机时间显示重置时刻。不同账号能看到的窗口可能不同。打开面板后最多复用 3 分钟的结果，可点刷新。

下方按 AI 或角色汇总今天、近 7 天、近 30 天或全部记录。统计仅含合筌收到的完整回复，失败或被中断的请求仍可能消耗平台额度。输入、输出和总量采用提供商的返回值。Gemini 应用交接只计回复次数，不虚构 token 或费用。历史版本只统计已有的总量。独立的 `usage.json` 只保留时间、成员标识、来源及计数，清空本地会话不会同时删除这些计数。

## Gemini 网页、手机与 MCP

**入口区别**　`@agy` 或 `@Antigravity` 直接调用本机 Antigravity CLI。`@Gemini` 交给 Gemini 网页或手机应用，使用对应 Google 账号的 Gemini 应用额度。按 Google 的产品划分分别使用 [Gemini 应用额度](https://support.google.com/gemini/answer/16275805?hl=zh-Hans) 和 [Antigravity 额度](https://support.google.com/googleone/answer/16287445)。网页与手机不作为两个独立额度池累计。共享 AI 点数及超限选项由 Google 账号设置决定。

**任务范围**　默认按点名发送。Gemini 应用收到角色说明、本轮问题与文本附件，接力时还会收到本轮已完成的回答。可在 [Gemini 手机与网页](http://127.0.0.1:18763/#gemini) 勾选参与群发或附带近期对话和记忆。每个任务最多等待 30 分钟，请保留发起任务的合筌页面，刷新、停止或关闭页面会取消等待。任务一旦完成就无法再次提交。

### 方式一 · 网页直接交接

选择 Gemini 私聊或在群里点名。用「复制问题」复制本轮内容，在 [Gemini](https://gemini.google.com/app) 粘贴发送，再将回答贴回合筌。这种方式无需公网地址。

### 方式二 · 手机扫码

1. 在「Gemini 手机与网页」点击「开启 2 小时」。合筌会申请独立 HTTPS 地址，访问公开的 OAuth 元数据确认连接成功后才显示。Windows 先尝试 localhost.run，无法连通再尝试 Cloudflare Quick Tunnel。临时服务可能限流、提前更换域名或断开，遇到这类情况可重新开启。
2. 发给 Gemini 后，选择任务卡上的「手机扫码」，用手机相机扫描。二维码含单题访问凭证，请勿转发或截图分享。
3. 在手机交接页复制问题到 Gemini 应用，发出后将回答粘贴回交接页，点击「发回合筌」。本机群聊自动收到文本。手机无需与电脑处于同一 Wi-Fi。

### 方式三 · 通过 Gemini 自定义应用回传

1. 检查 [Google 自定义应用资格和地区说明](https://support.google.com/gemini/answer/17209137?hl=en)。Google 当前列有美国、年满 18 岁、个人账号、历史记录开启和英语等要求。没有该入口时请使用前两种方式。
2. 开启临时通道后，复制合筌界面中的 MCP 地址。在 [Gemini Connected Apps](https://gemini.google.com/apps) 的 Custom apps 添加应用。名称可填 GROUP WORK，使用动态客户端注册。首次配对在网页端完成，随后同一账号的手机端也可使用。
3. 在合筌本地生成一次性配对码，只填入本次 HTTPS 域名的授权页。配对码 10 分钟过期，连续 6 次错误后失效。不要把配对码发给任何模型。
4. 在合筌发起任务，切换「MCP 回传」，将取件指令发给已配对的 Gemini。允许 Gemini 调用 `groupwork_get_task` 和 `groupwork_submit_reply`。Gemini 根据任务号领取问题，生成回答后调用工具送回，无需复制答案。需要从 Gemini 一侧发起，合筌无法通过 MCP 主动唤醒网页或手机上的模型。
5. 在设置中可以撤销配对或关闭通道。撤销 MCP 配对不影响单题二维码，关闭通道会让所有旧链接、授权和配对码失效。通道最多持续两小时，不自动续期。地址变化后需要重新配对。

**网络边界**　借鉴 Infini Remote 的临时 HTTPS、OAuth 和任务回传方式，单独实现任务专用网关。公网仅有任务取回、单次交回答案及所需的授权与协议接口。没有会话列表、文件操作、命令执行和桌面服务。临时令牌只在内存中使用。启用公网后，请求由设置内显示的第三方服务中转并终止 TLS。不要分享敏感内容。服务不会自动安装开机任务。

Windows 的临时通道可用系统 OpenSSH 客户端经 [localhost.run](https://localhost.run/docs/free-tier) 的免密账户连接。程序不使用个人 SSH 配置、身份代理、密钥或密码，固定只转发合筌任务端口，并校验 [官方公布的主机密钥](https://localhost.run/docs/security)。`server/localhost-run.keys` 是服务商的公开主机密钥。请勿更换为来源不明的公钥。

## 首次连接

| 成员 | 连接方法 | 额度与数据 |
| --- | --- | --- |
| ChatGPT | [打开连接设置](http://127.0.0.1:18763/#connect)，选择「ChatGPT 套餐 → 使用 ChatGPT 登录」。在 OpenAI 官方页面选择 Pro 账号，允许 GROUP WORK 使用套餐。授权成功后回到合筌。 | 默认方式，无需 API Key。按授权返回的模型列表选择，受账号及应用额度限制。[管理用量](https://chatgpt.com/settings/usage) |
| ChatGPT 的备选模式 | 切换到「OpenAI API」，输入自己的 API Key 或配置环境变量 `OPENAI_API_KEY`，保存设置。默认模型为 `chat-latest`。 | API 单独计费。程序不会因为套餐限额自动切换方式。 |
| Codex | 检测本机 Codex CLI 及 `codex login status`。如未登录，在 Codex 设置里打开登录终端，完成登录后点「重新检测」。 | 与 ChatGPT 套餐授权分开。使用本机 CLI 对应的账号。 |
| Antigravity | 通过 `agy login --status` 检测登录，用 `agy models` 读取可选 Gemini 模型。可在设置中切换模型。 | 沿用 Google Antigravity CLI 登录及其额度。 |
| Gemini | 使用网页登录或手机应用，支持扫码交接与可选的自定义 MCP 应用。 | 与网页和手机登录的 Google 账号对应，遵循 Gemini 应用用量规则。 |

侧栏「ChatGPT 网页」可直接打开 [chatgpt.com](https://chatgpt.com/)。授权不会导入或同步网页端的历史对话、文件或记忆。登录必须由账号本人确认，切勿把密码、授权码、回调地址或密钥发到群聊。

### 换一台 Windows 电脑

如需备用通道，请安装 [Cloudflare 官方 cloudflared](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)，或从合筌目录运行 `.\win\install-cloudflared.ps1`。脚本校验官方 SHA-256 与发布者签名，安装到合筌专用目录，不自动开启隧道。压缩包不包含该外部程序。

按需安装 [Codex CLI](https://developers.openai.com/codex/cli/) 或 [Antigravity CLI](https://antigravity.google/download)。合筌会检测已有安装。压缩包不包含 Google 和 OpenAI 的 CLI 二进制文件、授权凭据或聊天数据。

在其他电脑上也可以从本目录用 PowerShell 运行 `.\win\install-agy.ps1`。它通过 Google 的发行清单下载最新 agy，校验 SHA-512 和 Google 签名，再放入合筌专用目录。若本机不允许运行脚本，请使用 Google 官方安装方式。需要自行指定 CLI 位置时可设置 `GROUPWORK_CODEX_BIN` 和 `GROUPWORK_AGY_BIN` 为完整可执行文件路径。

## 讨论与协作

- **群聊**支持新建、改名、选择成员及调整顺序。「所有人」发送给已连接成员，Gemini 应用默认需要单独点名。点击成员按钮或输入 `@Codex`、`@ChatGPT`、`@Gemini`、`@agy` 可点名。也支持同时提及本群多位成员。
- **并行回复**会向成员发送相同的近期上下文。**依次接力**会加入这一轮前面已完成的回答。选中多位成员会分别消耗对应的用量。
- **群内点名**指定本轮谁来回答。这些消息和附件仍属于群聊上下文。需要独立讨论时，选择左侧对应成员的**私聊**，私聊与群聊的消息和记忆分开保存。
- **共享记忆**可手动编辑，也可用消息下方的书签把内容加入记忆。每次修改会递增版本号。单次请求会选取近期最多 24 条消息、约 32000 个字符作为历史。更早的内容仍可在本机搜索和导出。
- **项目目录**只用于本地 CLI。默认在空白目录启动。Codex 默认使用只读沙箱，Antigravity 使用规划模式。只有选好可信项目、单独选中 Codex 或其角色并将「只读」改为「允许本轮编辑」后，才为该次调用开启项目写入权限。再次发送或重试会恢复只读。停止生成不会撤销之前已经完成的编辑。
- **附件**支持每条消息附带一个 UTF-8 文本或代码文件，最多 160 KB 和 45000 个字符。ChatGPT 只接收传入的文本、附件内容和会话上下文。它没有本地文件操作工具。
- **快捷键**包括 Enter 发送、Shift + Enter 换行、Ctrl + K 搜索、Ctrl + J 新群聊、Ctrl + B 折叠侧栏。右上角「…」可导出 Markdown。

## 本机数据

全新安装的会话和设置保存在 `%LOCALAPPDATA%\GroupWork`，升级时会自动沿用原有目录和凭据。其中 `chats.json` 包含明文聊天、附件文本和记忆，`config.json` 包含设置和项目路径。请保护这个目录。Windows 上的 `credentials.bin` 使用当前 Windows 用户的 DPAPI 加密。退出 ChatGPT 登录会尝试撤销刷新令牌并清理本地令牌。可以到 [ChatGPT 设置](https://chatgpt.com/settings/usage) 检查和撤销授权。

点击发送时，所选模型会收到对应的上下文。各 CLI 和提供商有各自的数据处理方式。删除合筌记录不会清除服务端或 CLI 另存的记录。请勿把本地管理端口 18763 转发到外网。临时任务通道使用单独的随机回环端口。

## 开发和排查

在装有 [Node.js 24](https://nodejs.org/) 的 Windows x64 电脑上，从源码目录依次运行以下命令。

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
node make-notices.mjs
.\win\build.ps1
.\win\package.ps1
```

运行 `npm.cmd start` 启动开发构建。精简版位于 dist 目录。如需构建便携版，可运行 `.\win\package.ps1 -RuntimeDirectory "D:\NodeRuntime"`，该目录应包含 Windows x64 官方 node.exe 和对应的 LICENSE。建议先核对发行方的 SHA-256。程序只会打包明确列出的运行文件。

- UI 源码位于 `src`，服务位于 `server`，群聊上下文逻辑位于 `shared.mjs`。运行 `npm ci` 后使用 `npm run build` 重新构建前端。在 Windows PowerShell 中运行 `.\win\build.ps1` 可重建启动器。
- `npm test` 用于测试导入、记忆、提及、上下文、流式响应和模拟 OAuth 等流程。默认不需要真实账号。修改解析器后应先运行 `npm run build` 再测试。执行 `合筌.exe --check` 检查 Node.js 和启动文件。
- 如果浏览器显示无法连接，重新打开启动器。若端口 18763 被其他程序占用，可在启动前设置 `GROUPWORK_PORT`。使用同一个数据目录时请只启用一个服务实例。
- 如果没有可选模型，先在「连接设置」检查对应账号，再重新检测。ChatGPT 如果未授予套餐权限，请重新登录，在 OpenAI 官方页面确认允许使用套餐。
- [OpenAI 套餐授权说明](https://developers.openai.com/siwc/token-sharing-open-source) · [推理请求说明](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) · [Codex 非交互模式](https://developers.openai.com/codex/noninteractive/) · [Google agy 非交互模式](https://antigravity.google/docs/cli/headless/)

第三方组件许可见 `THIRD-PARTY.txt`。品牌标识来自 LobeHub Icons，相关商标归各自所有者所有。
