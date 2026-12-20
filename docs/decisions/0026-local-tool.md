# 0026 console 是本地运行的 Web 工具：独立的 Node 服务为核心，内嵌 Vite 做预览，驱动官方 Claude Code 改代码，合规参照 T3 Code

- 状态：已采纳（预览移到剪辑插件（`editor`）、工作台不再内嵌 Vite，工具由插件提供，见 0027；第一版就同时接 Claude 和 Codex，Codex 用官方的 `codex app-server`，见故事 0008；"console 不改模板"被 0034 修订：模板搬进仓库的 `starter/`；个人用、凭据、远程访问被 0057 修订：公开发布，每个用户只给自己用，凭据按各家给第三方的官方流程处理，内网直连默认开启、可手动关闭）
- 日期：2026-11-19

## 背景

console 要能预览任意一个 Remotion 工程，并让助手在工程目录里改代码（0025）；以后还要把热点查找这类能力注册进来，给助手和页面共用。现成可参照的有三样：

- 模板工程 `~/Projects/dfs/_template`：`new.sh` 按骨架和风格新建视频工程（独立 git 仓库），带组件库、口播和录屏脚本、自查脚本，和做片子的 skill `gen`
- 预览工具 `~/Projects/dfs/planner_v1`：Vite 直接加载工程源码，`@remotion/player` 播放，改了代码热更新；它只看不改，监听 0.0.0.0，明确不接大模型；负责人用下来不好用，不直接沿用
- T3 Code（`research/t3code.md`）：一个本地服务驱动多种 agent 的官方程序，手机和浏览器远程看进度、批准操作；它的接法在各家条款之内（`research/vendor-terms.md`）

也考虑过做成 T3 Code 的插件（MCP 工具加嵌在对话里的页面），不选：这个项目只用到 T3 Code 的一小部分，却要背上它整套方案；以后要注册很多自己的工具，也不该受它的结构限制。

## 决定

- **一个 TypeScript 工程 `console/`，本地运行**：浏览器界面加一个 Node 服务。先不分包，以后需要再拆
- **服务是核心，独立运行**：会话、助手、工具、状态都在服务里；预览用的 Vite 以 middleware 模式嵌在服务里，只负责编译界面和当前工程的代码，不反过来把服务做成 Vite 插件
- **服务端独占状态**：助手的轮次、对话记录、工程操作都在服务端，客户端断开不影响正在跑的轮次，重连后接着看。手机上看进度靠这一点
- **远程访问照 T3 Code 的局域网做法**：监听范围见 0057 的修订。浏览器经 Tailscale HTTPS（`tailscale serve`）进来，每台设备先用一次性配对链接换一个会话。不自建中继
- **预览直接跑工程源码**：内嵌的 Vite 编译工程入口，浏览器里用 `@remotion/player` 播放，改了代码热更新。预览是 console 自带的核心模块，不是插件；界面和功能按故事重新设计，不沿用 planner 的界面、配置文件（`planner.json`）和扩展接口
- **助手驱动官方原版程序**：Claude 用 Claude Agent SDK，指向本机安装的 `claude`，用户自己 `claude auth login`；代码不读、不存、不转发任何凭据。认证方式（订阅、API key、Bedrock 等）只靠配置切换，不改代码。每种 agent 一个适配器，先只接 Claude，以后再按官方接口接 Codex
- **自己的能力注册成工具**：截帧、出片，以后的热点查找等，做成服务端的工具，用 MCP 暴露给助手，页面调同一个实现。换 agent 不用重写工具
- **视频工程照旧由模板生成**：独立 git 仓库，放在可配置的根目录（默认 `~/Projects/dfs`），新建调 `new.sh`，版本就是 git 提交。console 不改模板
- **跟进 T3 Code**：它的源码放在 `references/t3code/`（不进 git）。动到 agent 接入、远程访问之前，先看它这部分的变化，同步更新 `research/` 里的两份笔记
- 暂不建 `frontend/`、`backend/`：Rust 后端和接口契约（0003）等业务数据进来时再定

## 理由

- 服务的生命周期不能跟着 Vite 走：改 Vite 配置、重新预构建依赖都会重启 Vite，正在跑的助手轮次和推给手机的连接会断。Vite 嵌在服务里，换工程、重启预览都只动这一块。也考虑过照 planner 把服务做成 Vite 插件：最省事，但 planner 只是预览工具，没有要一直跑下去的东西
- 预览必须真跑工程代码。Vite + Player 这条技术路线 planner 在真实视频上跑通过：比每次用 Remotion 打包快，比嵌入 Remotion Studio 好控制（以后要在画面上指位置、和对话联动）。只借这条路线，不借 planner 的设计
- Agent SDK 就是 Claude Code：工程里的 AGENTS.md 和 `gen` 是照它写的，行为一致。驱动本机原版 `claude`、登录走 Anthropic 自己的流程，是条款明确允许的个人用法，也是 T3 Code 的做法
- 也考虑过：直接启动 `claude` 命令行（同一个内核，要自己解析输出）；Messages API 加自己定义的工具（读写文件、执行命令、上下文管理都要自己做）；Managed Agents（在云端容器里跑，而工程和预览都在本机）
- 工具用 MCP 暴露：Claude Code 和 Codex 都支持，适配器之间不用各写一套
- 个人用，配对加 Tailscale 就能在手机上用，自建中继要长期运营托管服务

## 代价

- 工程代码跑在 console 的页面里：工程的 Remotion 版本要和 console 一致；一个页面只能注册一次根组件，换工程要整页重新载入；工程代码能访问 console 的页面和接口
- 用到 Remotion 的非公开接口（读合成列表、Sequence 信息），升级 Remotion 时要逐个核对
- 助手能在本机读写文件、执行命令，所以每个请求都要有会话，本机来的也一样（Tailscale 转发进来的请求看起来也来自本机）
- 条款变化要持续跟进；订阅这条路只适用于负责人自己用，给别人用要改成各用各的 API key（`research/vendor-terms.md`）
- 以后上 Rust 后端时，预览和助手大概率仍是 Node 服务，要再划一次边界
