# console

工作台（核心）：对话、配对、插件的启动和转发。职责见根目录 `docs/business-architecture.md`，工程和接入方式见 `docs/architecture.md`，具体做法见 `docs/specs/console.md`。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 启动服务，默认 `http://127.0.0.1:9010`。默认开启内网直连，关闭后只监听本机。终端打印配对链接和二维码。改 `server/` 自动重启；界面默认读 `dist/`，改 `web/` 后要 `pnpm build`，开发模式（`DFS_CONSOLE_DEV=1`）下才热更新 |
| `pnpm pair` | 优先向正在运行的工作台申请配对码，离线时持锁写库。环境变量要和服务的一致。不要从旧检出运行此命令，控制通道不通时旧版可能绕开锁写入活动库 |
| `pnpm lint` | Biome 检查加注释检查 |
| `pnpm typecheck` | 检查 server 和 web 的类型 |
| `pnpm build` | 类型检查后用 Vite 打包 web 到 `dist/`，平常打开的界面就是它（自用版）。Codex 面板另打到 `dist/codex/`，只重打它用 `pnpm exec vite build -c vite.codex.config.ts` |
| `pnpm build:release` | 打发布版到 `dist-release/`：界面 `web/`，服务打成一个 `server.js`（esbuild，依赖不打进去）；查一遍包里没有用订阅的代码，有就失败 |
| `pnpm start:release` | 跑打好的发布版（`node dist-release/server.js`），环境变量同 `pnpm dev` |
| `pnpm build:main` | 从 main 装到本人桌面时用的自用版（0071），目录同 `build:personal`，Claude 登录限制同发布版。只验它用 `pnpm test:edition main` |
| `pnpm build:personal` | 打自用版的服务 `dist-personal/server.js`（界面照旧是 `dist/`），桌面程序的自用版用它 |
| `pnpm start:personal` | 跑打好的自用版服务 |
| `pnpm test` | 跑 `server/` 和 `web/src/` 下的 vitest 测试（界面只测纯逻辑），先按自用版跑全套，再用 `pnpm test:edition` 按发布版和 main 版各跑一遍受版本影响的。哪些受影响由 vitest 按上一次实际加载的模块判断：加载过读打包变量或 `MODE` 的文件就跑，没有记录的也跑，不用登记名单。`test:edition` 用的是上一次的记录，改过引用后单独跑它之前先跑一遍 `pnpm exec vitest run`。测试库关掉 SQLite 的落盘同步（`scripts/test-setup.ts`），产品照常落盘 |

## 自用版和发布版

两版服务都把 `resume-monitor.js` 放在 `service.js` 旁边。Linux、macOS 和 Windows 的换版启动钩子和服务内观察器用它登记接续命令、复核归属并记录异常退出。单独复制构建产物复测时也要一起带上。

打包变量 `__DFS_EDITION__`（`decisions/0057`、`shared/edition.ts`）构建时写死：`pnpm dev`、`pnpm build`、`pnpm test` 是自用版（没定义时也按自用版）；`pnpm build:release` 和测试的 `--mode release` 是发布版，关掉 Claude 的订阅登录（`docs/specs/console.md` 的"Claude"）和 Remotion（已有的 Remotion 工程打不开）。

- 代码里只用 `shared/edition.ts` 的 `SOURCE_BUILD`、`MAIN_BUILD`、`RELEASE_BUILD`、`CLAUDE_SUBSCRIPTION`、`REMOTION_ENGINE` 判断，不另读环境变量；判断写成 `if (CLAUDE_SUBSCRIPTION) { … }`、`CLAUDE_SUBSCRIPTION && …`、`CLAUDE_SUBSCRIPTION ? … : …` 这几种，发布版打包时整段去掉（打完再过一遍 esbuild 的语法压缩，跨文件的常量才折得掉）
- 发布版的服务在 `dist-release/server.js`，和 `server/` 同一层深度，`import.meta.url` 往上找仓库、`web/` 源文件的路径照旧；界面读 `dist-release/web/`，不退回 Vite
- 测试里只在一种构建成立的用 `it.runIf(CLAUDE_SUBSCRIPTION)` / `describe.runIf(…)` 标出来

## 库

- 改 `console.db` 的结构（加表、加列、改数据）只在 `server/db.ts` 的 `MIGRATIONS` 末尾加一步（版本号加 1、写清名字）；发布过的步骤不改不删，`SCHEMA` 和 `ADDED_COLUMNS` 是第 1 步的内容，不再往里加
- 工作台启动时待执行的步骤在同一个事务里按序跑，要能在旧版本的真实库上跑通；测试里用旧结构建库再 `prepareDataDir`，失败、降级的情况见 `server/db-migrations.test.ts`
- 迁移前的备份在数据目录的 `backups/`，规矩见 `docs/specs/console.md` 的"进程和数据"

## 环境变量

标着"设置"的也能在设置页改（存在数据目录的 `console.db`）；给了环境变量就以它为准，设置页上只能看。

| 变量 | 默认 | 作用 |
|---|---|---|
| `PORT` | `9010` | 监听端口 |
| `DFS_CONSOLE_HOME` | `~/.dfs-console` | 工作台的家目录：`console.db`、`media/`、`checkpoints/`、子对话的工作树 `worktrees/<项目>/<对话>`、插件的缓存 `cache/<插件>/`、插件的数据 `data/<插件>/`（`decisions/0030`）、给 pi 挂的扩展和说明、查模型用的空目录 `pi/`、存储目录的默认位置 `storage/`（设置页"存储"能换，存在库里，没有环境变量） |
| `DFS_CONSOLE_PROJECTS_DIR` | `~/Documents/DFS Console`（0128 以前装的照旧 `~/Projects/dfs`） | 新建的工程放在哪（设置） |
| `DFS_CONSOLE_DEV` | 关 | 开发模式：设为 `1` 时工作台的界面用内嵌的 Vite、插件也启动页面开发服务器，改界面热更新；默认读工作台的 `dist/` 和各插件的构建产物，改了界面要先 `pnpm build`。旧名 `DFS_CONSOLE_PLUGIN_DEV=1` 等同 |
| `DFS_CONSOLE_PLUGINS` | 仓库的 `plugins/` | 插件清单：冒号分隔的目录（找 `*/manifest.json`）或清单文件 |
| `DFS_CONSOLE_TAILSCALE` | 开 | 远程访问（设置）；`off` 时一律不碰 tailscale，设置页也开不了 |
| `DFS_CONSOLE_CODEX_EFFORT` | 模型自己的 | Codex 新对话的初始推理强度（如 `low`），只在没选过时用；之后以输入框的模型选框为准，每个对话各记各的。不是设置 |
| `DFS_CONSOLE_TEST_CODEX_HOME` | 关 | 源码运行的测试副本共用的 Codex 测试登录目录，见下文。服务包、桌面安装包一律忽略并警告一次 |
| `DFS_CONSOLE_TEST_VIDEO_URL` | 关 | 把视频平台换成本机的模拟服务，只收 `http://127.0.0.1:<端口>`。测试生成画面时用，设置里填假的 key。只在源码运行时有用，打包后忽略 |

对话里的助手驱动本机装的 `claude`、`codex`、`agy` 和 `pi`（默认从 `PATH` 找，设置页的 Provider 分区能改可执行文件、配置目录（agy、pi 没有）、启动参数和环境变量），登录由负责人自己在终端完成（Claude 也能在设置页的"登录"里改用自己填的 API key 或云厂商，发布版只能这样；Codex 两版默认在设置页里用 ChatGPT 登录或填 API key，令牌存在数据目录的 `secrets/`。也能在本机明确选用由官方 Codex 自己管理的 ChatGPT 登录，远程项目和跨机委托仍用工作台登录），工作台不读写它们自己存的凭据和钥匙串；子进程的环境去掉 `CLAUDECODE` 这类外层会话的变量和 `DFS_*`、`PORT`，再盖上设置里的环境变量。测试配置目录时只指到空的临时目录；测"立即更新"只用临时目录里的假 `claude`/`codex`，把可执行文件指过去，不在测试里更新本机装的。

## 实测与数据隔离

- **按任务选环境**。在授权和现有权限内可以打开真实项目或会话，先核对实例、项目路径、会话和允许的操作。查看不包括代发消息、改数据或改登录。试写、迁移、破坏性用例优先用隔离副本。添加工程会写 `.dfs/project.json`，新建会在项目目录 `git init` 并提交，不联网。试新建把 `DFS_CONSOLE_PROJECTS_DIR` 指到临时空目录。没有真插件时可用 `DFS_CONSOLE_PLUGINS=$PWD/server/test-fixtures/echo-plugin`。
- **选助手**。DFS 内部真实助手实测只用 Codex 或 Antigravity（`agy`），禁用 Claude。按场景和成本选模型、推理强度。这只约束实测，不改变产品支持、适配器测试或开发工作者的选择。用已有授权，需登录、填 key 或授权时由账号持有人操作，不读、打印或复制凭据。
- **选连接方式**。本地可用正常登录，源码隔离副本另可选下文的共用 Codex 测试登录。远程项目会话目前只支持 Linux 助手端的 Codex，走工作台登录、项目授权、bubblewrap 隔离和自检（[0215](../docs/stories/0215-remote-test-session.md)）。连两台工作台与把页面发布到网络是两件事。普通副本设 `DFS_CONSOLE_TAILSCALE=off`，已有授权的远程入口按需使用，勿改正式转发（`tailscale serve` 会持久改配置）。

### 需要工作台数据副本时

1. 副本的 `DFS_CONSOLE_HOME` 用独立临时目录，端口避开正在用的服务。优先用空库。确需旧数据时用一致快照，只带必要数据，排除 `secrets/`、`codex-home/`、`codex-state/`、`pi/`、`remote/`、原配对和授权、所有登录凭据及配置中的敏感值。核对工程、存储、插件和工作树的实际路径，不能经链接或库中旧路径写回原件。不能安全分离时用空库重新添加工程副本。
2. 先确认副本服务未启动，核对 `DFS_CONSOLE_HOME` 和 `console.db` 的真实路径与文件身份，排除软硬链接和正式库。**仅在这份导入副本**执行 `UPDATE threads SET provider_session_id = NULL;`，用 `SELECT count(*) FROM threads WHERE provider_session_id IS NOT NULL;` 确认结果为 0 再启动。副本只新建测试会话，恢复测试也只恢复本次新建的会话。
3. 收尾只清本次资源。清理 agy 记录前，逐个对照本次新会话对应的 `provider_session_id`（不要用工作台会话 ID 代替），排除正式库引用、真实在用和其他任务的 ID。仅对确认属于本次且已结束的记录用 `agy conversations clean --yes <ID>`。无法确认就保留，不按时间或目录批删。

## Linux 三台联调（0212）

在仓库根目录 `pnpm install` 后执行。首次指定一个可信的视频工程，带 `.dfs/project.json`。换轮名可并行，换工作区也各自独立。

```bash
pnpm isolated up demo --project "/path/to/video-project"
pnpm isolated status demo
pnpm isolated pair demo b
pnpm isolated stop demo b
pnpm isolated restart demo b
pnpm isolated stop demo
pnpm isolated up demo
pnpm isolated clear demo
```

- `up` 在后台启动缺的实例，打印 a、b、c 的名字、服务和界面版本、本机地址、一次性配对链接。在同一个浏览器打开三个链接，配过后直接用本机地址。链接只用一次，10 分钟过期，`pair` 可重发。配对链接要保密。两机互连在设置的“电脑与远程项目”生成连接码，另一台填发码方的本机地址和码，双方各核对一次对方的指纹，再分别展开“项目和助手授权”。
- 界面和插件用 Vite 热更新。改服务用 `restart`，可指定一台。`pnpm -s isolated status demo --json` 列出路径、地址、运行状态，以及运行中实例的指纹和版本。启动失败查看对应的 `server.log`，修好用 `up` 继续。端口被占时先等它空出来。
- 每台在私有临时目录里有自己的 `home/`、`data/` 和 `projects/`。只复制工程代码、常见媒体、工程和素材清单等，不带软链接、原 Git 历史、依赖目录、工作台库或登录。测试引擎需要的依赖另在副本准备。助手初始关闭，按需在实例内启用并单独登录，不继承下文的共用测试登录。联调只隔离工作目录和登录环境，不提供操作系统沙箱。
- `stop` 保留临时数据和地址，系统清理 `/tmp` 后不保证保留。`clear` 停止并删除指定轮的三份数据和工程副本，不能撤销。

### 三台联测项目授权和助手调用权（0205、0217）

三份同名同 ID 的副本各放一个不同的标记。A、B、C 两两在本机添加并核对指纹，先确认没有远程项目，再从 A、B 各给 C 一份授权，反向独立。按指纹搜索，打开两行各自的会话，分别读到对应标记。只授 A 的副本可改时，写入只能落到 A 的副本。收回再授，核对原会话只能读历史，新会话和另一份授权可用。用项目机本机的操作记录和 CSV 对照发起电脑、助手电脑、会话、目标、时间和结果。

三端分开时用 A 发起、B 运行助手、C 执行。B 在“项目和助手授权”下单独允许 A 调用本机 Codex，C 分别给 A 和 B 项目权限。A 在“全部项目”选 C 的工程和 B 的助手。分别核对三端分开、任意两端重合和全部同机。C 分别收回 A 和 B 的改权限、改到期时间、移除再加回，B 收回再授调用权，核对等待中的写入和重连查询。受理后退出 A，核对 B 能继续、C 只写一次，重启 A 后从原会话查看。

在 `console/` 跑 `pnpm exec vitest run server/remote/remote.test.ts server/remote/project-access.test.ts server/remote/delegation.test.ts`。前两组包含注入的任务来源，后一组用真实的双向验签、任务登记和权限核验，模拟模型与隔离检查。自动用例不能代替隔离副本、实际驱动或跨机联测。

## 本地会话的 Codex 测试登录

以下是可选的本地模式。已有专用登录时，在 `console/` 用空工作台启动，示例端口换成项目段内空闲的测试端口。只检查专用目录和登录文件的存在与权限，缺失时可由持有人在自己的终端用 `CODEX_HOME="$HOME/.cache/dfs-test/codex-home" codex login --device-auth` 准备。

```bash
scratch="$(mktemp -d)"
PORT=9013 DFS_CONSOLE_HOME="$scratch/console" DFS_CONSOLE_PROJECTS_DIR="$scratch/projects" \
  DFS_CONSOLE_TAILSCALE=off DFS_CONSOLE_TEST_CODEX_HOME="$HOME/.cache/dfs-test/codex-home" pnpm dev
```

开关只看服务是否从源码运行，不需要 `DFS_CONSOLE_DEV=1`。各版打包时都定义了 `__DFS_EDITION__`，只有没定义时 `SOURCE_BUILD` 才成立。工作台必须用隔离目录。测试登录目录只认系统账户真实家目录下的 `.cache/dfs-test/codex-home`，改 `HOME` 不会改这个位置。必须传规范的绝对路径，不能经过软链接，也不能与 `~/.codex`、`~/.dfs-console`、工作台数据目录重叠。目录和 `auth.json` 都归当前用户，权限分别为 0700、0600。校验失败会停用测试登录，不回退到个人登录。

本地副本共用登录目录里的本地会话记录，只放测试用的内容，别放个人配置、工具或其他文件。**启用 `DFS_CONSOLE_TEST_CODEX_HOME` 时不能开远程会话**，新建、续聊和自检都会被拦住。Codex 续期需要整个目录可写，交给远程沙箱会暴露本地记录和配置。两个 Codex 进程同时续期可能让测试登录失效。工作台只在发消息前重启一次失败的连接以重读登录，不重发已提交的消息。仍提示测试登录不可用时，由持有人处理该登录，不切到个人账号。测完停掉进程、删临时副本，保留测试登录目录。

## 远程会话的隔离验证（0206）

Linux 用非特权 bubblewrap，macOS 用系统的 sandbox-exec，Windows 要在默认 WSL 2 发行版另备 bubblewrap 和 `/usr/local/bin/codex` 官方独立程序，镜像网络应能连接工作台的回环地址。准备过程和目录限制见 `docs/specs/remote.md`。在下文的独立环境中，设 `DFS_TEST_REMOTE_SANDBOX=1`，从 `console/` 运行 `pnpm exec vitest run --maxWorkers 1 server/remote/sandbox.test.ts server/remote/remote-session.test.ts`，可在三种系统上强制运行真实程序接本机假模型的隔离和桥接测试。此开关只供测试，不会让工作台跳过检查。测试不需要登录，不要带共用测试登录。单元测试中的平台参数只能验证启动配置与拒绝逻辑，不能代替相应系统实测。

## Linux 远程项目联调（0215）

验证 [0215](../docs/stories/0215-remote-test-session.md) 用两份独立工作台，可直接选 [0212](../docs/stories/0212-isolated-consoles.md) 的两台（各有独立的 127/8 地址，禁用 Tailscale 和内网直连）。只在助手端用工作台登录，正常支持 ChatGPT 或 API key。普通回归在 `console/` 运行 `pnpm exec vitest run server/agents/codex-auth.test.ts server/agents/codex.test.ts server/remote`。Linux 上装好官方 Codex 和 bubblewrap，确认真程序接本机假模型的用例没有跳过，测试不需要账号。

1. **先隔离**。两台各用自己的空 `HOME`、`DFS_CONSOLE_HOME`、`DFS_CONSOLE_PROJECTS_DIR` 和临时目录，清掉继承的 `CODEX_HOME`、`CODEX_SQLITE_HOME`、`DFS_CONSOLE_TEST_CODEX_HOME`、厂商登录及配置变量，关掉 Tailscale 和自动起标题。若手动搭在同一主机名的不同端口，用独立浏览器配置隔离 Cookie。新建这套隔离环境时两台都应显示 Codex 未登录。只带代码和视频工程副本，不带 `remote/`、原配对或项目授权。重开自己的联调环境时保留它的目录和新会话。
2. **备好工程**。两边放同名副本，在镜头表和视频时间线里核对第三镜的 ID 都是 `m3`，两边放不同的标记，记下版本号。项目端备齐本机出片工具，HyperFrames 要和工程锁定的版本一致。先确认出片快照能加载脚本和素材，直接引用 `node_modules` 下的 GSAP 返回 404 时，在测试副本里改用随工程带的静态文件。Linux 上 Chrome 报 `Socket path too long` 时用短数据路径和引擎配套的 chrome-headless-shell。两边核对指纹，项目端只给这份工程读、改、检查、出片权限。
3. **验证登录**。验登录和撤销时从未登录的测试实例开始，确认开不了远程会话，再由持有人在助手端「设置 → Codex」授权，例如 Continue with ChatGPT。不要索取授权地址、回调、设备码或登录文件。缺授权时标明真实模型未验，其余能做的检查继续。
4. **验证结果**。助手端选远程项目，新建 Codex 会话。先读 `m3` 的标记和版本，只改一次关键帧，再读回，检查这一镜并出一片。进度只问 `render_status`。在项目端核对操作记录、镜头版本、出片记录和成片，在助手端核对同名副本未动。关闭后恢复会话、换开发版本重启后分别只读回，确认没有再改或再出。项目端收回授权后旧会话不能再发，新会话开不了。
5. **撤销和清理**。在助手端退出这次 Codex 登录，核实撤销结果，再停进程、清这次副本。不要动本地共用测试登录。按自动回归、真实模型、同机多实例、跨机实测分别报告，缺条件的标未验，不能用模拟模型或机器名代替真机证据。

## 目录

```
server/main.ts         组装各部分、打印配对链接、配置 tailscale serve
server/http-server.ts  所有请求的入口：会话和来源校验，再分给 Hono、事件流、插件转发或界面
server/compression.ts  文本响应边传边压（br、gzip）：哪些压、ETag 的后缀和还原、攒批和冲刷（`docs/specs/console.md` 的"进程和数据"）
server/web.ts          界面：默认读 dist/（入口页带版本、资源长期缓存），开发模式或没打包时用中间件模式的 Vite
server/event-sockets.ts 事件流的 WebSocket：/api/events 和对话的事件流、心跳
server/app.ts          Hono 应用，接口都挂在 /api 下
server/pair.ts         pnpm pair
server/data-dir-lock.ts 数据目录锁：复用 updater 的写锁，说明占用和异常，退出时释放
server/desktop.ts      通过本机管理通道接入桌面窗口，传就绪、会话数、语言、空闲检查和更新消息。服务端口和登录自启见 service/desktop-instance.ts、service/desktop-login.ts
server/updates.ts      /api/updates：把桌面程序报的更新状态给页面，检查、重启更新转给桌面程序（只有发布版）
server/db-migrations.ts 库的版本和迁移：读版本、降级不开、核验备份、失败回滚事务
server/migration-start.ts 启动和延迟打开插件时核对库、协调快照、按库迁移并同步进度
server/migration-listener.ts 启动期间给已连接设备只读显示进度
server/node-runtime.ts 清单命令是 node 的插件用哪个程序跑（桌面程序里是它自己的 Electron）
server/onboarding.ts   上手检查：逐项跑命令、写明缺什么
server/gate-page.ts    不经 Vite 的配对页和"需要配对"页
server/projects.ts     项目列表：添加（认视频工程、分配项目 ID）、移除、按 ID 找目录
server/project-deletion.ts 删除工程：列出会删掉什么、按顺序删（关上工程、问插件、对话和检查点、项目目录），删目录前的核对、量目录大小，没删掉的记着、重试
server/browse.ts       浏览目录：列出一个目录下的子目录
server/project-files.ts 助手回复里的文件路径换成工程里的路径：相对工程根、按后半段找、工程外的不找；在浏览器里打开原文件（只给工程里的、浏览器能显示的种类，分段读）
server/project-creation.ts 新建：建目录，写项目 ID、标题和项目的工程、AGENTS.md、CLAUDE.md、.gitignore 和空白网页工程（@dfs/plugin-server/new-video），git init，第一次提交，加进列表；每步推进度，失败后能接着重试
server/paths.ts        ~ 展开、目录能不能用
server/settings.ts     设置的存取：声明、取值顺序（环境变量 > 存下的 > 默认）、校验、恢复默认、推事件
server/console-settings.ts 工作台自己的设置项（新建的工程放在哪、远程访问、内网直连、语言）和它们怎么生效
server/storage.ts      存储目录：检查（不在仓库和视频工程里、能写）、剩余空间、换目录（停下插件的写入、搬、切换、推给插件）、启动时收拾没搬完的
server/storage-move.ts 搬存储目录：同盘改名、跨盘拷和核对、失败时删掉拷过去的、进度
server/provider-settings.ts provider 的设置项、环境变量的存储钩子、按设置拼出会话配置（ProviderConfigs）
server/claude-auth-settings.ts Claude 的登录方式和登录配置：设置项、敏感值的存储、换进会话的环境
server/secrets.ts      敏感值：数据目录 secrets/ 下一个变量一个文件（0600）
server/tailnet.ts      远程访问的开关：排队配置或撤掉 tailscale serve，记下状态，开着时自己复查
server/reachability.ts 访问地址：本机、Tailscale、Tailscale 直连、内网直连各一条的种类、给谁用、状态和原因，设置页、配对、"需要配对"页和终端共用
server/tailscale.ts    tailscale 的解析、命令和报错分类
server/plugins/        插件清单、进程（项目插件和全局插件）、交设置的值和存储配置（host.ts）、插件的设置注册成设置页的分区（settings.ts）、转发（proxy.ts）、助手用插件工具的路由和工具令牌（agent-tools.ts）、建成声明：读工具返回里的 `dfs/created`、`/host/created` 交给哪个对话、推 `created`，工具返回里的插件卡片 `dfs/card`（created.ts）、插件卡片记成对话的条目（cards.ts）、插件用工作台的接口 `/host/`（host-api.ts：项目列表、对话的标题和工程、建成声明、插件卡片、插件之间的调用）、项目移除时推给插件的事件（host.ts 的 notify）、删除工程时问插件、项目目录打不开时以只清理的方式起项目插件（project-delete.ts、host.ts 的 launchDeleteOnly）、每天叫醒声明了 `daily` 的全局插件（daily.ts）、请默认助手按格式写一次内容（generate.ts）
server/plugins/file-actions.ts 文件菜单里插件的项：照清单转给插件；向跑着的插件发一次请求在 plugins/ask.ts
server/items/          项目内容和书签（`docs/specs/console.md` 的"项目书签和查找"）：合各插件的结果、认定位（project-items.ts），书签的库表（bookmarks.ts），问插件（plugin-items.ts），谁在用（item-uses.ts），工程文件（file-items.ts），接口（routes.ts）
server/media.ts        工具返回的图片：按内容哈希存进数据目录的 media/
server/threads/        对话：库表读写（store.ts）、轮次、插话和批准（conversations.ts）、问题卡片的回答对不对得上（questions.ts）、空对话的例句按清单的环节和项目的引擎挑（thread-examples.ts）、选中信息和交接卡片拼成给助手的说明（pick-prompt.ts、card-prompt.ts）、开会话时给助手的说明：工作台说明和各插件的流程和目录、交 skill 的目录、`<view_context>`、设置里看的每个 skill 和对话开头的每个话题（agent-instructions.ts）、负责人删掉的 skill（removed-skills.ts），视图链接怎么写（link-instructions.ts）、事件的补发和续接（stream.ts）
server/orchestrator/   编排：派子对话、写回和唤醒父对话、层数和权限的限制、问题卡片代答（orchestrator.ts），工作台自己的 MCP 和工具的说明（mcp.ts）
server/worktrees.ts    子对话的 git 工作树：开（分支 dfs/<对话>）、结果里的提交和改动、删之前查没合回去的、删掉、删工程时全删、爬坡用的链运行目录、提交一轮、取出一轮
server/climbs/         爬坡（`docs/specs/console.md` 的"爬坡"）：循环、停下、接着跑、挑一轮、收尾、取出一轮（climbs.ts），停的条件、推荐和交给改、评两方的话（judge.ts），工具（mcp.ts），库（store.ts），读插件的声明、调插件的范围和截帧（targets.ts），页面的接口（routes.ts），给插件的 /host/climbs（host-routes.ts）
server/titles/         工作台自己起对话的标题（`docs/specs/console.md` 的"起标题"）：挑哪家、最便宜的模型（cheapest.ts），提示词和读回的标题（prompt.ts，提示词的中英两份在 agent-text/titles/），超时、同一个对话只起一个、日志（titler.ts），新建时起、第一轮结束后再起、重新起标题、不盖负责人的（thread-titles.ts）；临时会话是 `agents/codex.ts` 和 `agents/antigravity.ts` 的 `oneShot`
server/checkpoints/    检查点：影子仓库（shadow-repo.ts）、一轮里谁改的（recorder.ts）、撤销的三方合并和写回（undo.ts）
server/agents/         适配器：交给助手的 skill 和认不了时的索引（skills.ts）、Claude（Agent SDK；模型的默认推理强度表在 claude-models.ts）、Codex（app-server 的 stdio 客户端，codex-rpc.ts 也是 agy 的 JSON-RPC 客户端）、Antigravity（`agy acp` 的 ACP 适配器 antigravity.ts，消息和批准的映射 antigravity-mapping.ts，连接和缓存身份 antigravity-runtime.ts）、Pi（`pi --mode rpc` 的适配器 pi.ts，JSONL 通道 pi-rpc.ts，映射 pi-mapping.ts，挂给 pi 的扩展 pi-extension.ts）、权限模式表、消息映射；会话配置（session-config.ts）、启动参数拆词（cli-args.ts）、状态和启用（registry.ts）、安装方式和最新版本（maintenance.ts）、立即更新（updates.ts）
server/testing.ts      测试用的工具：临时目录、假工程、测试仓库的 git 命令、假助手。测试用的工作台在 test-console.ts，用到的测试直接静态引用它：不从 testing.ts 转出，否则用到这些工具的测试都算受版本影响；也不在用例里动态加载，加载整套服务的时间会算进用例和钩子的时限
server/test-fixtures/  测试插件 echo-plugin（声明了一项马上生效、一项重启后生效的设置；也记下收到的存储配置和工作台的事件、能调 `/host/projects` 和别的插件；删除工程时回会删的、留着的，按环境变量回不能删、没删掉的，记下是不是以只清理的方式起的；地址带 `card` 时是一张测试用的插件卡片：报高度、能加一行、能请工作台换页，`call-host` 能代调 `/host/` 的任意接口）和它的全局版 echo-global（声明了存储，同一个 server.ts）、录下来的 tailscale 输出、录下来的助手消息（agents/，路径换成 /work/video；Pi 的是真 pi 接一个本机的脚本模型录的，`message_update` 去掉了每块都带的整条消息，系统提示和历史不留）
shared/api.ts          接口的类型，server 和 web 共用
shared/items.ts        项目内容和书签的接口类型、条数上限
shared/event-stream.ts 事件流的地址和关闭码
shared/timecode.ts     帧号换秒和时间码，server 和 web 共用
shared/provider-models.ts 模型列表的排序、隐藏、收藏，设置页和输入框共用
shared/model-traits.ts 推理强度的档和名字、模型不支持时怎么回退，server 和 web 共用
shared/plugin-sections.ts 插件的设置分区的 ID（plugin:<插件>）
shared/home-path.ts    家目录下的路径写成 ~/…，界面显示和服务端的提示共用
shared/raw-files.ts    浏览器能直接打开的文件种类和它们的类型、打开原文件的地址，server 和 web 共用
shared/first-sentence.ts 一段回复的头一句（去掉 Markdown 的记号），小对话的展开条和系统通知共用
shared/build.ts       入口页里写界面版本的 meta 名，server 和 web 共用
shared/edition.ts     打包变量：发布版还是自用版、能不能用 Claude 订阅
shared/claude-auth.ts Claude 的登录方式、各方式要填的项和对应的环境变量，server 和 web 共用
shared/project-title.ts 工程在界面上的名字：标题和目录名哪个当主名，页面和 `/host/projects` 共用
shared/thread-actions.ts 运行中、等批准的对话为什么不能归档、删除，对话和工程"已经删了"的说法，server 和 web 共用
web/                   Vite + React 页面，@ 指向 web/src
  public/notify-sw.js  系统通知的 service worker：作用域 /notify-sw/，不接管页面，只处理点通知（聚焦工作台标签页、换到那个对话，没有就新开）
  src/index.css        先引 `@dfs/ui/theme.css`（coss 的主题、字体、base 层），后面是工作台自己的（`sm` 断点改成 48rem、项目色 --badge-1…6、Claude 的品牌色、滚动条、Markdown 的样式）
  src/pages/           全部项目、设置、整页打开的插件（plugin-page.tsx），都是盖在内容区上的页面（components/shell/app-shell.tsx 的 ContentFrame）
  src/components/shell/ 布局：只挂一次的外壳（app-shell.tsx 的 ShellFrame：侧栏、内容区、添加项目的弹框；对话的两栏 Workspace：分隔线、最大化、收起；手机的顶栏 MobileBar；没有对话的页面的路径一条和页头 ContentFrame、content-header.tsx）、侧栏（sidebar.tsx，coss 的 Sidebar：窄栏、项目切换 new-thread-menu.tsx、清单声明的项目内容、收件箱 needs-you.tsx、项目会话和跨项目查找 thread-list.tsx，项目栏能收起，宽屏的设置页换成设置的分区，手机上是抽屉）、对话栏顶上和手机顶栏的项目菜单（project-menu.tsx）、对话那一行的右键菜单和删除、丢掉新对话的确认（thread-menu.tsx：右键、菜单键、长按怎么开、怎么关）、工程的图标（project-badge.tsx）、对话和工作面板之间的切换和打开工作面板（chat-panel.tsx）；从库选用盖的那一层（library-layer.tsx）
  src/components/work-panel/ 一个对话的工作面板：标签栏（标签名带扩展名时从中间省略的是 tab-name.tsx）、告诉视图底边被盖住多高（view-insets.ts）、窗口（每个标签一个 iframe，藏起来的不改尺寸，按窗口键开的拼上键值）、新标签页（work-panel.tsx），清单声明的几种窗口、标签状态、这个对话的记录和归属、正在显示时和地址栏互相同步、挂哪些 iframe（use-work-panel.ts）
  src/App.tsx          路由：地址换成页面或要显示的对话，进工程的地址和旧地址转过去；留着的对话按挂上的先后挂着（conversation-slot.tsx：一个对话的对话栏和工作面板，没在显示时藏起来），没有对话的页面盖在上面
  src/components/plugin-pane.tsx 一个插件的视图：iframe 的地址只在挂上时定、给视图发主题和布局、显示没显示（visibility-changed）、转发视图的请求、定位参数（view-params）、停了和没加载出来的错误态；视图开着弹框时把视图四周压暗、视图的位置空着（view-modal-shade.tsx，四周几块的位置在 lib/view-modal.ts）
  src/components/item-menu.tsx 右键菜单的公共部分：在整页上听带 `data-<种类>-menu` 的元素（右键、菜单键、长按）、怎么关、弹出的菜单、第一行、按组画各项和灰掉的原因、复制完的提示；菜单键、长按、能打字的输入框、点在选区上这些判断用 `@dfs/ui/lib/context-menu`；浏览器自己的菜单由 `@dfs/ui/lib/use-context-menu` 的 `blockNativeMenu` 一律挡掉（输入框和选中的字除外，`main.tsx` 装一次）
  src/components/plugin-icon.tsx 清单里的图标名对应的 lucide 图标，认不出的用通用的窗口图标
  src/components/empty-area.tsx 整块的空状态放在区域的 40%（EmptyArea），整块的载入中（LoadingArea：图标方块里转圈和标题，过 300ms 还没好才画，`@dfs/ui/lib/loading-delay`）
  src/components/error-text.tsx 出错说明：显示第一行，原始的报错收在能展开的"详情"里；请求连不上、回的不是 JSON 时 lib/api.ts 照这个写法给出中文的原因
  src/components/missing-page.tsx "找不到"的页面：图标、标题、一句说明、回全部项目，没有这个页面、对话、项目、插件共用
  src/components/key-hint.tsx 键盘提示的按键（`Kbd`、`KbdHint`）：只在主指针是精细指针时显示，工作台里画按键都用它
  src/components/projects/ 添加项目的弹框照 T3 Code 的命令面板（coss 的 CommandDialog）：本机目录（浏览）、新建；删除工程的确认弹框（delete-project-dialog.tsx）
  src/components/items/ 项目栏的项目书签（bookmarks-section.tsx）、查找和添加的面板（items-dialog.tsx）、书签按钮（bookmark-toggle.tsx）；取数和存在 lib/project-items.ts，打开和引用在 lib/item-open.ts
  src/components/settings/ 设置页：分区列表（settings-nav.tsx：宽屏在侧栏，手机在页里）、给助手的说明（agent-instructions-settings.tsx：skill、对话开头的说明一行一项，skill 能删除、恢复，点开弹窗看全文；限定引擎的标签、弹窗里去掉和名字重复的标题在 lib/agent-instructions.ts）、面板和行（settings-layout.tsx，每组一张 coss 的 Card）、按声明画输入的一行（setting-field.tsx）、插件的分区和"重启插件"（declared-settings.tsx）、各分区的面板（存储是 storage-settings.tsx：目录、浏览、搬的进度）；管理助手（manage-agents.tsx，开关、移除、状态点在 agent-controls.tsx，和各 provider 的分区共用）；每个 provider 一个分区（provider-settings.tsx 和它的环境变量、模型、强调色、打码，Claude 的登录方式是 claude-auth-settings.tsx）；插件分区下面这个浏览器的本地缓存（local-cache-panel.tsx，只用 @dfs/contracts/local-cache）
  src/components/chat/ 对话这一栏（爬坡的卡片是 climb-card.tsx，设置是 climb-setup.tsx，取数和说法在 lib/climbs.ts）：排布照 T3 Code，部件用 coss 的 Chat UI（ui/chat/）和组件；时间线和工作记录、批准、问题卡片和它的记录（question-card.tsx）、输入框（coss 的 Composer）、模型选框（provider-model-picker.tsx 是按钮和弹出层，model-picker-content.tsx 是左边一列和模型列表，composer-model-effort.tsx 是推理强度和底下一条，composer-permissions.tsx 是权限模式）、工具图片和大图（tool-images.tsx）、选中信息的卡片（pick-card.tsx）、交接卡片（handoff-card.tsx，输入框上方和对话里共用；输入框上方叠着的几张是 composer-cards.tsx）、插件卡片（plugin-card.tsx：视图的 iframe、跟着视图报的高度、插件没在运行时的一行）、长消息的收起展开和复制原文（long-message.tsx）、助手回复里指向本机文件的链接（file-link.tsx）和视图链接（view-link.tsx）、对话里的右键菜单（chat-menu.tsx：每个对话栏一份，元素登记自己是什么，右键时按 ID 取）、工作面板最大化时浮在视图上的小对话（mini-chat.tsx：展开条、紧凑的消息列表，输入框是对话栏挪过来的那一个）；搬自 T3 Code 的文件见 THIRD_PARTY_NOTICES.md
  src/lib/             换手机布局的宽度（layout.ts 的 `WIDE_QUERY`，和 `index.css` 里 coss 的 `sm` 断点同是 768）、地址的解析、对话页的查询参数、进工程和整页的地址（routes.ts）、留着的对话（deck.ts：最近 5 个、按归属挂、新对话变成对话）、所有工程的对话列表和这个页面见过的已删对话、已删工程（threads.ts）、平铺的对话列表：置顶、草稿、按负责人动作时间的次序，更早的、已归档、子对话挂父对话（thread-list.ts），项目筛选按设备记（thread-filter.ts），默认项目（default-project.ts），指针在侧栏里时先按原次序摆（held-order.ts），看过和标为未看（thread-seen.ts），状态到点重算（attention-clock.ts）、收件箱收哪些、先后和变淡（needs-you.ts），每行的状态字和摘要（needs-reason.ts）、右键菜单的项和复制完的提示（context-menu.ts）、对话右键菜单的项和灰掉的原因（thread-menu.ts）、全部项目一行的菜单（project-menu.ts）、删除工程的弹框开哪个工程、能不能点删除、这个标签页删过哪些（project-delete.ts）、侧栏插件项的菜单（plugin-menu.ts）、工作面板标签的菜单和窗口的链接（tab-menu.ts）、对话里的消息、链接、改动卡片、交接卡片、工作记录的菜单和复制的内容（chat-menu.ts）、改名置顶归档删除的请求（thread-actions.ts）、留着的对话里有没有写了一半的东西（draft-content.ts）、工程的插件状态（project-plugins.ts，对话和侧栏共用）、这个标签页最近显示的对话（last-conversation.ts）、页外提醒：哪些变化要提醒、有没有标签页看着、通知的一句话（attention.ts），前台后台、几个标签页里谁发、发通知、点通知换对话（outside-attention.ts），通知开关按设备记、能不能用、要权限、注册 service worker（notify.ts）、全局插件的状态（global-plugins.ts，侧栏和页面共用）、存储目录的状态和换目录（storage.ts）、布局按设备记的值：侧栏收起、展开的子对话、工作面板的比例和最大化收起、每个对话的标签记录的 key（layout-prefs.ts）、工作面板的标签规则、标签 ID（窗口和窗口键）、标题和图标、每个对话的记录、地址和标签的互相转换（work-panel.ts）、标签栏里其余标签放得下哪几个、固定组改不改图标、放工具的视图给标签多宽、滚轮换算（tab-strip.ts）、已配对的设备（devices.ts，侧栏和设备面板共用）、设置页现在是哪个分区、读到没有（use-settings-section.ts）、访问地址（reachability.ts，跟着 reachability 事件更新）、配对和地址的名字、二维码（pairing.ts）、项目的图标（project-badge.ts）、项目列表、添加弹框的状态（projects.ts）、全部项目的表格放不下时藏哪几列（project-table.ts）、浏览目录的路径和筛选（browse-path.ts）、主题存在本机（theme.ts）、provider 的状态（providers.ts，跟着 providers 事件更新）、模型选框的宽度和几列怎么分、列表、快捷键和换模型时推理强度等怎么跟着变（model-picker.ts）、对话栏的标题、消息和输入框共用的一列（chat-column.ts）、负责人的长消息算不算长和收起时切在哪（long-message.ts）、时间线的事件归并（thread-state.ts）和折叠（timeline-rows.ts）、对话栏顶上的标题（thread-switcher.ts）、事件流的连接和重连（console-socket.ts：`@dfs/ui/lib/event-socket` 加上查 `/api/session` 和对话不存在的 4404）、视图发来的消息（发消息、填输入框、给助手的上下文、打开视图、换到工作台里的地址）按归属转给视图所属的对话、发出后告诉这个对话的视图（view-bridge.ts），插件卡片的地址和高度（plugin-card.ts），给助手的上下文按对话、按交它的视图记着、随这个对话的下一条消息带上（view-context.ts），视图请求打开别的视图时开哪种窗口、在工作面板里开还是换页面、对话里的视图链接、视图 iframe 的地址带的工程和归属（view-open.ts，每个对话和整页按归属接请求的是 components/use-view-open.ts），交接卡片和发出去的消息（handoff.ts）、助手回复里指向本机文件的链接怎么认、在哪种窗口里开（file-links.ts，换成的工程路径按页面记在 located-files.ts）、等批准时输入框是拒绝还是插话（composer-mode.ts）、问题卡片的草稿和交上去的回答（question-draft.ts）、空对话的例句按项目取一次记着（thread-examples.ts）、小对话的消息列表怎么排、展开条写的头一句、"在完整对话里看"停在哪一条（mini-chat.ts）、助手建了东西时按对话、按一轮自动开哪些窗口，负责人动过标签后这一轮不再开（created-open.ts）、本地缓存面板的行和大小（local-cache.ts）、新建的几步和各步的状态（creation.ts）
vite.config.ts         root 是 web/，打包输出到 dist/（`--mode release` 时到 dist-release/web/），按模式定义打包变量
vitest.config.ts       收 server/**/*.test.ts 和 web/src/**/*.test.ts，按模式定义打包变量
scripts/               打包变量的名字和取值（edition.ts）、打发布版的服务并查有没有漏掉的订阅代码和 Remotion 的须知（bundle-server.ts）、生成第三方许可列表（third-party.ts：构建时由 vite.config.ts 调，桌面打包时按装进包的依赖重写）
```

界面默认读 `dist/`，页面不带 Vite 客户端，工作台重启时页面不整页重载；开发模式（`DFS_CONSOLE_DEV=1`）或 `dist/` 不在时用中间件模式的 Vite。Vite 的热更新 WebSocket 挂在一个不监听的 `http.Server` 上，由 `http-server.ts` 校验会话后再交给它；`allowedHosts` 放开，因为每个请求都已经要会话。

## 写法约定

- 代码零注释，含义靠命名；要说明的约束写进本文件或 `docs/`。注释检查是仓库根的 `scripts/check-comments.ts`（`*.gen.ts` 除外），`node ../scripts/check-comments.ts . --fix` 批量删除
- `biome-ignore` 也是注释，会被拦下，只能改代码满足 Biome 规则；Biome 配置在仓库根的 `biome.json`
- 颜色只用主题变量（`@dfs/ui/theme.css` 和 `web/src/index.css`），亮色和暗色都要成立；coss ui 有的组件一律用 `@dfs/ui/components/ui/` 里的（`decisions/0037`、`0059`），没有的用它的主题变量和基础组件拼
- 界面文字用中文，标识符用英文，对照见 `docs/glossary.md`
- 界面组件和通用小件（coss 组件、主题、语言、事件流、右键菜单的公共部分、剪贴板、拖文件的保护、路径、出错说明、载入中）从 `@dfs/ui` 引用（`packages/ui/AGENTS.md`），工作台里不另写一份；要改就改包
- 布局（侧栏的收起、对话列表收起的组、工作面板的比例、最大化和收起、每个对话开着的标签和归属）每台设备各自记在 localStorage，key 都在 `lib/layout-prefs.ts`；读写包在 try/catch 里，存不了时只在这个页面里记着
- 工作面板里的 iframe 和留着的对话不能挪位置、不能 `display: none`：挪动 DOM 会让 iframe 重新载入，`display: none` 让它变成 0 宽 0 高；挂上的视图、留着的对话都按挂上的先后排、只往后加（`lib/deck.ts` 的 `mountOrder`，不按最近用过的次序排），藏起来用 `visibility: hidden` 加 `inert`，iframe 的 `src` 只在挂上时定，之后的参数走 `ui/notifications/view-params`（`docs/specs/console.md` 的"工作面板"）
- 主题不是设置，每台设备各自记在 localStorage 的 `dfs-theme`；地址里的 `?theme=` 存在 sessionStorage 的 `dfs-theme-preview`、只改这个标签页。这两个 key 在 `lib/theme.ts` 和 `web/index.html` 的防闪烁脚本里各写一次，改名两处一起改（`theme.test.ts` 会查）
- 不认识任何具体插件，也不引用插件的代码；共用的约定放 `packages/contracts`
- 从别的项目搬代码时保留许可：代码里不能写注释，版权声明和改动说明记在 `THIRD_PARTY_NOTICES.md`
- 浏览器对同一主机最多 6 个 HTTP/1.1 连接（整个浏览器共用，别的标签页、前进后退缓存里的旧页面也算，剪辑视图的素材也从这里走），WebSocket 不占：推给页面的事件一律走 WebSocket（`lib/event-socket.ts`），不开 SSE、长轮询这类常驻的 HTTP 请求；`/api/events` 全页共用一个（`lib/events.ts`），对话的事件流只给正在显示的对话开一个（留着的别的对话关掉，再显示时续上）；常驻连接都经 `lib/while-shown.ts` 在 `pagehide` 时关、从缓存回来时重开
- ResizeObserver 的回调里不同步改它（或页面上别的 ResizeObserver，含 coss、base-ui 的）量着的元素的尺寸，否则浏览器报 "ResizeObserver loop completed with undelivered notifications"：要跟着尺寸改布局的，在回调里推到 `requestAnimationFrame`，内容变了要马上改的放进 `useLayoutEffect`（标签栏是 `work-panel.tsx` 的 `useTabStrip`）；回调里设 React 状态不算
- 子组件的 `useLayoutEffect` 里不读父元素传下来的 ref：React 先跑子组件的 layout effect、后挂父元素的 ref，父子一起新挂上时（如宽屏换到手机，顶栏整条换掉）读到的是 null，依赖又是稳定的 ref，之后不会再跑。要量所在的容器时从自己的元素往上找（`page-actions.tsx` 的 `useCompact` 用按钮那一格的 `parentElement`）
- 工具的单元测试用脱敏的消息夹具，真实程序联调另按[实测与数据隔离](#实测与数据隔离)执行
- 插件的工具（MCP）一律经 `/agent/mcp/<插件>` 由工作台转发：给助手的地址和请求头只在 `plugins/agent-tools.ts` 里拼，助手拿到的只有工具令牌

## 截图检查

需要截图时先 `pnpm build`（或带 `DFS_CONSOLE_DEV=1`），用上面的临时目录和空闲端口启动 `pnpm dev`，再用无头 Chrome 截图并输出控制台日志。URL 加 `theme=dark` 切暗色；它只改这个标签页（sessionStorage），不改设置，同一个标签页里接着截亮色要显式加 `theme=light`。没配对时所有页面都是"需要配对"页（状态 401，Chrome 会把这个 401 记成一条控制台错误）：

```bash
scratch="$(mktemp -d)" || exit 1
profile="$scratch/profile"
google-chrome --headless=new --window-size=1440,900 --virtual-time-budget=4000 \
  --user-data-dir="$profile" --enable-logging=stderr --v=0 \
  --screenshot="$scratch/console-dark.png" "http://127.0.0.1:<测试端口>/?theme=dark" 2>&1 | grep CONSOLE
rm -rf "$profile"
```

示例替换成测试实例的实际地址和端口。每个配置目录约 200MB，检查后清理本次截图和临时目录。

要看配对后的页面，用 `--remote-debugging-port` 启动无头 Chrome，通过 DevTools 协议操作：在和测试服务相同的 `DFS_CONSOLE_HOME`、`PORT` 和网络设置下运行 `pnpm pair`（0212 用 `pnpm isolated pair <轮名> <实例>`），打开它打印的链接（`/pair?theme=dark#token=…`，同一个配置目录里只要配对一次），等跳到 `/`，再去要截的页面、等待、截图；结束时按 PID 关掉 Chrome 再删配置目录。后台跑 `pnpm dev` 时用 `setsid pnpm dev &` 让它自成进程组，用 `ss -ltnp` 按端口找到监听的进程、`ps -o pgid=` 拿到进程组号，用 `kill -- -<进程组号>` 停掉整组；插件各自成组，由工作台退出时停掉，事后用 `ps` 确认没有剩下。不要用 `pkill -f`，它会匹配到执行它的 shell 自己，后面的删除就不跑了。
