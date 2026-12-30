# DFS Console

[中文](#中文) · [English](#english)

![工作台（亮色）/ DFS Console (light)](docs/images/console-light.png)

![工作台（暗色）/ DFS Console (dark)](docs/images/console-dark.png)

## 中文

面向科技类短视频博主的视频生产控制台。在对话里让你自己的 AI 助手（Claude、Codex、Antigravity、Pi）找选题、读素材、写分镜、做画面、剪辑出片；视频工程是你电脑上的一个普通 git 仓库，新建的是一个不绑框架的网页，已有的 HyperFrames 工程照常打开。工作台跑在你自己的电脑上，手机和别的电脑配对后可以远程用。管到出片并备好封面和发布文案，不登录平台、不代发，也不自动写口播稿。

### 安装

从 [GitHub Releases](https://github.com/dfsmeme/dfs-console/releases) 下载发布版（发布流程见 [docs/release.md](docs/release.md)）：Linux 用 AppImage（能自动更新）或 deb，macOS 用 dmg（Apple 芯片 `arm64`、Intel `x64`）。下载后可以用发布页的 `SHA256SUMS.txt` 核对：Linux `sha256sum -c SHA256SUMS.txt --ignore-missing`，macOS `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`。

**macOS 第一次打开**：程序没有用 Apple 开发者账号签名和公证，第一次打开时 macOS 会说无法验证开发者。点"完成"，打开"系统设置 → 隐私与安全性"，往下找到 DFS Console 被阻止的那一条，点"仍要打开"，再确认一次、输入密码。以后打开不用再点；mac 版不自动更新，有新版本时工作台会提醒去下载，装新版后再点一次"仍要打开"。

**Linux**：AppImage 先 `chmod +x` 再打开，没有 libfuse2 时，打开窗口和执行命令都在文件名后加 `--appimage-extract-and-run`（例如 `./dfs-console.AppImage --appimage-extract-and-run status`）。解压模式下启动窗口的命令会先返回，窗口随后打开。deb 用 `sudo apt install ./dfs-console-*.deb`。AppImage 有新版本时自己在后台下载；deb 提醒去下载。

**本机工作台和命令行**

桌面程序直接打开本机项目。设置里的“基础”或托盘可打开已配对的工作台。关窗口会保留正在跑的任务。发现多份数据时先选目录，也可用 `start --data <目录>` 指定。已有服务包管理这个目录时，窗口使用原服务。

同一安装带有 `dfs-console`。Linux 的 deb 直接运行 `dfs-console`，AppImage 用下载的文件路径代替命令名。macOS 用 `"/Applications/dfs-console.app/Contents/Resources/bin/dfs-console"`，Windows 用安装目录里的 `bin\dfs-console.cmd`。以下命令都可接在程序路径后面。

- `status` 查看版本、目录、端口和运行中的工作台身份。`open` 启动并在浏览器打开。
- `start` 启动，`stop` 停止，`restart` 重启。有任务时可用 `stop --wait` 等待完成，`stop --force` 会中断任务。
- `--quit` 只退出桌面程序（窗口和托盘）。桌面程序自己启动的服务空闲时一起停止，有任务时保留；用 `start` 启动的服务照常运行（退出时要装更新的除外），服务包管理的服务不受影响。要完全停止服务用 `stop`。
- `install` 开启登录自启并启动，`uninstall` 只关闭自启。无桌面 Linux 仍可独立部署服务包。

**更新**：AppImage 和 Windows 安装包默认"自动下载并安装"：关窗口到托盘不装，从托盘或菜单退出时静默装上，下次打开就是新版（Windows 关机前没退出的，下次打开时先装）。设置里可以改成"自动下载，手动安装"或"仅检查更新"；客户端在连接列表页的"本机更新"里改，那是这台电脑的，主机页面里的"更新"是主机的。迁移数据不可逆、要手动迁移或要额外权限的版本不自动装，等你确认。

升级前请备份数据并留足磁盘空间。桌面程序在换包前或新版首次迁移前，把本机工作台和已有的素材、风格、特效、分镜、镜头、选题 SQLite 库一起备份到数据目录（默认 `~/.dfs-console`）的 `backups/upgrade-<时间>-<编号>/`。视频工程、素材原件、插件文件、登录信息、密钥和外部存储要另行备份。迁移失败会保留现场，不会自动用备份覆盖现库。

### 退回旧版本

AppImage 和 Windows 自动更新会保留旧程序，直到新版核验通过。新版启动失败时，只有原有库完整且版本未变、新增库都是空白第 0 版，才能自动换回旧程序。库已升级时请勿直接降级。

1. 停止写入，退出程序、停掉对应服务和自启，保留程序和完整数据目录，包括数据库旁的 `-wal`、`-shm`、`-journal` 文件。查看 `logs/desktop.log` 和 `logs/console.log`，排除空间、权限等问题后优先重试新版。
2. 确需回退时，按迁移前同一份快照里的 `snapshot.json`，在独立目录恢复并核验整套库，用匹配的旧版检查项目、会话和设置。不要只换 `console.db`，也不要混入现库的日志文件。
3. 恢复会丢失快照之后的写入。确认能接受后，保持停服，切换到验证过的副本和对应程序。详见[桌面数据库保护](docs/release.md#桌面数据库保护)。

### 需要的账号和命令行

工作台不提供模型，也不替你装程序。第一次打开时的"上手检查"会逐项告诉你缺什么：

- **git**：新建和管理视频工程要用
- **Chrome 或 Chromium** 和 **FFmpeg**：截帧、检查和出片要用，FFmpeg 也用于转写和抽帧
- **Node.js 22.19 以上和 npm**：安装助手的命令行，以及恢复和渲染已有的 HyperFrames 工程要用
- **至少一个助手的命令行**，用你自己的账号：
  - Claude Code（`claude`）：发布版只能用你自己的 Anthropic API key，或 Amazon Bedrock、Google Vertex AI、Microsoft Foundry，在设置里填；不支持 Claude 订阅登录
  - Codex（`codex`）：在设置里"用 ChatGPT 登录"，或填 OpenAI API key
  - Antigravity（`agy`）：在终端里用它自己的登录
  - Pi（`pi`）：只能用允许第三方客户端的那几家登录
- **Tailscale**（可选）：手机和别的电脑经 Tailscale HTTPS 远程打开工作台
- **fal 或 HeyGen 的 API key**（可选）：生成缺的画面，默认不选，按平台计费

### 在 Codex 里用（可选）

需要电脑上装有 Codex 命令行或 ChatGPT 桌面端，用你自己的账号登录。不装插件，DFS Console 照常独立使用。

1. 在桌面程序的"设置 → 连接 → Codex 插件"点"装进 Codex"，也可以运行 `dfs-console codex install`。首次启动的上手检查里也有这一项，可以跳过
2. 重新打开 ChatGPT 桌面端或 Codex，开一个新对话，直接说要改哪个项目、改什么
3. Codex 会弹确认框，由你选只看、能改分镜和时间线，或能改也能出片。授权只对这个对话和这个项目有效，随时能收回

侧栏和对话旁的面板只在 ChatGPT 桌面端有，命令行里只有工具和确认框。面板里能直接用素材库、风格库、选题、分镜表、镜头表和剪辑，每个对话记着自己的项目。DFS Console 更新后，没改过的插件和 Skill 会跟着换新。你改过的会保留，等你确认才备份并替换。换新后重开 ChatGPT 桌面端并新建对话。Codex 用到时，工作台服务会在后台启动，没有任务和页面半小时后自己退出。你停过服务，或在设置里关掉"Codex 使用时自动启动"，它就不再自动启动。对话和面板不需要 Tailscale，在 Codex 里打开完整工作台才需要 Tailscale HTTPS。卸载 DFS Console 前，先在设置里移除插件。

### 条款提醒

- 用你自己的账号和 key，费用由各家直接收；遵守各家的使用条款
- 工作台和配对的设备只给你自己用，不要共用账号、额度或把工作台开给别人
- 工作台什么都不收集，没有遥测和崩溃上报；联网只为助手的请求、查新版本、下载引擎和模型，以及你启用的选题信息源、网页实测和视频平台（设置的"关于"里逐项列出）
- 第三方组件各按自己的许可，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)：GSAP 按 Webflow 的 GSAP 标准许可；转写用的 SenseVoice-Small 由工作台在你的电脑上下载，按 FunASR 模型开源协议；发布版不带 Remotion
- 从源码自己打的自用版带 Claude 订阅登录和 Remotion，只能给你自己用；用 Remotion 出片的公司超过 3 人要自己买 Remotion 的公司许可

### 从源码开发

需要 Node.js 24 和 pnpm 9。根目录 `pnpm install` 装好全部依赖，`pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm test` 检查全部工程；各工程怎么启动见它自己的 AGENTS.md。先在根目录 `pnpm build`，再 `pnpm --filter @dfs/console dev` 启动工作台；开发界面时用 `DFS_CONSOLE_DEV=1 pnpm --filter @dfs/console dev` 或在插件目录跑它的开发命令，界面能热更新。

| 目录 | 内容 |
|---|---|
| `console/` | 工作台（核心）：对话、配对、插件的启动和转发 |
| `desktop/` | 桌面程序：Electron 外壳和打包脚本 |
| `plugins/` | 插件：选题 `topics`、素材 `assets`、分镜 `storyboard`、镜头 `shotlist`、剪辑 `editor`、风格 `styles` |
| `packages/contracts/` | 工作台和插件共用的约定 |
| `docs/` | 需求、用户故事、架构、术语、决策、功能设计（中文） |

文档从 [docs/README.md](docs/README.md) 看起；用 AI 编码助手开发时的约定见 [AGENTS.md](AGENTS.md)。

### 反馈

现在只收 issue，先不收 PR，见 [CONTRIBUTING.md](CONTRIBUTING.md)。

### 许可

[MIT](LICENSE)。第三方组件见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## English

A video production console for tech short-video creators. In a conversation, your own AI assistant (Claude, Codex, Antigravity or Pi) researches topics, reads your footage, writes the storyboard, builds the shots and edits the cut. Each video project is a plain git repository on your computer. New projects are framework-free web pages, and existing HyperFrames projects still open. The console runs on your own computer; your phone and other computers pair with it for remote use. It covers the finished video plus cover images and publishing copy. It does not sign in to platforms, post for you or write voice-over scripts automatically.

### Install

Download a release build from [GitHub Releases](https://github.com/dfsmeme/dfs-console/releases) (release process: [docs/release.md](docs/release.md), in Chinese): AppImage (updates itself) or deb on Linux, dmg on macOS (`arm64` for Apple silicon, `x64` for Intel). Check downloads against `SHA256SUMS.txt` on the release page: `sha256sum -c SHA256SUMS.txt --ignore-missing` on Linux, `shasum -a 256 -c SHA256SUMS.txt --ignore-missing` on macOS.

**First launch on macOS**: the app is not signed with an Apple developer account or notarized, so macOS says it cannot verify the developer. Click Done, open System Settings → Privacy & Security, scroll to the entry saying DFS Console was blocked, click Open Anyway, confirm and enter your password. Later launches need nothing; the mac app does not update itself, the console tells you when a new version is out, and you click Open Anyway once more after installing it.

**Linux**: `chmod +x` the AppImage before opening it, and if libfuse2 is missing, add `--appimage-extract-and-run` after the filename for both the window and commands (for example, `./dfs-console.AppImage --appimage-extract-and-run status`). In this mode the launch command returns before the window opens. Install the deb with `sudo apt install ./dfs-console-*.deb`. The AppImage downloads new versions in the background; the deb tells you to download.

**Local console and command line**

The app opens your local projects. Open paired consoles from General settings or the tray. Closing the window keeps tasks running. If the app finds several data folders, choose one or use `start --data <folder>`. The app reuses an existing server installation managing that folder.

The same installation includes `dfs-console`. On Linux, use `dfs-console` with a deb or use the path of the downloaded AppImage. On macOS, use `"/Applications/dfs-console.app/Contents/Resources/bin/dfs-console"`. On Windows, use `bin\dfs-console.cmd` in the installation folder. Append any of these commands to that path.

- `status` shows the version, folder, port and identity of the running console. `open` starts it and opens a browser.
- Use `start`, `stop` or `restart` to control the service. Use `stop --wait` to let tasks finish. `stop --force` interrupts them.
- `--quit` quits only the desktop app (window and tray). A service the app started itself stops with it when idle and keeps running while tasks are active. A service started with `start` keeps running unless an update installs on quit, and a service managed by the server package is not affected. Use `stop` to stop the service completely.
- `install` enables startup at login and starts the service. `uninstall` disables startup and leaves the current process running. Headless Linux installations can still use the standalone server package.

**Updates**: the AppImage and the Windows installer default to "Download and install automatically": closing the window to the tray doesn't install, quitting from the tray or menu installs silently, and the next launch is the new version (on Windows, if you shut down without quitting, it installs on the next launch). Settings can switch to "Download automatically, install manually" or "Only check for updates"; a client changes this under "Updates for this computer" on the connection list, while "Update" inside the host's pages belongs to the host. Versions whose data migration can't be undone, needs manual steps or needs extra permissions wait for your OK.

Back up your data and check available disk space before upgrading. Before replacing the app or migrating data on first launch, the desktop app saves the local workspace and existing asset, style, effect, storyboard, shot list and topic SQLite databases together under `backups/upgrade-<time>-<id>/` in the data directory (default `~/.dfs-console`). Back up video projects, original media, plugin files, sign-in data, keys and external storage separately. If migration fails, the app leaves the databases in place and never restores a backup automatically.

### Going back to an older version

Automatic updates on AppImage and Windows keep the old app until the new one passes its checks. If startup fails, the updater can switch back only if all original databases are intact at their original versions and any new ones are empty at version 0. Do not run an older app against upgraded databases.

1. Stop writes, quit the app, stop its service and disable auto-start. Preserve the app and the entire data directory, including any `-wal`, `-shm` and `-journal` files. Check `logs/desktop.log` and `logs/console.log`. Try the new version again after resolving issues such as disk space or permissions.
2. If you must go back, use `snapshot.json` from a single pre-migration snapshot to restore and verify the entire set of databases in a separate directory. Check projects, conversations and settings with the matching older version in isolation. Never replace just `console.db` or mix in journal files from the current databases.
3. Restoring loses writes made after the snapshot. If you accept that loss, switch to the verified copy and matching app with the service stopped. See [desktop database protection (Chinese)](docs/release.md#桌面数据库保护).

### Accounts and command-line tools

The console provides no models and installs nothing for you. The onboarding checks on first launch list what is missing:

- **git**: creating and tracking video projects
- **Chrome or Chromium** and **FFmpeg**: frame grabs, checks and renders. FFmpeg is also needed for transcripts
- **Node.js 22.19 or later and npm**: installing assistant CLIs, and restoring and rendering existing HyperFrames projects
- **At least one assistant CLI**, signed in with your own account:
  - Claude Code (`claude`): the release build only works with your own Anthropic API key, or Amazon Bedrock, Google Vertex AI or Microsoft Foundry, entered in Settings; Claude subscription sign-in is not supported
  - Codex (`codex`): Sign in with ChatGPT in Settings, or an OpenAI API key
  - Antigravity (`agy`): its own sign-in in your terminal
  - Pi (`pi`): only the providers that allow third-party clients
- **Tailscale** (optional): opening the console remotely over Tailscale HTTPS
- **A fal or HeyGen API key** (optional): generating missing visuals. Off by default and billed by the platform

### Use it in Codex (optional)

You need the Codex CLI or the ChatGPT desktop app on this computer, signed in with your own account. DFS Console works on its own without the plugin.

1. In the desktop app, open Settings → Connections → Codex plugin and click "Add to Codex", or run `dfs-console codex install`. The onboarding checks offer it too, and you can skip it
2. Reopen the ChatGPT desktop app or Codex, start a new conversation, and say which project to change and how
3. Codex asks you to confirm: read only, edit the storyboard and timeline, or edit and render. Access covers only that conversation and that project, and you can revoke it at any time

The sidebar and the panel next to the conversation are only in the ChatGPT desktop app. The CLI has the tools and confirmation prompts only. The panel opens assets, styles, topics, storyboard, shot list and editor directly, and each conversation remembers its own project. After DFS Console updates, an unmodified plugin and its Skill are refreshed for you. Files you edited are kept until you confirm, then backed up and replaced. Reopen the ChatGPT desktop app and start a new conversation afterwards. When Codex needs it, the console service starts in the background and exits after half an hour with no tasks or open pages. It does not start by itself after you stop the service or turn off "Start automatically for Codex" in Settings. Conversations and the panel do not need Tailscale. Opening the full console inside Codex needs Tailscale HTTPS. Remove the plugin in Settings before uninstalling DFS Console.

### Terms

- Use your own accounts and keys; each provider bills you directly. Follow each provider's terms of use
- The console and the devices paired with it are for you alone: do not share accounts or quotas, and do not open your console to others
- The console collects nothing: no telemetry, no crash reports. It goes online only for assistant requests, update checks, engine and model downloads, and the topic sources, web tests and video platforms you turn on (listed under Settings → About)
- Third-party components keep their own licenses, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): GSAP under the Webflow GSAP Standard License; SenseVoice-Small for transcripts is downloaded on your computer, under the FunASR Model License; release builds do not include Remotion
- A personal build you make from source includes Claude subscription sign-in and Remotion and is for your own use only; a company of more than 3 people that renders with Remotion needs its own Remotion company license

### Developing from source

Requires Node.js 24 and pnpm 9. Run `pnpm install` at the root once; `pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm test` cover every project, and each project's AGENTS.md says how to start it. Run `pnpm build` at the root, then `pnpm --filter @dfs/console dev` to start the console; for UI work use `DFS_CONSOLE_DEV=1 pnpm --filter @dfs/console dev` or a plugin's own dev command for hot reload. The docs under `docs/` are in Chinese; start at [docs/README.md](docs/README.md).

### Feedback

Issues only for now; pull requests are not accepted yet. See [CONTRIBUTING.md](CONTRIBUTING.md).

### License

[MIT](LICENSE). Third-party components: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
