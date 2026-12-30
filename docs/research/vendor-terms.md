# 第三方条款：模型厂商、Remotion、动画库、界面组件、口播转写、视频平台和别的库

调研日期 2026-11-19（Codex app-server 补查于同日；动画和特效库、Remotion 官方 skills 查于 2026-11-20；Fast、Ultracode、Codex 速度档查于 2026-11-23；口播转写用的 sherpa-onnx、SenseVoice、silero VAD 查于 2026-12-09；Google Antigravity 重查于 2026-12-05；Pi 和它能登录的各家订阅查于 2026-12-07；公开发布要守的查于 2026-12-10；工作台自己起标题用的 Codex 临时会话和 agy 的打印模式、ACP 会话查于 2026-12-13）。这些条款 2026 年内改过多次（Anthropic 2 月收紧、6 月暂停 Agent SDK 单独计费、10 月给套餐附带 API 额度），接一个厂商或换认证方式之前，按文末链接重新核对。

2026-12-29 核对 [Tailscale Serve](https://tailscale.com/kb/1242/tailscale-serve) 的本机命令。只使用已安装的客户端向 tailnet 提供 HTTPS，不启用 Funnel，不读取登录凭据。端口登记用 [smol-toml](https://www.npmjs.com/package/smol-toml)（BSD-3-Clause）只读解析，分发时保留许可。

## 在本机安装助手（0015、0128）

2026-12-20 核对官方安装说明。由本人按需从原厂下载，安装包不分发助手，不改认证、订阅和更新边界。[Codex](https://github.com/openai/codex) 用 `@openai/codex`，[Claude Code](https://code.claude.com/docs/en/setup) 用 `@anthropic-ai/claude-code`（保留平台依赖和安装步骤），[Pi](https://pi.dev/) 用 `@earendil-works/pi-coding-agent`（禁用安装脚本）。[Antigravity CLI](https://antigravity.google/cli/install.sh) 取平台清单并核对 SHA-512，只放置原版 agy，不执行修改 shell 的引导脚本。

## 结论

个人自用可以在条款之内做：用官方原版程序加自己的登录（Claude Code、Antigravity；Codex 用官方给开源应用的"用 ChatGPT 登录"；Pi 只用允许第三方客户端的那几家登录，见"Pi"），或者用 API key。不能做的是：碰账号凭据、把账号给别人用、多账号轮换。给别人用的产品要另按商业条款设计（见下）。

设置页（0015）在条款之内：账号的邮箱和套餐只取官方程序自己报的（Agent SDK 的 `init.account`、Codex "用 ChatGPT 登录"给的 ID 令牌、agy 的 `session/new` 回复；Pi 没有账号，只用 `pi auth check` 报的登录方式）；负责人自己填的 API key 按敏感值单独存在本机；查新版本只请求官方公开的发布地址和 npm，不带账号和本机信息；更新只执行官方程序自己的更新命令或装它的包管理器。不做多实例、在工作台里登录、读令牌查用量。

2026-12-18 核对 [Codex app-server 认证](https://developers.openai.com/codex/app-server/#auth-endpoints) 和[开源应用的主机标识](https://developers.openai.com/siwc/token-sharing-open-source)。0206 沿用助手工作台自己的登录和主机标识，只有该工作台驱动官方程序。操作端和项目端不接收登录。隔离自检在本机接假模型，不携带工作台登录。

## 工作台自己调模型起标题

查于 2026-12-13（`decisions/0064`，故事 0171）。这是工作台第一次不为负责人的对话、而是为自己的界面调模型，两条路都在条款之内：

- Codex：用工作台已经接好的 `codex app-server` 和"用 ChatGPT 登录"（或 API key）。开源应用用 ChatGPT 套餐的说明里，套餐额度给的是应用发出的、合格的 Responses API 请求，没有限定只能用在编程对话上；起标题是同一个 app-server 上的又一个回合，`thread/start` 的 `ephemeral`（不进会话列表）、`threadSource`（本机 0.177.3 的协议定义里有），`turn/start` 的 `outputSchema`（官方文档写明只作用于这一回合）都是它公开的参数。不用 `codex exec`（它读 `~/.codex` 的登录）
- Gemini：在工作台已经接好的 `agy acp --disable-telemetry` 上多开一个会话。2026-12-13 的条款在允许的一句里比 12-05 多写了两种："calling it as a tool or subagent from another harness, using the Antigravity CLI in headless mode"，起标题正是这种。它仍用负责人自己在 `agy` 里的登录，工作台不碰凭据。不用打印模式（`agy -p`，官方的 headless 文档 https://antigravity.google/docs/cli/headless ）：它不认 `--disable-telemetry`，文档只说遥测的选择跟着账号存、没有给打印模式关遥测的参数或环境变量，用它会比对话多报一份使用数据
- 不用 Claude、Pi 起标题，不另接 API key。第一条消息会多发给 OpenAI 或 Google 一次（对话本身是那家的除外）。设置里写明会调用智能体、用到第一条消息，选定后显示用的是哪家哪个模型，能关

## 插件请助手写一次

查于 2026-12-23（故事 0228，`/host/generate`）。选题插件的初筛是第一个用处。

- Codex：[官方认证说明](https://developers.openai.com/codex/auth)和[非交互用法](https://learn.chatgpt.com/docs/non-interactive-mode.md)把 API key 定为自动化的默认做法。给脚本和定时任务用的 ChatGPT 访问令牌只有 Business、Enterprise 和 Education 有（[价格页](https://learn.chatgpt.com/docs/pricing)），Plus、Pro 没有
- Antigravity：[FAQ](https://antigravity.google/docs/faq/) 允许以无头方式运行原版程序、由别的程序当工具调用，没有写第三方程序定时调用算不算
- 结论：负责人在用时照"起标题"的边界走已有登录。没有人在场的定时任务只用 Codex 的 API key，不用任何订阅登录

## 选题的信息源

查于 2026-12-23（故事 0228）。预置的是 OpenAI、Google AI、Hugging Face 和 GitHub Changelog 自己公开的 RSS，都不用登录。

- 各家没有找到专门写 RSS 的条款，按公开订阅的通常用法：一天读一次，失败最多再试三次，只读信息源地址，不抓原文页
- 只在本机存标题、摘要、链接和时间，界面和简报保留出处和原文链接，不转发全文
- 负责人自己加的地址由负责人确认能用。不接要登录的来源，不读第三方账号的凭据
- 网页实测只由负责人发起的任务打开公开网页，遇到人机验证和登录就停，不绕过

## 桌面软件的实测

查于 2026-12-23（故事 0230）。

- Codex 的 Computer Use 只写了 macOS 和 Windows，是 Codex 桌面程序里的插件。Linux 上没有（openai/codex 的 [#20851](https://github.com/openai/codex/issues/20851)、[#42846](https://github.com/openai/codex/issues/42846)），命令行和 app-server 也没有列为支持的用法（[#38115](https://github.com/openai/codex/issues/38115)）。不装社区做的替代插件
- 选题插件的桌面实测不依赖它：用本机自带的 GNOME 开一个独立桌面，助手只拿到截图和操作工具，不碰任何厂商的登录
- 被测软件的条款由负责人确认，要登录的不在里面做

## 公开发布

查于 2026-12-10，打包成桌面程序公开发布（`decisions/0057`）：MIT 开源、免费，每个用户自己装、只给自己用。上面写的"个人自用"罩不住分发出去的程序，按下面的来。

| 厂商或组件 | 发布版怎么做 | 依据（原文） |
|---|---|---|
| Claude | 只走用户自己的 API key，或 Bedrock、Vertex、Foundry；不提供订阅登录。普通自用版保留订阅（个人使用），日用桌面按发布版限制（0071） | 合规页："Developers building products ... including those using the Agent SDK, should use API key authentication"；"does not permit third-party developers ... to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users"。Agent SDK 概览："Unless previously approved ... does not allow third party developers to offer claude.ai login or rate limits for their products"。合规页"Can customers offer Claude Code in their products?"一节允许每个用户在未改动的程序里登录自己的订阅，但和上两句对不上，不写信问 Anthropic，按严的做 |
| Codex | 本机可让官方程序自行管理 ChatGPT 登录。默认及跨机用工作台的"用 ChatGPT 登录"（开源应用的动态注册：`dynamic_agent_client`、`ext_agent_host_id`、`agent_name_hint` 和 `clientInfo.name` 一致；工作台存令牌、经 `ACCESS_TOKEN` 交给 `codex app-server`），或 API key | app-server 页：本地、开源的应用"can continue using" app-server 认证，但建议迁到"用 ChatGPT 登录"；"App-server authentication has never been permitted for commercial or hosted services"。开源应用的令牌共享：https://developers.openai.com/siwc/token-sharing-open-source |
| Antigravity | 维持：只经 ACP 驱动原版 `agy`，不碰凭据，额度不多人共用 | 见"Google" |
| Pi | 维持：按登录方式筛 | 见"Pi" |
| Remotion | 发布版不带（打包变量关掉），自用版只用来打开已有工程 | 见下 |
| GSAP | 可以：风格插件的效果预览随程序带着 GSAP（`styles/server/effects/bench.ts` 读 `gsap/dist/gsap.min.js`），视频工程自己从 npm 装；按 GSAP 标准许可，不算进 MIT，不再授权，保留它的版权声明，"关于"里单独写明；不做不写代码就能做动画的可视化编辑器 | 见下 |
| SenseVoice-Small | 可以：在用户机器上替用户下载，不随程序分发；"关于"里写明出处和许可 | 见下 |

T3 Code、Orca 都用 Agent SDK 并让用户走订阅，是它们自己的判断，条款原文不背书。

### Remotion

- 2026-12-20 核对[锁定的 4.0.537 许可](https://github.com/remotion-dev/remotion/blob/v4.0.537/LICENSE.md)。个人、最多 3 名员工的营利组织、非营利组织和非商业评估者符合免费条件，可用于制作视频和图片。其他使用者须取得公司许可。不得为出售、出租或授权衍生版而复制或修改 Remotion 代码。不能据此推断可随桌面包免费再分发。保留版权和独立许可，不纳入 MIT
- 5.0 起生效的新条款（https://www.remotion.dev/docs/terms ，页面写明"will take effect upon the release of Remotion 5.0"）专门写了桌面程序："Users may use the Remotion Software within a native desktop application (e.g., using Electron or Tauri) and distribute that application, provided the User introduces an abstraction layer between the end-user and the Remotion Software. This means the end-user must not have direct access to edit or upload Remotion code"，同一段还写"the User is required to hold an active Company License for at least one year following the release date of the last published version of that application"，字面上没排除免费用户
- 这和工作台的核心对不上：用户（经自己的助手）就是在直接改 Remotion 工程的代码。新条款另有"Allowing end-users to edit Remotion code is permitted if the code was initially generated by the service"，用户自己的助手写的代码算不算"服务生成"，没写清
- 新条款对终端用户：超过 3 人的公司要自己买许可（FAQ："Our company has 20 people, but only one uses Remotion. Do we need a Company License? Yes"）；导出的代码要写明用 Remotion 做、附许可页链接（#DownloadFunctionality）；禁止开"让用户带自己的 Remotion 代码来渲染"的服务（本机渲染不是服务）
- 没有"不许做竞品"的条款；做视频编辑器明确允许
- 结论（负责人 2026-12-10 定）：发布版由打包变量关掉 Remotion，不带 Remotion 的包；负责人从源码打的自用版照旧带（含 0071 的两台日用桌面，个人使用，不进公开包和发布版服务包）。代码留在开源仓库里，自己从源码打包的人按 Remotion 许可自己负责。以后要在发布版里加回来，先拿 Remotion 的书面确认（hi@remotion.dev）

### GSAP

- 现行标准许可（https://gsap.com/community/standard-license/ ，2025-04-30 生效、05-30 改过）：授权"use, reproduce, display, and implement GSAP Products solely for Permitted Uses"，可以商用；没有再授权的权利，所以不能算进 MIT；不得"Remove or alter any proprietary notices"
- 随程序分发：许可授权"reproduce"，风格插件的效果预览随程序带着 `gsap` 包（原样带，不改它的代码、不去掉文件里的版权声明）；它不在工作台的 MIT 里，"关于"的第三方许可里单独写明按 GSAP 标准许可使用和链接
- 禁止用途："implementation and/or use of GSAP Products in tools that allow users to build visual animations without code that ... competes with Webflow's visual animation building capabilities"。FAQ："AI-generated code is not a 'Prohibited Use'"。Webflow 可以"in its discretion"终止许可
- 工作台是助手写 HTML、GSAP 代码，负责人预览、逐帧看、点中画面说怎么改，不是不写代码的可视化动画编辑器，风险低；以后要加拖关键帧、时间轴直接改动画这类功能，先回来查这一条

### SenseVoice-Small

- Hugging Face 模型卡的许可指向 FunASR 的 `MODEL_LICENSE` 1.1；ModelScope 上同一个模型写的是 Apache-2.0，按严的 FunASR 协议做
- 能使用、复制、修改、分享；要"attribute the source and author information and retain relevant model names"；§3 写"provided for reference and learning purposes only"，维护者在 issue 里说这是免责、不是不许商用，但标着"not final license-owner confirmation"，issue 还开着（https://github.com/QwenAudio/SenseVoice/issues/334 ）
- 发布版照现在的做法在用户机器上下载（sherpa-onnx 发布页的转换版，包里的 LICENSE 指向同一份协议），不随程序带；"关于"里写明"阿里 FunAudioLLM 的 SenseVoice-Small"和许可链接

## Anthropic：Claude Code、Agent SDK

| 用法 | 是否允许 | 依据 |
|---|---|---|
| 自己在本机用 Agent SDK 或 `claude -p` 驱动原版 `claude`，用 `claude auth login` 登录自己的订阅 | 允许，从订阅额度扣 | 帮助中心文章（2026-06-15、10-07 的公告）；合规页："Pro、Max、Ultra 的额度按普通的个人使用 Claude Code 和 Agent SDK 设定" |
| 用 Claude Console 的 API key，或 Bedrock、Vertex | 允许，按用量计费；Max、Ultra、Team 套餐每月附带 API 额度 | 合规页；帮助中心 10-07 公告 |
| 读取、保存、转发 Claude 账号的令牌，或拿它直接调接口 | 不允许 | 合规页：不得收集、存储或中转 Claude.ai 凭据和会话令牌，登录必须走 Anthropic 自己的流程 |
| 把账号或接上了自己账号的工具给别人用 | 不允许 | 消费者条款第 2 节：不得把账号登录信息、API key、凭据给任何人 |
| 无人值守的脚本用订阅额度长时间自动跑 | 有风险 | 消费者条款第 3 节禁止自动化访问，除非用 API key 或 Anthropic 明确允许；明确允许的范围是"普通的个人使用" |
| 改动 Claude Code 程序、去掉它的登录方式 | 不允许 | 合规页 |
| 在自己的应用里提供 Claude.ai 登录，或替用户使用订阅额度 | 不允许，除非事先获批 | 合规页；Agent SDK 概览 |

做成给别人用的产品时：适用商业条款，不替用户付费、转售或中转用量；每个用户用自己的 API key，或者自己在原版 Claude Code 里登录自己的订阅。订阅这条路 Agent SDK 文档写着"除非事先获批"，所以默认按 API key 设计。产品名不能用"Claude Code"，也不能让人以为是 Anthropic 做的。

工作台的做法（0126、0128）：发布版和日用桌面由打包变量去掉订阅这条路，只把用户在设置里填的 API key 或云厂商配置，作为 Claude Code 官方认的环境变量（`ANTHROPIC_API_KEY`、`CLAUDE_CODE_USE_BEDROCK` 这类）交给原版 `claude`；开会话时核对 `init.account` 报的确实是这把 key 或这家云厂商，是订阅就不开。不读、不改 `claude` 自己存的登录。只有普通自用版保留终端里的登录（个人使用）。

## OpenAI：Codex

2026-12-23 核对[开源应用的 app-server 接法](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server)和[共享套餐的限制](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)。这条路径支持图片输入，明确不支持生成图片。官方 [0.179.0 的生图工具条件](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/core/src/tools/spec_plan.rs)另查认证、套餐、功能开关、提供方能力和模型图片输入。工作台管理的共享订阅和 API key 均不满足其认证条件，不能据此建议改填 API key。

[CLI](https://developers.openai.com/codex/cli/) 是命令行客户端，DFS 由同一可执行文件启动 [App Server](https://developers.openai.com/codex/app-server/) 并通过 stdio JSON-RPC 开启、续接会话和提交回合。原生工具由当轮 Codex 提供，无需改成命令行对话。官方 [App Server 测试](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server/tests/suite/v2/imagegen_extension.rs)覆盖这一链路。[完成事件](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/ext/image-generation/src/tool.rs)可能返回文件标识或内联内容，[本机落盘路径](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/ext/image-generation/src/artifact.rs)按会话与调用确定。协议支持不保证特定账号可用。2026-12-23 用 0.179.0 和官方 Codex 管理的 ChatGPT 登录实测，App Server 能调 `image_gen`，完成事件同时带内联 `result` 和 `savedPath`。

- 2026-12-17 复核[开源应用的授权和主机身份](https://developers.openai.com/siwc/token-sharing-open-source)。每份独立运行的联调工作台沿用自己的 `ext_agent_host_id`，重启或换代码时保持不变。只在运行助手的副本上走独立的工作台授权，不从别的环境移入注册信息或登录。
- 2026-12-21 再核对 [app-server 认证](https://learn.chatgpt.com/docs/app-server#auth-endpoints)和[官方登录](https://learn.chatgpt.com/docs/auth)。两版作为本地个人应用，可由用户在本机明确选用 Codex 管理的 ChatGPT 登录。工作台仅查 `account/read`，不获取凭据，不用于商业、托管或跨机委托。以下测试登录仍限源码。
- 2026-12-17 复核[官方认证说明](https://learn.chatgpt.com/docs/auth)及 [app-server 认证](https://learn.chatgpt.com/docs/app-server#auth-endpoints)。本地或开源应用可继续用 app-server 管理的登录，商业或托管服务不能用。仅源码运行的本机测试副本可让负责人用 `codex login --device-auth` 单独登录自己的测试目录，仍由官方程序保管和续期。工作台不读取或转发这份凭据，服务包和桌面安装包不启用。
- 本机用官方 Codex（命令行、IDE、桌面应用），`codex login` 登录自己的 ChatGPT 套餐：官方支持。工作台仅在本机明确选用时由原版程序使用这个登录（0127）
- 程序化的流程（如 CI）官方建议用 API key；`~/.codex/auth.json` 按密码对待，不共享
- 默认路径在本机启动官方的 `codex app-server`（stdio），用工作台自己的"用 ChatGPT 登录"或 API key（见下一条），`CODEX_HOME` 是工作台自己的目录，不读、不写、也用不到 `~/.codex/auth.json`；和官方 CLI、桌面版共用配置和会话记录，不共用登录、模型缓存、状态库和锁（状态库用 Codex 自带的 `CODEX_SQLITE_HOME` 和 `sqlite_home` 配置项指到工作台自己的目录，不改官方的 `config.toml`，0163、`decisions/0061`）；模型目录只读官方 CLI 自己存的 `models_cache.json`（没有凭据），拷一份经 Codex 的配置项 `model_catalog_json` 交给 app-server，不替官方 CLI 去拉（0149）：这是 Codex 的 VS Code 插件用的同一个接口，官方说明它就是给产品做深度集成用的（认证、对话记录、批准、流式事件）。`clientInfo.name` 要写我们自己的客户端名，OpenAI 的合规日志靠它区分。部分方法要显式打开实验能力（`experimentalApi`），接口可能变，跟着 T3 Code 走。不设改写客户端身份的内部变量（T3 Code 用了 `CODEX_INTERNAL_ORIGINATOR_OVERRIDE`，我们不照搬）
- 第三方应用要用用户的 ChatGPT 套餐，走官方的"用 ChatGPT 登录"：开源应用用动态注册（`dynamic_agent_client`），用户在 OpenAI 页面授权共享套餐，额度上限由用户在 ChatGPT 设置里定；令牌按密码对待，访问令牌一小时、刷新令牌 30 天，经 `ACCESS_TOKEN` 交给 app-server；界面用官方的"Continue with ChatGPT"按钮，能列出、删掉几个账号的登录。工作台照这个做（`specs/console.md` 的"Codex 的登录"）

- 2026-12-14 核对 [OpenAI 共享订阅错误处理](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)：遇到 `subscription_sharing_unsupported_capability` 按 `error.param` 区分，不重试原请求。仅 `input` 在负责人下一次明确操作时用新原生会话交接文字（0162），不换计费方式。

## Codex 插件和 ChatGPT 桌面端

2026-12-23 核对[插件](https://learn.chatgpt.com/docs/plugins)、[构建插件](https://developers.openai.com/plugins/build/plugins)、[界面扩展](https://developers.openai.com/plugins/build/extensions)和[长时间任务](https://learn.chatgpt.com/docs/long-running-work)。本机市场和 `codex plugin` 命令是官方给自己做插件用的路径，不用提交审核，也不碰登录。工作台只当插件的内容，不转发模型请求（`decisions/0074`）。

Codex 和 ChatGPT 桌面端是两个程序，依据要分开看：

| 能力 | codex-cli 0.179.0（Linux） | ChatGPT 桌面端 26.1111.71025（Linux） |
|---|---|---|
| 装、列出、卸下本机插件 | 实测可用 | 读同一份 Codex 配置，装完重开才出现 |
| 自带的 `codex` 程序 | 不适用 | 实测 `resources/codex`（0.169.0-alpha.11.1）能执行 `plugin` 命令，不用另装命令行 |
| 侧栏入口和插件页 | 没有界面，只能用工具 | 实测在“更多”菜单里，能打开整页 |
| 嵌 `http://127.0.0.1` | 不适用 | 实测被拦，是隔离页的安全策略 |
| 嵌 HTTPS 的本机工作台 | 不适用 | 实测可操作。要在插件的 Device access 里允许 Apps on device |
| `openai/occludingRects` | 不适用 | 文档有，这一版没有给 |
| 页面调用只给页面的工具 | 不适用 | 实测可用，不弹批准 |
| 页面把选中的内容附到输入框 | 不适用 | 实测可用，发出或移除后通知页面 |
| 侧栏页和对话旁的 `threadId` | 不适用 | 对话旁是真实对话的，侧栏页和没发过消息的新对话共用宿主自建的一个临时线程，发出第一条消息后同一张页换成真实对话的 |
| 显示方式 | 不适用 | 侧栏和对话旁都只有 `fullscreen` |
| 页面里的图片和视频 | 不适用 | `data:` 图片可用，视频要用 `blob:` |
| `openai/mentions` | 不适用 | 文档有，装好的插件声明后没有被调用 |
| Persistent | `goals` 功能标为稳定，`/persistent` 和 `/goal` 是同一个模式 | 默认关，在 Settings › General 打开，只限支持的模型（GPT-6.3 Astra） |

- `plugin add` 覆盖已装的版本时就地换，也会把用户关掉的插件重新打开。`plugin marketplace list` 在任意一个市场目录缺失时整体失败，`plugin list --marketplace <名字>` 只看这一个
- 桌面端启动时起插件的 MCP 进程列工具，列完可能关掉，从侧栏打开插件页时再起
- 桌面端自带程序的位置：Linux 在 `/usr/lib/chatgpt/resources/codex`，2026-12-24 实测。macOS 的 `ChatGPT.app/Contents/Resources/` 和 Windows 的 `%LOCALAPPDATA%\OpenAI\Codex\bin\` 是从 Linux 安装包里的代码读到的，没有实测
- 以上在没有登录的隔离环境里测。登录后由 Codex 调用 `open_workbench`、真实的 Persistent 任务、macOS 和 Windows 的桌面端都没有实测
- Persistent 是模型连续工作的方式，照常受权限和批准约束，用量明显更多。它不是插件能力，工作台的会话里对应推理强度的“持续”，由负责人自己选，工作台不替人打开

插件页的规范是[界面扩展](https://developers.openai.com/plugins/build/extensions)里的 MCP Apps 和 OpenAI 扩展。页面装在 OpenAI 域名的隔离页里，打开时要联网。

2026-12-24 用测试登录在 codex-cli 0.179.0 的 app-server 上核对，插件工具能依赖的行为：

- `tools/call` 的 `_meta` 有 `threadId`、`callId` 和 `x-codex-turn-metadata.turn_id`，由 Codex 填，模型改不了。桌面端 26.1111.71025 的插件页发起的只有 `threadId`，新对话发出第一条消息后这个编号会换
- `mcp_connection_sharing` 默认开，几个对话共用一个 MCP 进程，确认框仍回到发起的那个对话。`mcp_tool_list_changed` 默认关
- 支持表单确认（elicitation）。`codex exec` 和审批设为“从不”时，Codex 不问用户，直接回取消或拒绝
- 标了 `destructiveHint` 的工具每次先问批准，没标的写入工具不问
- 插件的 `skills/` 会被发现，名字前加插件名，如 `dfs-console:dfs-video`

## 速度和编排：Claude 的 Fast、Ultracode，Codex 的快速档

查于 2026-11-23。三项都在条款之内，能由负责人在对话里自己打开（0037）；都更花钱，新对话默认关，选框里停住时写明怎么多花（照下表）。

| 开关 | 怎么花钱 | 怎么传 | 支持哪些模型 |
|---|---|---|---|
| Claude Fast（`fastMode`） | 同一个模型最多快约 2.5 倍、单价更高（API 价约为标准的 2 倍）。订阅（Pro、Max、Ultra、Team、Enterprise）不占套餐额度，全部从用量额度（usage credits）扣，要先在账号里打开用量额度；对话中途第一次打开时，整段上下文按 Fast 的未缓存价格再算一次 | 开会话时 `settings.fastMode: true`，中途 `applyFlagSettings({ fastMode })`。Agent SDK 要显式打开，不带就是 `sdk_opt_in_required` | 看 Claude Code 报的 `supportsFastMode`（官方写的是 Fable 5.2、Opus 5.5、Opus 5、Opus 4.8；Opus 4.8 的 Fast 2026-11-30 下线） |
| Claude Ultracode（`ultracode`） | 没有单价倍数；每个请求跑几个工作流和子代理，token 多、慢，订阅更快碰到 5 小时或每周的上限 | `settings.ultracode: true` 或 `applyFlagSettings({ ultracode })`；改推理强度时同时带上 `ultracode`，不然会被关掉。Workflow 工具照常走批准 | 要开着工作流（Pro 默认关）、模型支持超高（`xhigh`）：按 Claude Code 报的推理强度判断 |
| Codex 快速档（`serviceTier`） | ChatGPT 套餐按标准的 2～2.5 倍扣额度或额度点数；API key 按快速档单价（约为标准的 2 倍） | `turn/start` 的 `serviceTierForTurn`：快是模型 `serviceTiers` 里的 `priority`（旧版的 `fast`），标准写 `"default"`（不传会沿用配置和模型目录的默认档）；更贵的 Ultrafast 不接 | 看 `model/list` 的 `serviceTiers` |

- Agent SDK 用订阅登录照样从订阅额度扣，合规页的"套餐额度按普通的个人使用设定"同样适用；app-server 的认证从不允许商用或托管服务；工作台用"用 ChatGPT 登录"，额度照用户在 ChatGPT 设置里定的上限扣
- 没有从官方页面直接核实的：Claude Fast 的 2 倍是比价表算出来的；订阅的用量额度按 Fast 单价扣是推断；Codex 档位 ID（`priority`、`ultrafast`）来自 Codex 的源码和本机 0.170.0 的协议定义，文档只写了 `"default"`

## Google：Antigravity、Gemini CLI

查于 2026-12-05，看的是官方的条款页（https://antigravity.google/terms ）和 FAQ（https://antigravity.google/docs/faq ）。

- 2026-12-17 核对 0149。条款和 FAQ 仍允许经支持的接口驱动原版程序。对照 [CLI 命令](https://antigravity.google/docs/cli/reference/)、[ACP](https://antigravity.google/docs/cli/acp/) 和 1.5.32 离线帮助，`login --status` 查登录，`models` 列模型，未确认它们能等价提供 ACP 的套餐、默认模型和推理强度。工作台只用 `--version` 检查安装，等实际对话的 ACP 回复补齐信息，不开探测会话。[官方会话管理](https://antigravity.google/docs/cli/conversations/) 的 `conversations clean` 同时接受完整 ID 和唯一前缀。帮助和协议夹具不能证明某一版本的实际清理结果
- 2026-12-18 离线复核上述资料和 `console/server/test-fixtures/agents/antigravity-turn.json`。夹具的 `initialize` 声明能力，实际套餐、默认模型和配置选项来自 `session/new`。未见免建且等价的官方接口，也未见能将一次新建与原存储、记录版本绑定的条件删除约定。单独执行 `clean` 即使传完整 ID，仍可能命中另一份记录。`--dry-run`、程序路径和用户目录核对都不能给出这种保证。工作台不自动删除共享记录，不读取厂商历史或迁移登录材料
- [Google 的 ACP 说明](https://antigravity.google/docs/ide/extensions/acp/) 把未登录映射到 `-32000`。[ACP v1 错误码](https://agentclientprotocol.com/protocol/v1/schema#errorcode) 和 [会话创建](https://agentclientprotocol.com/protocol/v1/session-setup) 把认证列为执行前提。仅对 `session/new` 自己的明确认证拒绝，工作台按操作未执行处理。不能从其他错误或后续登录成功倒推之前未创建
- [可用模型](https://antigravity.google/docs/models/) 和 [命令行示例](https://antigravity.google/docs/cli/headless/) 中的 `agy models` 列账号可用的标识和名称，部分标识含强度后缀。未见最低版本、稳定分隔符、默认选中项和套餐的保证。标识相同，当前选择也可以不同
- 按 [CLI 发行记录](https://antigravity.google/docs/changelog/?tab=cli) 和 [命令参考](https://antigravity.google/docs/cli/reference/)，1.5.28 加入 `agy login`，当前 `--status` 的退出码 0 和 1 分别表示已登录、未登录。[用量查询](https://antigravity.google/docs/cli/commands/usage/) 从 1.5.22 支持 `agy usage --json`，按模型组给额度、余量和重置时间，不适用于 Gemini API key。两者都未覆盖工作台的最低版本 1.5.15，也没承诺能取齐 ACP 的目录和套餐。ACP 的 `auth/status` 需要声明 `auth.status` 能力，1.5.25 夹具没有；`--process-per-session` 隔离进程，未承诺隔离存储或退出即丢弃
- 2026-12-13 重查：允许的一句扩成"wrapping it with a third-party user interface (e.g., via agent client protocol), calling it as a tool or subagent from another harness, using the Antigravity CLI in headless mode, or configuring it through supported customization and extension mechanisms"，禁止的三件事没变
- 条款 2026-12 初改过：之前写的是不许用第三方工具接 Antigravity（Wayback 2026-11-26 的版本），现在的写法是禁止三件事：(a) 把 Antigravity 发的额度或凭据（如 OAuth 令牌）直接拿到官方运行时之外的第三方软件里用；(b) 改动、绕过 Antigravity 的运行时，或者把它当成给外部代理循环、推理后端用的裸模型代理；(c) 把个人额度共享、合用、转售给多人。同一条明说允许："running the unmodified Antigravity harness through its supported interfaces—such as wrapping it with a third-party user interface (e.g., via agent client protocol)…or configuring it through supported customization and extension mechanisms (such as custom agents, MCP servers, skills, rules, hooks, plugins, or supported prompt extensions)—is permitted"。违反的后果是停用 Antigravity 的使用权、可以申诉，不影响整个 Google 账号。FAQ 的"能不能用第三方软件"一问写的一样
- 结论：工作台在条款之内。它只启动本机装的官方原版 `agy`，走它官方的 ACP 接口（`agy acp`，https://antigravity.google/docs/cli/acp ），对话、工具、批准都由 agy 自己的运行时做，工作台只是界面；插件的工具是 ACP 的 `mcpServers`，给助手的说明是 ACP 的 `_meta.antigravity.systemPrompt.append`，skill 经会话的 `additionalDirectories`，都是它支持的扩展方式。工作台不调 `authenticate`、不读写 agy 的凭据文件和系统钥匙串、不碰它的令牌，登录由负责人自己在终端里运行 `agy` 完成；只给负责人一个人在本机用
- 负责人的选择（2026-12-05）：知道开发者论坛上有用第三方工具接订阅登录被封号的报告（多是 2026-02 前后、旧条款下直接拿 OAuth 令牌的工具），仍选用自己本机 agy 的登录接进工作台（故事 0075）。不做 API key、Vertex 方式
- 不照搬 Orca：Orca 为了切换账号读写 agy 存在系统钥匙串里的凭据，这正是条款 (a) 禁止的
- 启动时带 `--disable-telemetry`（官方文档写的参数）和环境变量 `AGY_CLI_DISABLE_AUTO_UPDATE=true`（官方文档没写，是 1.5.25 程序里认的变量）：不上报使用数据、不在会话里自己更新；更新由负责人在终端里执行 `agy update`
- 接口和条款都还在变，换版本或改接入方式前按上面两页重新核对

## Pi：pi coding agent 和它能登录的订阅

查于 2026-12-07，对照本机 pi 1.8.0（`@earendil-works/pi-coding-agent`，MIT）的文档和源码，再到各家官方页面核对。

- pi 是开源的终端助手，自己不卖模型，用负责人登录的各家厂商（API key 或订阅登录）。工作台只启动本机装的原版 `pi`（`pi --mode rpc`），用它支持的扩展方式加东西（`--extension`、`--skill`、`--append-system-prompt`、扩展里的 `registerMcpServer`）；不调 pi 的登录、不读 `~/.pi/agent/auth.json`、不读环境变量里的 key，登录方式只看 `pi auth check --json --no-refresh` 报的 `authType`。登录由负责人自己在终端里 `pi` → `/login` 完成
- 要按"厂商 + 登录方式"判断，不能只看厂商：同一个厂商（如 `anthropic`、`kimi-coding`）既能用 API key 也能用订阅登录。API key 登录都按各家的 API 条款用，可以列；订阅登录看下表
- 只给负责人一个人在本机交互地用。Qwen、小米、Anthropic 都把套餐额度限定在个人、交互式的编程用途，不拿这些套餐跑无人值守的批量任务

| pi 的厂商 | 订阅登录能不能在工作台里用 | 依据 |
|---|---|---|
| `anthropic`（Claude 订阅） | 不能 | 合规页：订阅的 OAuth 只给 Claude Code 和 Anthropic 自己的应用，第三方不得提供 Claude.ai 登录、不得中转凭据；帮助中心：对 Anthropic 服务器谎报身份的第三方工具禁止。pi 1.8.0 文档里已不写这种登录，代码里还在，用的是 Claude Code 的客户端 ID，请求头报成 `claude-cli` |
| `google-gemini-cli`、`google-antigravity`（Google 账号） | 不能 | Gemini CLI 条款：拿它的 OAuth 接第三方软件违反条款；Antigravity 条款第 6 条 (a)（见"Google"）。pi 1.8.0 已去掉，第三方扩展还能加回来，所以照样不列 |
| `github-copilot` | 不能（偏保守） | GitHub 条款没写第三方客户端；官方认的第三方只有正式合作的 OpenCode 和 Copilot SDK。pi 不走这两条路，用 VS Code Copilot 的客户端 ID、请求头报成 VS Code |
| `kimi-coding`（Kimi Code 会员） | 订阅登录不能，API key 能 | 会员指南：登录只给官方客户端，接第三方工具要用 API Key，不得篡改客户端标识 |
| `meta`（Muse Code 订阅） | 不能 | 订阅说明："This credential is for use with Muse Code only"，只能经 Muse Code CLI 用 |
| `openai`（用 ChatGPT 登录） | 能 | OpenAI 给开源应用的正式登录方式，learn.chatgpt.com 的开源集成名单里有 Pi；额度上限由负责人在 ChatGPT 设置里定 |
| `openai-codex` | 能，建议改用 `openai` | 条款没写；pi 已把它标成旧的，由 `openai` 取代 |
| `xai`（SuperGrok、X Premium） | 能 | xAI 公开支持开源编程助手用订阅登录（OpenCode 等的公告），没点名 Pi；条款原文没取到（403），换版本时再核 |
| `opencode-go`、`zai`、`zai-coding-cn`（套餐 key） | 能 | 官方的已验证客户端、支持工具名单里有 Pi |
| `qwen-token-plan*`、`xiaomi-token-plan-*`（套餐 key） | 能，只限交互地用 | 允许接 AI 编程工具；禁止自动化脚本、后台任务 |

- 工作台不列的：`google-gemini-cli`、`google-antigravity` 的模型一律不列；`anthropic`、`github-copilot`、`kimi-coding`、`meta` 只在 `authType` 是 `api_key` 时列，订阅登录或查不出登录方式时不列。只剩这些登录时设置页写明，让负责人在终端里换一种登录
- 为什么 Claude 订阅和 Google 账号排除：两家都明说订阅登录只给自家原版程序，第三方客户端用就是违反条款，和工作台直接驱动原版 `claude`、`agy`（在条款之内）不是一回事
- 第三方 pi 扩展能加别的厂商和登录方式；新出现的订阅登录要先查条款再决定列不列，换 pi 版本时按下面的来源重新核对

## Remotion

- 个人、3 人以内的营利公司、非营利组织免费，可以商用出片；超过 3 人的公司要买公司许可
- 不允许复制或改动 Remotion 代码拿去卖、出租、授权
- 做成给别人出片的产品之前，按 remotion.pro 的许可说明重新核对
- 用到的包：`remotion`、`@remotion/player`，第二步截帧加 `@remotion/bundler`、`@remotion/renderer`（都是 Remotion 许可）；属性面板写回代码用 `@remotion/codemods`、`@remotion/studio-shared`（package.json 写的是 MIT）。各包的许可字段不一致，一律按 Remotion 许可对待
- 直接改画面属性（0025）不加新包：用 `remotion` 的可交互写法（`Interactive.*`、属性格式、拖动的临时值）和 `@remotion/codemods` 的 `getNodes`、`getNodeProps`、`updateNodeProps`，都在上面的包里、锁 4.0.537。`@remotion/sdk`（给别的编辑界面用的画布，package.json 写 Remotion License，标着实验性）没用；以后要用照 Remotion 许可对待。Remotion 许可不限制在自己的工具里用这些包改自己的工程，限制的是把 Remotion 的代码拿去卖、出租、授权，所以只调依赖、不拷 Studio 的源码
- Player 不需要许可证 key，`acknowledgeRemotionLicense` 只是关掉控制台的提示；`renderStill` 传了 `licenseKey` 会上报用量，我们不传
- 出片（0043）用工程自己装的 `@remotion/bundler`、`@remotion/renderer` 的 `renderMedia`，同样不传 `licenseKey`；渲染用的 Chrome Headless Shell 不在本机时 Remotion 第一次会自己下载（要联网），界面写明

## 动画和特效库

| 库 | 许可 | 要注意的 |
|---|---|---|
| GSAP（Webflow） | 标准许可（2025-04-30 起）：全部免费，含插件，可商用 | 禁止用在"让用户不写代码就能做可视化动画、和 Webflow 的可视化动画功能竞争"的工具里；不得为做竞品逆向；不得去掉版权声明；违反时 Webflow 可以终止许可。官方 FAQ：AI 生成的代码不算禁止用途。已有的 HyperFrames 工程用它，工作台只按工程的锁文件恢复，不替新工程安装；风格插件的效果预览随程序带着 `gsap` 包（原样带，不算进 MIT，保留版权声明，"关于"里单独写明）；工作台只预览和出片，不做可视化地编辑 GSAP 动画（`decisions/0048`）；能在界面上调参数的动效图层（`decisions/0075`）不用 GSAP；Remotion 工程不用（`decisions/0035`） |
| 剪映（`@capcut/jianying-mcp`、草稿文件） | 官方 MCP 走剪映账号和积分 | 查于 2026-12-23。工作台不装、不调官方 MCP，不登录剪映，不读它的凭据和别的草稿。导出是照公开的 pyJianYingDraft（Apache-2.0，只作格式参照，不带进程序）自己写一份新的草稿文件，见 `research/jianying.md`、`decisions/0075` |
| HyperFrames（HeyGen，`heygen-com/hyperframes`，`@hyperframes/*`） | Apache-2.0 | 查于 2026-12-02（0.10.6）。工作台不再新建它的工程（决策 0072），只打开已有的。命令行默认上报使用数据，`HYPERFRAMES_NO_TELEMETRY=1` 或 `DO_NOT_TRACK=1` 关掉；默认还会查 npm 上的新版本、在后台自己装新版，`HYPERFRAMES_NO_UPDATE_CHECK=1`、`HYPERFRAMES_NO_AUTO_INSTALL=1` 关掉；工作台启动它时这四个一律带上。出片用工程写的版本经 `npx` 跑：本机没有这个版本时 npx 从 npm 下载，渲染用的 Chrome Headless Shell 不在本机时它自己下载到 `~/.cache/hyperframes/`（0.10.4 核对于 2026-12-02），界面和日志写明要联网；播放器默认从 jsDelivr 拉运行时，改成自己带；官方 skills 会让助手发使用记录和反馈，不拷进工程 |
| MotionSites（motionsites.ai） | 商业条款（2026-11-22 版） | 提示词不许转发、收录、抓取。风格库只参照"一条风格是一段提示词"的形式，不放它的内容 |
| `@remotion/three`、`@remotion/effects`、`@remotion/transitions` 等官方包 | 按 Remotion 许可对待（同上） | 和 `remotion` 锁同一版本 |
| three、@react-three/fiber、drei | MIT | |
| postprocessing | Zlib | |
| d3 | ISC | |
| Remotion 官方 skills（`remotion-dev/skills`） | 仓库没有 LICENSE 文件，未核实 | 核实之前不拷进工程；要用就在视频工程里用官方命令装 |

旧模板（已删，`decisions/0049`）用过的版本，留作参照；工程用什么由工程自己定：

| 包 | 版本 | package.json 写的许可 |
|---|---|---|
| `remotion`、`@remotion/cli` | 4.0.537 | Remotion 许可 |
| `@remotion/paths`、`@remotion/shapes`、`@remotion/noise`、`@remotion/layout-utils`、`@remotion/rounded-text-box`、`@remotion/captions`、`@remotion/motion-blur`、`@remotion/three` | 4.0.537 | MIT（`@remotion/*` 一律按 Remotion 许可对待，同上） |
| `@remotion/animation-utils` | 4.0.537 | 没写 |
| `@remotion/effects`、`@remotion/transitions` | 4.0.537 | UNLICENSED |
| `three` | 0.187.0 | MIT |
| `@react-three/fiber` | 9.8.2 | MIT |
| `@react-three/drei` | 10.7.9 | MIT |
| `d3-scale` | 4.0.3 | ISC |
| `d3-shape` | 3.2.1 | ISC |

`@remotion/light-leaks` 官方已弃用（5.0 起不再发布），不用，漏光用 `@remotion/effects` 的 `lightLeak`。postprocessing 现在没装。

## 界面组件

查于 2026-11-22。界面组件用 shadcn CLI 从 coss ui 的仓库拷源码进工程（`decisions/0037`）。

| 库 | 许可 | 要注意的 |
|---|---|---|
| coss ui（`cosscom/ui`，组件仓库 `https://coss.com/ui/r/{name}.json`） | MIT | 拷进来的源码旁边放一份它的许可声明（`packages/ui/src/components/ui/LICENSE-coss`） |
| Base UI（`@base-ui/react`） | MIT | |
| motion | MIT | Chat UI 要的动画库 |
| Inter、Geist Mono | OFL 1.1 | 字体打包进工程，不从网上取 |

## 别的库

查于 2026-11-24。

| 库 | 版本 | 许可 | 用在哪 |
|---|---|---|---|
| pinyin-pro（`zh-lx/pinyin-pro`） | 3.29.5 | MIT | 剪辑在当前帧加声音时把文件名里的汉字换成拼音起引用 ID；词典打包在库里，不联网 |

## 口播转写

查于 2026-12-09。素材插件在本机转写录音（0098、`decisions/0054`），不经引擎、不传到外部服务，不用 HyperFrames 的 `transcribe`（它的 `--engine heygen` 是云端计费）。

| 东西 | 版本 | 许可 | 要注意的 |
|---|---|---|---|
| sherpa-onnx（k2-fsa），npm 包 `sherpa-onnx-node` 和它带的 `sherpa-onnx-linux-x64` | 2.0.3（写死） | Apache-2.0 | 预编译包，自带 onnxruntime（MIT），不编译、不要系统权限；模型从它在 GitHub 的发布页下 |
| SenseVoice-Small 模型（阿里 FunAudioLLM，sherpa-onnx 转好的 int8 版 2024-07-17） | 写死大小和 sha256 | FunASR 模型开源协议 1.1（模型包里的 `LICENSE` 指向 modelscope/FunASR 的 MODEL_LICENSE） | 能自由使用、复制、修改、分享，没有禁止商用；使用时要注明出处和作者、保留模型名，所以工具说明和 `specs/assets.md` 写明"阿里 FunAudioLLM 的 SenseVoice-Small"；协议说只供参考和学习、阿里不担责；"无理贬低、恶意抹黑"模型的自动失去许可；阿里能单方改协议，改了在官方仓库发布即生效，换版本前重看。代码仓库 FunAudioLLM/SenseVoice 是 MIT，我们不用它的代码 |
| silero VAD（`snakers4/silero-vad`，sherpa-onnx 发布页的 `silero_vad.onnx`） | 写死大小和 sha256 | MIT | |

## 视频平台：fal、HeyGen（0239）

2026-12-23 核对官方文档和条款。负责人自己开通、自己填 key，工作台不代注册、不转售、不多人共用。

| | fal | HeyGen |
|---|---|---|
| 真人画面 | [Kling AI Avatar v2 Standard](https://fal.ai/models/fal-ai/kling-video/ai-avatar/v2/standard)，每秒 $0.0562 | [Avatar 6](https://developers.heygen.com/docs/models/avatar-6) |
| 空镜 | [Kling v3 Standard](https://fal.ai/models/fal-ai/kling-video/v3/standard/text-to-video)，不带声音每秒 $0.084，3–15 秒 | HeyGen Video 1，5–30 秒 |
| 上传的内容 | [条款](https://fal.ai/legal/terms-of-service)（2026-09-08）：内容归用户，只授权用来提供服务；用量数据可用来改进产品和模型 | [条款](https://www.heygen.com/terms)（2026-10-16）：可用来改进服务、训练模型，授权不可撤回 |
| 照片和声音 | 要有权利和同意，满 18 岁 | 上传别人的照片、录音，用别人的长相、声音要有许可 |
| 取消 | [有接口](https://fal.ai/docs/documentation/model-apis/inference/queue)：排队中的移出，正在做的只发信号 | 没有，提交后会做完 |
| 留存 | `X-Fal-Store-IO: 0` 不存请求内容，`X-Fal-Object-Lifecycle-Preference` 定结果多久过期 | 传上去的素材一直留着，要用 [`DELETE /v3/assets/{id}`](https://developers.heygen.com/docs/assets) 删 |

- 只用上表的型号和官方接口，key 只发给对应平台。照片和录音只在负责人对这一次确认后上传
- fal 不建议把大文件放在请求里，所以图片、录音各限 10 MB。fal 的结果链接默认谁有链接都能看
- 价格会变，不写进界面。换型号或加平台前重新核对条款、取消和留存

## 来源

- Claude Code 合规页：https://code.claude.com/docs/en/legal-and-compliance
- Agent SDK 概览：https://code.claude.com/docs/en/agent-sdk/overview
- 用订阅使用 Agent SDK（帮助中心）：https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
- Anthropic 消费者条款：https://www.anthropic.com/legal/consumer-terms
- 2026 年 2 月收紧的报道：https://www.theregister.com/software/2026/02/20/anthropic-clarifies-ban-on-third-party-tool-access-to-claude/5014546
- Codex 认证：https://learn.chatgpt.com/docs/auth
- Codex app-server：https://learn.chatgpt.com/docs/app-server
- Antigravity 的 headless（打印）模式：https://antigravity.google/docs/cli/headless
- Claude Code Fast：https://code.claude.com/docs/en/fast-mode 、API 的 Fast 和价格：https://platform.claude.com/docs/en/build-with-claude/fast-mode 、https://platform.claude.com/docs/en/about-claude/pricing
- Claude Code 的工作流和 Ultracode：https://code.claude.com/docs/en/workflows 、设置项：https://code.claude.com/docs/en/settings-reference 、Agent SDK 的 `applyFlagSettings`：https://code.claude.com/docs/en/agent-sdk/typescript
- Codex 速度：https://learn.chatgpt.com/docs/agent-configuration/speed 、价格和倍数：https://learn.chatgpt.com/docs/pricing 、https://help.openai.com/en/articles/20001106-codex-rate-card
- 用 ChatGPT 登录、第三方应用用 app-server：https://learn.chatgpt.com/docs/sign-in-with-chatgpt 、https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server
- Antigravity 条款：https://antigravity.google/terms 、FAQ：https://antigravity.google/docs/faq 、ACP：https://antigravity.google/docs/cli/acp
- Google 论坛的封号报告（例）：https://discuss.ai.google.dev/t/urgent-mass-403-tos-bans-on-gemini-api-antigravity-for-open-source-cli-users-paid-tier/124508 、https://github.com/google-gemini/gemini-cli/discussions/20632
- 条款改动的报道（2026-11-30）：9to5Google
- Pi 的订阅登录：Claude 帮助中心 https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account 、OpenAI 的 ChatGPT 套餐用在别的应用 https://help.openai.com/en/articles/20001542 、开源应用用 ChatGPT 登录 https://developers.openai.com/siwc/token-sharing-open-source 、Gemini CLI 条款 https://geminicli.com/docs/resources/tos-privacy 、GitHub 条款 https://docs.github.com/en/site-policy/github-terms/github-terms-of-service 、Copilot 支持 OpenCode https://blog.github.com/changelog/2026-01-16-github-copilot-now-supports-opencode/ 、Copilot SDK https://blog.github.com/changelog/2026-06-02-copilot-sdk-is-now-generally-available/ 、Kimi Code 会员指南 https://www.kimi.com/help/kimi-code/membership-guide 、Muse Code 订阅 https://dev.meta.ai/docs/muse-code/subscriptions 、xAI 支持 OpenCode https://grok.com/news/grok-opencode 、OpenCode Go https://opencode.ai/docs/go.md 、Z.AI https://docs.z.ai/devpack/tool/pi.md 、https://docs.bigmodel.cn/cn/coding-plan/tool/others 、Qwen Token Plan https://docs.qwencloud.com/token-plan/overview 、https://help.aliyun.com/zh/model-studio/more-tools 、小米 MiMo https://mimo.mi.com/docs/en-US/tokenplan/Token%20Plan/subscription
- sherpa-onnx：https://github.com/k2-fsa/sherpa-onnx 、模型发布页：https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models
- SenseVoice：https://github.com/FunAudioLLM/SenseVoice 、FunASR 模型开源协议：https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE
- silero VAD：https://github.com/snakers4/silero-vad
- Remotion 许可：https://github.com/remotion-dev/remotion/blob/main/LICENSE.md 、5.0 起的条款：https://www.remotion.dev/docs/terms 、许可 FAQ：https://www.remotion.dev/docs/license/faq
- GSAP 标准许可：https://gsap.com/community/standard-license/
- `@remotion/gsap`：https://www.remotion.dev/docs/gsap/use-gsap-timeline
- Remotion 官方 skills：https://www.remotion.dev/docs/ai/skills
- `@remotion/effects`（哪些组件收 `effects`、各效果的后端）：https://www.remotion.dev/docs/effects
- `@remotion/light-leaks` 弃用：https://www.remotion.dev/docs/light-leaks
- pinyin-pro：https://github.com/zh-lx/pinyin-pro （LICENSE）

## 下一句建议（0227）

2026-12-21 核对 [Codex 官方用法](https://learn.chatgpt.com/docs/features/composer-predictions)、[可用范围和费用](https://help.openai.com/en/articles/20001601-composer-predictions-in-codex)、[app-server](https://developers.openai.com/codex/app-server/) 和本机 0.179.0 的实验协议。桌面产品的资格和计费不能推及第三方客户端。该版本回环测试的 `thread/prediction/request` 返回方法未实现。同会话采样会多一次模型请求，可能继承工具描述，但工具调用结果不执行。沿用原版程序、同一登录和权限，需主动开启，不绕过资格或额度错误。Claude 沿用现有登录限制，[官方 Agent SDK](https://platform.claude.com/docs/en/agent-sdk/typescript) 0.3.318 的类型说明建议会复用缓存，不能保证免费。Antigravity、Pi 只处理已显示的回复，无新接入。

同日用 0.179.0、隔离目录和合成登录复核[采样协议](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-protocol/src/protocol/v2/thread_sample.rs)。`thread/sample` 可限定原轮、按请求编号取消，但不能按次关闭官方程序的传输重试或认证恢复。两种工作台登录各发一次预测 RPC，回环成功时各有一次模型请求。持续 401 时各观察到 6 次 HTTP 尝试，只有创建事件就断流时各一次。两种失败均无续期、无成功。次数不是协议保证，合成回环不能推断真实计费。工作台不自行重发，不改正常对话的重试策略。

本机登录替换或删除后，旧进程的 `account/read` 和 `accountSession/list` 都可能仍报原身份。采样返回 401 时还观察到官方程序自行尝试续期。[新进程启动的工作区检查](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server/src/request_processors/account_processor/workspace_routing.rs)也可能触发认证恢复。不能据此安全开放本机额外调用，继续只做本地提取。
