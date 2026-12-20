# desktop

桌面程序（0128、0216）：Electron 外壳提供窗口、托盘、单实例和本机入口。安装包内的命令与外壳复用 `console/` 的服务和命令处理。旧连接列表和已配对工作台保留在独立窗口（`src/client/`、`src/ui/`）。做法见 `docs/specs/console.md` 的"一台电脑装一次"，部署见 `docs/architecture.md`，取舍见决策 0057、0068。

## 命令

在本目录运行：

| 命令 | 作用 |
|---|---|
| `pnpm build` | 类型检查，把主进程打成 `build/shell/main.cjs`、客户端页面的 preload 打成 `preload.cjs`（esbuild，CJS，`electron` 不打进去），客户端的本地页面打到 `build/shell/ui/` |
| `node scripts/dev-source.ts --target client --source <共享目录> --state <私有目录>` | 把已构建的连接页交给联调实例。两处都用绝对路径，第一次给两个不存在的新目录，后续沿用。只把 `--source` 共享给自己的设备（只读），从开发机终端另行核对 `publicKey`，私钥留在 `--state`。规则见 `docs/specs/development.md` |
| `pnpm build:dev-client` | 构建独立开发客户端到 `build/dev-client/`，Mac 打包和试用见下文 |
| `pnpm watch:dev-client --source <共享目录> --state <私有目录>` | 在开发机监听连接页源码和依赖，成功构建后按上面的规则签发；Ctrl+C 停止 |
| `pnpm stage --edition personal` | 按版本（`personal` 自用版、`release` 发布版）构建工作台和插件，拷进 `build/stage-<版本>/`：`app/`（外壳）和 `server/`（工作台、插件、contracts、ui，`pnpm install --prod` 平铺装依赖）。`--platform mac --arch arm64`（或 `--platform windows --arch x64`）装别的平台的原生包，跨平台时不跑依赖的安装脚本（esbuild 的会换回本机的二进制）；`--skip-build` 用已有的构建产物；`--version 0.2.0` 换版本号（CI 用 tag）；发布版的 `--update-feed <地址>` 换清单直链（默认 GitHub 上 `dfsmeme/dfs-console` 的 `releases/latest/download/update-v1.json`，只认 https 和本机 http）、`--update-key <公钥文件>` 换可信公钥（测试用；不给时读 `update-keys.json`，发布版一把都没有就失败） |
| `pnpm package --edition personal` | 用 electron-builder 打包暂存目录：Linux 出 AppImage 和 deb，macOS 出 dmg（只做本机签名 ad-hoc，只能在 mac 上打），Windows 出 NSIS 安装包，放在 `out/<版本>/`。Windows 在 Linux 上打：先 `pnpm stage --platform windows --arch x64`，再在 wine 镜像里跑 `package`（改 exe 的图标和版本信息要 wine），仓库和家目录照原路径挂进去：`docker run --rm --user $(id -u):$(id -g) -e HOME=$HOME -v $HOME:$HOME -w $PWD electronuserland/builder:wine node scripts/package.ts --edition release --platform windows` |
| `pnpm install:main` | 从本地 main 在每台电脑上打自用桌面包（`stage --edition personal --main` 只把工作台换成 `build:main`，保留发布版的 Claude 限制，不查公开更新），装到本机和 `--mac` 指的 Mac（`scripts/install-main.ts` 打包和分发，`scripts/install-package.ts` 在每台上换程序）。用法见[装到自己的电脑](../docs/release.md#装到自己的电脑) |
| `pnpm stage:server` | 打常驻服务包（0191、0198、0199，只在 Linux x64 上打）：构建工作台和插件，暂存进 `build/stage-server/<包名>/app/`（和 `stage` 的 `server/` 同一套，`scripts/stage-server-dir.ts`），加 Node 24（从 nodejs.org 下、按 SHASUMS256 核对，缓存在 `build/cache/`）、`bin/dfs-console` 和 `version.json`，打成 `build/dfs-console-server-<版本>+<构建>-linux-x64.tar.zst`。`--edition personal|release`（默认自用版）；`--platform win32`（只能配 `--edition release`）出 Windows x64：版本目录里是 `app/`、`node/node.exe`、`version.json`、`server-keys.json`（没有 `bin/`，不许有符号链接和硬链接：`node_modules/.bin` 和 `@dfs` 工作区链接去掉），打成 `<包名>-win32-x64.tar.zst` 和 NSIS 每用户安装程序 `<包名>-win32-x64-setup.exe`（makensis 用 electron-builder 缓存里的 Linux 版；启动器是 node.exe 改成窗口子系统、去掉签名、重算校验和的副本；`scripts/windows-installer.ts`、`scripts/windows-server-package.ts`），打完自动检查一遍。`--platform darwin`（只能配 `--edition release`，要 `rcodesign`：`--rcodesign <路径>`、环境变量 `RCODESIGN` 或 PATH）出 macOS arm64：版本目录和 Linux 一样带 `bin/dfs-console`，同样去掉链接，打成 `<包名>-darwin-arm64.tar.zst` 和 `<包名>-darwin-arm64.zip`（`DFS Console Server.app` 加中英说明）；`.app` 的主程序是 node 单文件程序（构建机的 Node 要和包里的同版本，postject 注入 `console/dist-release/mac-entry.cjs`），`Contents/Resources/package/` 是版本目录，没签名的 Mach-O 先补签，再用 rcodesign 给整个 `.app` 做本机签名（`scripts/mac-app.ts`、`scripts/mac-server-package.ts`），打完自动检查一遍。`--skip-build`、`--version`、`--node v24.x.y`、`--out <目录>`（包放哪，默认 `build/`）、`--server-key <公钥文件>`（换掉 `server-keys.json` 的公钥，只给测试用） |
| `node scripts/inspect-windows-installer.ts <安装程序> [--keys <公钥 JSON>]` | 用 7z 把 Windows 安装程序解到临时目录查：启动器是窗口子系统且没有签名表、node.exe 是控制台子系统且带签名、`launch.cjs` 和 `bin/dfs-console.cmd` 和生成的一致、`version.json` 是 win32 x64 发布版、`server-keys.json` 和 `update-keys.json`（或 `--keys`）一致、只带 nsExec 和 System 两个 NSIS 插件、没有 Remotion 和别的平台的原生包、没有构建机路径；有问题就失败 |
| `node scripts/inspect-mac-app.ts <zip> [--keys <公钥 JSON>] [--rcodesign <路径>]` | 把 mac 的 zip 解到临时目录查：Info.plist 和两种语言的显示名、主程序是带 `NODE_SEA` 段的 arm64 Mach-O 且有可执行位、每个 Mach-O 都有本机签名且各页哈希对得上（rcodesign 的 verify 不认本机签名，自己按 CodeDirectory 核对）、`CodeResources` 封的文件哈希都对、`version.json` 是 darwin arm64 发布版、公钥、没有别的平台的原生包和二进制、没有 Remotion 和构建机路径；有问题就失败 |
| `pnpm publish:server` | [自用通道](../docs/release.md#自用通道)发包、查有效期和续签，`trial` 签[试用包](../docs/release.md#试用包)。两者用不同的签名密钥 |
| `pnpm test` | 跑 `src/`、`scripts/` 下的 vitest 测试 |
| `pnpm release-manifest <命令>` | 签版本清单、发布、烟测、续签、查有效期、生成密钥（`docs/release.md`）；`node scripts/serve-fake-release.ts --root <目录> --port <端口>` 起本机假发布站，给它和更新的端到端试用 |
| `node scripts/icons.ts` | 用 Chrome 无头模式把 `resources/*.svg` 画成图标 PNG |

开发时直接跑仓库里的构建：先在 `console/` 跑 `pnpm build:personal`，再在本目录 `pnpm build && npx electron .`（服务就是仓库里的 `console/dist-personal/server.js`，插件照清单用 tsx 跑源码）。

## 规矩

- 打包时 `scripts/desktop-command.ts` 生成各平台的命令入口，用同一套 Electron 当 Node 跑 `service.js desktop`。只有单独的 `--quit` 不走服务入口，原样交给本安装的外壳（不带 `ELECTRON_RUN_AS_NODE`），返回外壳的退出码；Linux 另把非命令参数都交给外壳。外壳只主动响应用户打开、停止或更新。观察目录锁只能接回已经就绪的同一安装，断开不能自动启动。
- 只有打包好的发布版查新版本（发布地址写在暂存的 `app/package.json`），自用版和 `npx electron .` 不查；请求只带 `Accept` 和 `User-Agent`，不带 Cookie、令牌和本机信息。对着本地假发布站试查版：`pnpm build:dev-shell` 后 `DFS_DEV_UPDATE_FEED=http://127.0.0.1:<端口>/<o>/<r>/releases/latest/download/update-v1.json DFS_DEV_UPDATE_KEY=<测试公钥> npx electron .`；这两个变量只有开发构建认，`pnpm build`（打包用的）编出来的产物里没有它，别给打包的程序加别的换地址的口子
- 发布流程见 `docs/release.md`
- Linux 的安装目录、可执行文件路径不带空格：electron-builder 按 `productName` 定 `/opt/<名字>`，Linux 用 `dfs-console`，开始菜单的名字写在 `linux.desktop.entry.Name`；程序里显示的名字照旧取暂存的 `app/package.json`。Mac 的 `.app` 也不带空格，访达显示的名字由 `scripts/mac-name.ts` 写进各语言的 `InfoPlist.strings`：`CFBundleDisplayName` 必须等于文件名，翻译才生效。deb 的依赖、推荐写在 `scripts/builder-config.ts`，改了要在干净的 Ubuntu 上只用 `apt install ./xxx.deb` 装一遍试
- 桌面程序和常驻服务包暂存时，即使跳过构建，也要在所选版本的 `console/dist-personal/` 或 `console/dist-release/` 下同时带上 `server.js`、`service.js`、`resume-monitor.js`、`migration-listener.js`。Mac 和 Windows 的常驻服务成品解包后再查一次发布版的这四个入口。只检查新制品，不用这份清单判断旧安装能否迁移。
- 服务和插件整个放在 asar 外（`resources/server`）：插件在自己的目录里起进程，Vite、rolldown 这些读不了 asar
- 插件的服务端在打包时编成 `dist-server/`（`scripts/bundle-plugin.ts`）：`new URL('<相对路径>', import.meta.url)` 按打出来的文件改写，指向 `server/` 里 `.ts` 的当作另起的入口一起编；清单的命令 `tsx server/x.ts` 换成 `node dist-server/x.js`，工作台用自己的 Electron 当 Node 跑
- Windows 上起子进程用 contracts 的 `process.ts`（`.cmd` 转义、`windowsHide`、`taskkill` 停整棵树）；Windows 的分支在 Linux 上靠单元测试，没有 Windows 机器跑。wine 里装不上安装包（wine 的 `powershell.exe` 是空壳，安装包查不出程序有没有在运行，退出码 2），只能解开查结构：`7z x <安装包>.exe` 再 `7z x '$PLUGINSDIR/app-64.7z'`
- 暂存的 `app/package.json` 要有 `author`：Windows 的 exe 属性里"公司"取它，没有就是 Electron 自带的 GitHub, Inc.
- 自用版的剪辑预览由 Vite 在运行时加载。暂存时补齐预览、更换工程时的临时核验入口和注册合成所需的源码，以及 JSX 源码定位和 Service Worker 所需文件，清单以 `scripts/stage-server-dir.ts` 的 `stageEditorPreview` 为准。Vite 配置编进插件服务，不能在只读的安装目录生成临时文件，也不能把构建机路径写进产物。发布版去掉 Remotion 的包，打完查一遍（`stage-plan.ts` 的 `remotionLeftovers`），查到就失败
- 包里不带构建机的路径：暂存时删掉 pnpm 留下的 `node_modules/.modules.yaml` 和包自己 `node_modules/.bin` 里的包装脚本（`stage-plan.ts` 的 `pnpmLeftovers`），暂存完和打包完各查一遍构建机家目录、仓库目录（`filesMentioning`），查到就失败；`node_modules` 里和仓库装的同一个包、同一个版本、同一个相对路径的文件逐字节相同时算第三方原样带的，跳过并列出来（`splitUpstream`）；打包后的检查看暂存目录里对应的那份（`splitPackagedUpstream`），因为 mac 的本机签名会改写二进制
- 暂存时删掉 `node_modules` 里运行用不上的文件（`stage-plan.ts` 的 `prunableFile`：`.map`、类型声明、TypeScript 源码、Markdown、`test` 这类目录、lint 配置），LICENSE、NOTICE 这类留着；删前记下各包 `main`、`module`、`bin`、`exports` 指向的文件，删完少了就失败（`packageEntries`、`missingEntries`）。`node_modules` 外的文件（插件的 `AGENTS.md`、`skills/`）不动
- 第三方许可列表按暂存目录里装进去的包重写（`console/scripts/third-party.ts --installed`），加上 Electron；改了要去掉的包（开发用的、用不上的），`console/scripts/third-party.ts` 的同名清单一起改
- Agent SDK 自带的 Claude 程序不进包：工作台只驱动用户自己装的 `claude`
- 客户端窗口里主机的页面按不可信的远程网页对待：preload 只露出 `dfsUploads` 和 `dfsWindow`（叫出自己的窗口）、开沙箱、隔离上下文，会话加密落盘、只在主进程解密、请求时加进请求头；本地页面只经 `dfsClient` 那几个调用和主进程说话

## Mac 开发客户端（0214）

- 一次准备。开发机在 `desktop/` 跑 `pnpm build:dev-client`。把整个 `build/dev-client/` 经可信途径交给有 Node 24 和 npm 的 Mac 构建机。在该目录运行 `npm run package:mac`（首次需要网络，按本机架构下载 Electron，默认只做本机签名）。解开 `out/` 下的 zip，打开 `DFS Console Dev.app`。使用者只需这份应用，不需要 Git、Node 或源码。不要覆盖 `DFS Console.app`。主进程、preload 或运行时改动重复这一步。
- 连接。用每台联调工作台给的配对链接分别添加 Linux 和 Windows，选择各自的工程副本。通过“连接”菜单或 ⌘⇧L 切换。核对标题里的外壳版本、本机界面版本、对方名字和版本。浏览器另取 Linux 的配对链接，通过获准的浏览器地址进入。停掉 Windows 工作台应能看清原因并切回 Linux。
- 本机启用。开发机跑上面的 `watch:dev-client`，Mac 只读挂载共享目录。把终端给出的 `publicKey` 单独存成 Mac 上的纯文本文件，放在共享目录外。在原生菜单“联调 → 选择联调来源”依次选目录和公钥文件，对照开发机确认完整目录与公钥。以后每次开应用只核验并恢复上次的本机版本。用“联调 → 开始同步”接收新版本，“停止同步”结束接收。要更换来源，完全退出后把 `~/.dfs-console-dev-client/channel` 整个移到别处，再打开重新选，不动同级的 `desktop/`。
- 试换版。在新会话留草稿，分别改工作台开发页面、开发机的 `desktop/src/ui/`。查看远端变化和本机连接页变化，核对两个版本、草稿及已发消息数。试重载、退出再开、同步不完整或有签名但不能渲染的版本。核对原界面和连接可用。停止后再改，或将共享目录内容换成另一把开发钥匙签的版本，确认没有换页。对照正式应用、登录和更新设置。规则见 `docs/specs/console.md` 的“开发客户端”。

## Windows 联调实例

只用于本人控制的设备。构建含自用能力，禁止对外分发。工作台不会通过配对或互连开启联调。两端都用 Node 24 x64，不需要管理员权限、登录项或安装服务。

1. Linux 在仓库根装好依赖后进入 `desktop/`。给仓库外的两个新目录指定绝对路径，父目录要已存在。私有目录保存联调专用私钥、序号和分平台的依赖缓存。只把产物目录以只读方式提供给自己的目标机，使用已有的私有共享。

   ```sh
   pnpm build:dev-instance
   sha256sum build/development/dfs-development.cjs
   node scripts/dev-source.ts --target server --platform win32 --source /srv/lab/change-set --state /srv/lab/private
   ```

2. 一次性把 `dfs-development.cjs` 放到 Windows 独立工具目录。在 PowerShell 里核对文件摘要和 Linux 终端给出的 `publicKey`，不要从共享目录取公钥。示例假设 `Z:\change-set` 指向上面的产物目录，`D:\dfs-lab` 尚不存在。

   ```powershell
   Get-FileHash .\dfs-development.cjs -Algorithm SHA256
   node .\dfs-development.cjs --root D:\dfs-lab --name edit --source Z:\change-set --public-key "<带填充的标准 base64 公钥>"
   ```

3. 用单独的浏览器配置打开终端给出的本机配对链接，勿转发链接或记录配对码。端口首次自动分配。已配对的 `GET /api/session` 应返回 `host.name` 为 `[DEV] edit`，`host.version` 与终端当前版本相同。复开只需 `node .\dfs-development.cjs --root D:\dfs-lab`，没有共享时仍会核验并运行上次提交的版本。
4. 在 `D:\dfs-lab\projects\新品演示` 准备独立工程副本。只复制必需的工程和素材，核对真实路径和引用，排除链接、凭据、助手会话和用户数据。用两个目录中的同名素材核对预览、取帧、检查和短片输出，记录渲染器实际选用的设备和文件位置。软件渲染不算显卡验收。
5. Linux 分别改工作台界面和后台，每次只重跑第 1 步的 `node scripts/dev-source.ts` 命令。核对变更数、页面刷新、服务 PID 和已配对的版本。界面变化沿用进程，后台变化等出片等任务结束后重启。可在取文件时暂停共享，再恢复并核对续传。核验或试起失败应保留旧版本，修复后输入 `retry` 或提供更高版本。
6. 输入 `stop` 停止同步，待已经开始的切换完成后再发一个版本，核对运行版本不再变化。输入 `quit` 或按 Ctrl+C 等空闲后退出。核对正式安装、登录项、库、登录、原工程和更新设置保持原样。更换来源另选全新目录。

## 常驻服务包

给没有桌面的机器，自用版不带界面常驻（`decisions/0066`、`docs/specs/console.md` 的"常驻服务"）。包和清单只放本机，不进公开仓库、不传到任何发布页。

- 装：`tar -xf dfs-console-server-…tar.zst -C <新目录>`，再 `<新目录>/dfs-console-server-…/bin/dfs-console install`。默认装到 `~/.local/share/dfs-console-server`、单元 `dfs-console-server.service`、状态目录 `~/.local/state/dfs-console-server`、数据目录 `~/.dfs-console`（或 `DFS_CONSOLE_HOME`）、端口 9010，命令链接放 `~/.local/bin/dfs-console`；`--prefix`、`--unit`、`--state`、`--unit-dir`、`--data`、`--port`、`--link`、`--channel` 可改对应位置，`--no-link` 跳过命令链接，`--no-start` 只跳过本次启动。隔离安装用[下文的完整参数](#隔离安装服务包)。装好后开机由用户的 systemd 起（要 `loginctl enable-linger`）；数据目录被别的工作台占着时只设开机启动、这次不起
- 用：`dfs-console help` 列出全部命令。`start`、`stop`、`restart` 起停（stop 遇到会话、上传、出片在跑时不停，`--wait` 等完再停、`--force` 立刻停），`status` 看在不在跑、模式、版本、地址，`open` 打开本机地址，`pair` 拿配对链接；`install` 是常驻模式（开机就起），`uninstall` 回到普通模式（不开机起，程序、数据、配置都留着）。日志 `journalctl --user -u dfs-console-server` 或 `<数据目录>/logs/console.log`
- 升级或回退前先核对安装位置、选中的数据目录和 XDG 旧数据目录。等任务结束，停用或升级仍会访问同一份数据的独立旧桌面、旧服务、自启项及旧源码命令。旧默认入口可能搬走活动的旧库。旧检出的 `pnpm pair` 在管理通道不通时，即使显式指定活动目录也可能绕开锁写库。配对用当前安装的 `dfs-console pair`。不要在运行期间移锁、手工合并目录，也不要让外部旧程序重新启动。无法确认归属就保留原件，先核实相关安装和备份。
- 从仓库检出的临时单元换过来：先把在跑的对话、出片、上传等完；`systemctl --user stop dfs-console.service` 等它退出（数据目录锁放开），再 `dfs-console install`。数据目录、端口、`tailscale serve` 都不动，已配对的浏览器照旧进；仓库检出以后只给开发用
- 换回从仓库跑：`dfs-console uninstall`、`dfs-console stop`，再照原来的 `systemd-run --user --unit dfs-console …  pnpm --filter @dfs/console dev` 起
- 从源码合入到实际换版见[发包与上线](../docs/release.md#发包与上线)。首次建通道或更换签名密钥见[自用通道](../docs/release.md#自用通道)，核验失败、回退和退出恢复模式见[服务包失败与恢复](../docs/release.md#服务包失败与恢复)
- 本机的工作台占着 9010 和 `~/.dfs-console`：开发时 `pnpm dev` 另给 `PORT`（空着的端口）和 `DFS_CONSOLE_HOME`（临时数据目录），别和它抢

### 隔离安装服务包

Linux 上从解开的包运行 `install` 会写用户级 systemd 单元并启用自启，`--no-start` 只跳过本次启动。直接 `start` 也会安装、写单元和链接。旧包可能覆盖同名单元，指向其他 `current/bin/dfs-console` 的链接也可能被替换。只换 HOME、数据目录或程序目录都不够。

1. 用独立测试环境和专用用户管理器，隔离宿主总线和正式路径。涉及正式环境时，事前按授权核对并记录正式单元（`systemctl --user cat <正式单元>`）、启用和运行状态、程序目录下的 `install.json` 和命令链接指向，按需备份。勿改正式单元或给共享管理器设置全局环境。
2. 让测试环境和专用管理器从启动时就继承 `DFS_CONSOLE_TAILSCALE=off`。只在运行命令的 shell 里设置对已启动的管理器无效。**不要加 drop-in**。[托管归属检查](../docs/specs/console.md#桌面程序0128)在初装写入、启动、查询状态和读写自启时都会拒绝额外覆盖。
3. 用空的 HOME、XDG 目录和新临时根。选管理器能找到的单元目录（`systemd-analyze --user unit-paths`），核对所有真实路径（含 XDG 旧数据目录）和唯一的测试单元名，排除已有文件、链接、drop-in 和其他任务占用。用 `ss -ltn` 选项目段内空闲端口（不接受 0）。

替换占位符。安装前和每次启动前，在测试环境内核对管理器的实际环境和加载结果。

```bash
systemctl --user show-environment | grep -Fx DFS_CONSOLE_TAILSCALE=off
systemctl --user show --all -p Id,LoadState,FragmentPath,DropInPaths,NeedDaemonReload "dfs-iso-<任务>-<唯一后缀>.service"
```

确认第一条输出匹配行，第二条名称正确、`DropInPaths=` 为空、`NeedDaemonReload=no`。初装前还应为 `LoadState=not-found` 且 `FragmentPath=` 为空。任一项不符或无法确认隔离和变量生效，就不安装、不启动，换用一次性虚拟机或只查解包内容。

```bash
"<解包目录>/bin/dfs-console" install --prefix "<临时根>/program" \
  --unit "dfs-iso-<任务>-<唯一后缀>" --unit-dir "<已核对的用户单元目录>" \
  --state "<临时根>/state" --data "<临时根>/data" --port "<空闲端口>" \
  --no-link --channel "<临时根>/channel" --no-start
```

首次使用非默认 `--prefix` 时，安装命令会检查单元名、状态、数据、端口、链接选择和通道参数是否齐全，**不检查是否显式指定 `--unit-dir`**。已有安装会沿用记录。专测链接才改用 `--link "<临时根>/bin"`。

1. 核对 `<临时根>/program/install.json`、`current` 和命令链接。复查上面的环境和属性，确认 `LoadState=loaded`、`FragmentPath` 指向本次文件。测试单元应已启用但未运行（`systemctl --user is-enabled`、`is-active`）。用 `systemctl --user cat <测试单元名>.service` 核对启动路径、数据目录、端口和环境，确认没有覆盖或取消管理器传入的 `DFS_CONSOLE_TAILSCALE=off`。
2. 核对通过后执行 `"<临时根>/program/current/bin/dfs-console" start --prefix "<临时根>/program"`。查状态、更新、停止和取消自启同样用测试命令和前缀。用 `status` 核对远程访问已关闭，持锁进程与 `systemctl --user show -p MainPID <测试单元名>.service` 一致。
3. 试换版只用[临时通道和测试钥匙](../docs/release.md#自用通道)。仅在测试实例注入 `DFS_UPDATE_STOP_AFTER=<步骤>` 可模拟换版中断。
4. 结束后对准测试实例执行 `stop --wait`、`uninstall`，确认已停且禁用，再移除本次单元和临时目录，在测试环境执行 `systemctl --user daemon-reload`。按事前记录复核正式服务和链接。

遇到已加载的额外配置或归属不明，立即中止测试，保留核对结果，不要按名称停服、卸载或移除覆盖项。若已启动，从外部关闭本次独占的测试环境。发现误写时保留现场，按事前记录和授权恢复受影响的文件、链接和启用状态。需要重启正式服务时先核对授权和空闲情况。

## 试用

- 负责人的电脑上装着正式在用的桌面程序，占 9010 和 `~/.dfs-console`。工作者的自动化测试一律用临时数据目录在后台跑，不打开、不停止、不连接它，也不占它的窗口。改动合入 main 后由合入的工作者[装上去](../docs/release.md#装到自己的电脑)
- 隔离试用 Electron 用临时家目录（`HOME`）、独立的 `DFS_CONSOLE_HOME`、空闲的端口（`PORT`，项目段内用 `ss -ltn` 核对），默认设 `DFS_CONSOLE_TAILSCALE=off`。远程实测见[工作台指引](../console/AGENTS.md#实测与数据隔离)；Electron 的数据目录跟着数据目录走，单实例锁也是
- 不要在负责人的桌面上开窗口：起一个自己的 Xvfb（显示号不和已有的撞）和单独的 D-Bus 会话（`dbus-run-session`），不然托盘会挂到负责人的面板上；`--remote-debugging-port` 开 CDP 驱动窗口、截图，主进程用 `--inspect`
- 试客户端：主机和客户端各用一个临时家目录，确认主机的内网直连可用（默认开），配对新设备拿内网地址的链接给客户端；`--password-store=basic` 让 Linux 不去开系统钥匙串（会弹解锁框、卡住），这样只能试"简单加密"那条路。私有的 `XDG_RUNTIME_DIR` 也要设，不然会找到负责人桌面的钥匙串和门户
- 不在测试中打开外部链接。用这份安装的 `--quit` 退出桌面外壳。按隔离目录核对 `status`，已在运行的服务仍要用这份安装的 `stop` 停止。不能按进程名批量结束。
- 没有 libfuse2 的机器上，AppImage 打开窗口和执行命令都加 `--appimage-extract-and-run`。首次启动窗口会从独立目录重开，等窗口和服务就绪再查状态，不用启动命令的 PID 判断窗口是否还在。试旧版更新时用环境变量 `APPIMAGE_EXTRACT_AND_RUN=1`，让重启后的版本也解压运行。deb 可以 `dpkg-deb -x` 解到临时目录直接跑
- 没有 Xvfb 时可以起一个无头的 gnome-shell 当显示（`dbus-run-session -- gnome-shell --headless --wayland --no-x11 --virtual-monitor 1920x1080 --wayland-display <自己的名字>`，临时 `HOME`），程序带 `WAYLAND_DISPLAY=<名字> --ozone-platform=wayland` 跑；这时托盘挂不上，托盘的项看不到
- 试更新：用临时测试密钥（`pnpm release-manifest keygen --out <临时目录>/test.key`，公钥存一个文件），`serve-fake-release.ts` 起假发布站，`pnpm stage --edition release --version <旧> --update-feed http://127.0.0.1:<端口>/<o>/<r>/releases/latest/download/update-v1.json --update-key <公钥文件>` 打旧版本，再打新版本放进假站的草稿，`release-manifest sign`、`publish` 加 `--site`、`--feed`、`--public-key`、`--key`；v0.5.0 及更早的程序查的是假站的 `/repos/<o>/<r>/releases/latest`；"重启并更新"后新进程会继承旧进程的 `--remote-debugging-port` 套接字、CDP 连不上，要停掉重开
