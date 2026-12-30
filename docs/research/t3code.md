# T3 Code：远程连接和接入多种 agent

调研日期 2026-12-02，`pingdotgg/t3code` 提交 84b81a0；Antigravity 的接法查于 2026-12-05，提交 2fe9f9329；Pi 的接法查于 2026-12-07，提交 7e868f302（MIT，只管源码，名字和标志另有商标条款，公开的分支要换名）。源码放在 `references/t3code/`，不进 git：`git clone --depth 1 https://github.com/pingdotgg/t3code.git references/t3code`。只读，不在里面安装和运行。

## 整体

- 一个 Node 服务跑在放代码的机器上（他们叫 environment），独占 agent 进程、文件、git 和状态；网页、桌面、手机都是薄客户端，通过鉴权的 HTTP 和 WebSocket 控制它。客户端断开不影响正在跑的轮次，重连后从服务端取状态
- 服务端用事件溯源：命令 → 事件 → 投影；每一轮结束打一个隐藏的 git ref 当检查点，用来看 diff 和回退

## 远程连接

2026-12-29 核对 [f6f454db 的 Tailscale 接口](https://github.com/pingdotgg/t3code/blob/f6f454db7a40501a3026dfb6f5ba86e9933a092d/packages/tailscale/src/tailscale.ts)。Serve 端口默认 443，其他端口写进 HTTPS 地址，撤销时用 `--set-path` 指定路径。DFS 只管理当前主机的工作台根路径。

2026-12-17 核对至 `10279db9a`。T3 Connect 的一小时会话由中继重新签发，转直连配对时把配对码绑到会话密钥。机器间的连接和 Codex 的登录仍各自管理，工作台联调不经中继。

| 方式 | 怎么到达 | 谁能进 |
|---|---|---|
| 局域网、Tailscale | 直连地址；Tailscale 用 `tailscale serve` 提供 HTTPS | 一次性配对链接（可扫二维码），换成这台设备的会话 |
| SSH | 桌面端管理的 SSH 隧道 | 同上 |
| T3 Connect | 自建中继：Clerk 账号 + Cloudflare Worker + 每台机器一条托管的 Cloudflare Tunnel（本机跑 cloudflared） | 中继只发一次性的引导凭据（绑定设备密钥，DPoP），客户端直接向本机换会话；中继不转发 HTTP 和 WebSocket 流量；可以开"新设备要批准" |

- 到达方式和身份分开：服务自己签发带权限范围的会话，换路线不换身份；客户端存一组路线，按顺序试
- 后台服务监听所有 IPv4，但只接受回环、内网、tailnet 地址来的连接
- T3 Connect 要运营托管服务（账号、中继、隧道、DNS，Cloudflare 按隧道计费），免费额度是每个账号 3 台机器

### 桌面开发界面

查于 2026-12-17，提交 `10279db9a`（`docs/internals/04_environment-auth.md`）。只有本机原生选择器能指定开发来源。Vite 的签名密钥放在可访问的目录外，桌面端固定来源和公钥，重连时验证同一把钥匙。页面能请求恢复内置界面，不能另选来源。工作台不向设备分发开发改动（0213、0214 已放弃），也不给远端工作台开发控制接口。

## 接入 agent

2026-12-23 复核本地参照 7e868f302 的 `CodexAdapterV2.emitImageGenerationItem`。它将原生事件归为 `image_gen.imagegen` 并记录结果路径。DFS 页面经有权限的媒体接口读副本，不接收本机文件路径。

2026-12-21 核对至 [3e684674](https://github.com/pingdotgg/t3code/commit/3e68467487c8efcc6b54c7e68069416cf28e8016)。T3 Code 的 ChatGPT 共享订阅增加登录写入时的锁检查，Windows 不再给 SQLite 建第二条链接路径。工作台继续按 0163 使用自己的状态库。

2026-12-18 核对至 `24fd6198`。Codex 更新前关闭闲置助手进程，避免 Windows 锁住程序文件。已替换的实例不再更新当前状态。登录、配对和远程接法未变。

| agent | 接法 | 登录 |
|---|---|---|
| Claude | `@anthropic-ai/claude-agent-sdk`，`pathToClaudeCodeExecutable` 指向用户装的 `claude` | 用户自己 `claude auth login`；多个账号用不同的 `CLAUDE_CONFIG_DIR` |
| Codex | 官方 `codex app-server`（stdio 上的 JSON-RPC） | "用 ChatGPT 登录"（注册过的客户端 ID，用户在 OpenAI 页面授权），或用户已有的 `codex login` |
| Antigravity | 官方 `agy acp`（ACP），见下面"怎么接 Antigravity" | 在 T3 里登录（私有配置目录），或 API key |
| Pi | 官方 `pi --mode rpc`（stdio 上的 JSONL），见下面"怎么接 Pi" | 用户自己在终端里 `pi` → `/login` |
| 其他（Grok Build（原来的 Cursor）、OpenCode 等） | 官方 ACP 绑定或各家的官方接口 | 各家官方流程 |

- 每种 agent 一个适配器，把原生协议翻成统一的事件，编排层不知道是哪种 agent。"实例"是一份配置加一个账号，按实例路由
- 凭据交换和保存都由 agent 自己的程序做；健康检查不触发登录、不开会话；不做多账号自动切换（FAQ 说会有违反条款被封号的风险），分开的工作、个人账号可以；FAQ 的合规说法是不超出 Claude Code、Codex、Antigravity、Grok Build 的条款和官方 ACP 绑定
- 对外的接入点：自己是 MCP 服务器（外部 agent 能读写线程）；支持 MCP Apps（MCP 工具返回的可交互页面嵌在对话里，网页、桌面、手机都能显示，页面里的操作随下一条消息带给 agent）；提示链接（`/<environment>/<thread>?prompt=…` 往某个线程的输入框放一段草稿，不自动发送）

## 怎么接 Antigravity（agy）

查于 2026-12-05：T3 Code 2fe9f9329（`apps/server/src/provider/Antigravity*.ts`、`antigravity*.ts`、`acp/`），Orca 12a0020de4f（`src/main/acp/acp-dialects/antigravity-dialect.ts`，源码在 `references/orca/`，同样只读）。

- 2026-12-17 核对 [T3 Code 6a3ccbdd 的 AntigravityDriver](https://github.com/pingdotgg/t3code/blob/6a3ccbdd30c182fde297903dc183eff2f97605f2/apps/server/src/provider/Drivers/AntigravityDriver.ts)。被动健康检查不开 ACP 会话，只缓存检查版本和 ACP 帮助。主动刷新模型时 `refreshModels` 启动一次性的运行时，`publishCatalog` 读取会话配置并切换模型查推理强度。被动检查无法替代工作台对登录和清单的探测
- 两家都启动官方的 `agy acp`，走 ACP（stdio 上的 JSON-RPC 2.0）：`session/new`、`session/prompt`、`session/update` 的流式更新、`session/request_permission` 的批准、`elicitation/create` 的问题表单、`session/cancel`；两家都设 `AGY_CLI_DISABLE_AUTO_UPDATE=true`
- T3 Code：每个实例一个私有的 `GEMINI_HOME`（`acp --gemini-dir <私有目录> --app-data-dir antigravity-acp`），在里面放凭据、把真的 `~/.gemini` 里的 skill、规则、MCP 配置链接过去；在 T3 里登录：调 `authenticate`，设 `AGY_ACP_FORCE_FILE_STORAGE=1` 和假的 `SSH_CONNECTION` 让 agy 把令牌存成文件而不进钥匙串，把 Google 的登录回调转给 agy；另有 API key 方式（`GEMINI_API_KEY`）。版本要 1.5.1 以上，用量显示要 1.5.22 以上
- Orca：版本低于 1.5.15 提示过旧；为了切换账号、显示用量，读写 agy 存在系统钥匙串里的凭据。工具调用 ID 以 `interaction_` 开头的批准请求是 agy 的提问，全部放行时也不自动答；agy 自己重试时插的"Model produced invalid output"一行不显示
- 工作台照着用的：只驱动官方 `agy acp`、关自动更新、`interaction_` 当提问、重试那行不显示、版本下限取 Orca 的 1.5.15。不照搬的：在工作台里登录、私有 `GEMINI_HOME`、改凭据的存放方式、读写钥匙串（`vendor-terms.md` 的 Google 一节）；登录由负责人自己在终端里做，工作台只看 ACP 回的"要登录"（`-32000`）

## 怎么接 Pi

查于 2026-12-07：T3 Code 7e868f302（`packages/provider-pi/src/server/`：`rpc.ts`、`adapter.ts`、`mcpExtensionSource.ts`、`mcpInjection.ts`、`status.ts`、`modelCapabilities.ts`、`rollback.ts`），Orca 607bb005cf4（`src/main/pi/rpc/`、`src/main/mcp-servers/terminal/terminal-mcp-pi-adapter.ts`）。

- 两家都启动官方的 `pi --mode rpc`：每行一个 JSON 的命令和事件（不是 JSON-RPC），只按 LF 分行；一轮以 `agent_settled` 收尾，再用 `get_state` 确认空闲；插话是 `prompt` 加 `streamingBehavior: 'steer'`；停下先 `clear_queue` 再 `abort`；续上用 pi 自己的会话文件（`--session`），会话文件头记的目录和现在的不一样时 Orca 用 `--fork`；进程自成进程组，停时整组停
- T3 Code：自己写一个扩展用 `--extension` 挂上。插件工具（T3 自己的 MCP）由扩展当 MCP 客户端接进来，地址和令牌从环境变量读；批准在扩展的 `tool_call` 里用 `ctx.ui.confirm` 问，pi 自带的只读工具、只读的 MCP 工具不问，自动接受文件修改时工作区里的 `edit`、`write` 不问（解开链接后在工作区里）。版本要 0.84.3 以上；没有可用模型时用 `pi auth check --provider <厂商> --json --no-refresh` 说明原因，让用户在终端里 `/login`。另有 pi 的回退（`rollback.ts`）
- Orca：把 MCP 服务器的地址和令牌放进环境变量，扩展加载时读出、删掉变量，再 `pi.registerMcpServer` 注册（0.99.0 起才有）；扩展写进 pi 的配置目录（`~/.pi/agent/extensions`）。RPC 模式要 0.84.0 以上
- 工作台照着用的：协议的细节（分行、收尾、插话、停下、`--session`/`--fork`、进程组）；扩展里的 `tool_call` 批准和工作区判断（照 T3）；环境变量交工具、读完就删、`registerMcpServer`（照 Orca），版本下限取两家里高的 0.99.0；`pi auth check` 认登录方式。不照搬的：把扩展写进 `~/.pi`（工作台的扩展放在自己的数据目录，只用 `--extension` 挂给自己开的会话）；扩展自己当 MCP 客户端；pi 的回退（撤销用工作台的检查点）；批准用 `confirm`（工作台用 `input` 带回负责人拒绝时说的话）

## 隔离框和签名地址

agent 写的网页（HTML 文件、对话里的可视化、MCP App）放在 `sandbox` 不带 `allow-same-origin` 的 iframe 里（`apps/web/src/components/files/BrowserDocumentFrame.tsx`、`chat/McpAppFrame.tsx`），和它自己的会话隔开；框里带不了会话，文件走 `/api/assets/<签过名的声明>/…`（`apps/server/src/assets/AssetAccess.ts`，说明在 `docs/internals/04_environment-auth.md`）：

- 声明写明哪一个文件和过期时间（1 小时），一般只给这一个文件，取的时候再按设备号和 inode 核对；HTML 页面的地址另外能取它自己目录下面的文件，点开头的、符号链接指到外面的不给，只给列出的扩展名
- 签名不绑会话，权限只在发地址时查：会话或权限撤销后，已经发出去的地址到过期前照样能用，它的文档写明了这一点
- 换新版本时新的框先在旧的下面载入，好了再换上

照着用的：不透明来源的框、凭据放在地址里、限在一个目录、换新的办法。不照搬的：撤销后还能用到过期。这里的设备要撤销即失效，所以标记存在工作台、绑设备，每次取都查（`specs/console.md` 的"插件宿主"）

## 怎么跟进

动 agent 接入、远程访问之前，以及每接一个新厂商之前：

1. `git -C references/t3code pull`（浅克隆用 `fetch --depth 50` 再合并），记下新的提交号
2. 看这几处从上次记的提交以来的变化：`docs/user/faq.md`（合规说法）、`docs/user/providers-*.md`、`docs/internals/03_providers.md`、`04_environment-auth.md`、`05_remote.md`、`06_t3-connect.md`、`apps/server/src/provider/`，动隔离框再看 `apps/server/src/assets/`，动 Pi 再看 `packages/provider-pi/src/server/`
3. 接法或合规说法变了：更新本文和 `vendor-terms.md`，改调研日期和提交号；影响到决策的，按 `docs/README.md` 更新决策记录

## 可以借鉴的

- 服务端独占状态、轮次不依赖客户端在线：这是在手机上看进度的前提
- 个人用，配对链接加 Tailscale HTTPS 就够了，不自建中继
- 适配器边界：先只接 Claude，把边界留好，以后再接 Codex
- 驱动官方原版程序，凭据不经过我们的代码

## 下一句建议（0227）

2026-12-21 对照只读参考 7e868f302 的 CodexAdapterV2 和 ClaudeAdapterV2。前者按原会话和 expectedTurnId 调 thread/sample，后者在 result 后继续接 prompt_suggestion。对照 Orca f0319834 的 Codex 输入框建议，工作台同样按需在原会话采样，换轮时按请求编号取消，明确不支持时在该连接上停用。Codex 和 Claude 的建议都要主动开启。ACP 草案中的 prompt_suggestions_update 不能证明本机 agy 会发；现有起标题用的 session/prompt 也不能保证关掉内置工具。Pi 另起无工具进程仍需新的模型请求。两家先用本地提取。
