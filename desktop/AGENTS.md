# desktop

桌面程序（故事 0128、0129）：Electron 外壳。当主机时只管窗口、托盘、只开一个和拉起工作台的服务；当客户端（`src/client/`，页面在 `src/ui/`）时本机不跑服务，只放连接列表和主机给的界面。核心在 `console/`。做法见 `docs/specs/console.md` 的"桌面程序"，打包见 `docs/architecture.md` 的"部署"，取舍见 `docs/decisions/0057`。

## 命令

在本目录运行：

| 命令 | 作用 |
|---|---|
| `pnpm build` | 类型检查，把主进程打成 `build/shell/main.cjs`、客户端页面的 preload 打成 `preload.cjs`（esbuild，CJS，`electron` 不打进去），客户端的本地页面打到 `build/shell/ui/` |
| `pnpm stage --edition personal` | 按版本（`personal` 自用版、`release` 发布版）构建工作台和插件，拷进 `build/stage-<版本>/`：`app/`（外壳）和 `server/`（工作台、插件、contracts、ui，`pnpm install --prod` 平铺装依赖）。`--platform mac --arch arm64`（或 `--platform windows --arch x64`）装别的平台的原生包，跨平台时不跑依赖的安装脚本（esbuild 的会换回本机的二进制）；`--skip-build` 用已有的构建产物；`--version 0.2.0` 换版本号（CI 用 tag）；发布版的 `--update-feed <地址>` 换清单直链（默认 GitHub 上 `dfsmeme/dfs-console` 的 `releases/latest/download/update-v1.json`，只认 https 和本机 http）、`--update-key <公钥文件>` 换可信公钥（测试用；不给时读 `update-keys.json`，发布版一把都没有就失败） |
| `pnpm package --edition personal` | 用 electron-builder 打包暂存目录：Linux 出 AppImage 和 deb，macOS 出 dmg（只做本机签名 ad-hoc，只能在 mac 上打），Windows 出 NSIS 安装包，放在 `out/<版本>/`。Windows 在 Linux 上打：先 `pnpm stage --platform windows --arch x64`，再在 wine 镜像里跑 `package`（改 exe 的图标和版本信息要 wine），仓库和家目录照原路径挂进去：`docker run --rm --user $(id -u):$(id -g) -e HOME=$HOME -v $HOME:$HOME -w $PWD electronuserland/builder:wine node scripts/package.ts --edition release --platform windows` |
| `pnpm stage:server` | 打自用版的常驻服务包（0191，只在 Linux x64 上）：构建工作台和插件，暂存进 `build/stage-server/<包名>/app/`（和 `stage` 的 `server/` 同一套，`scripts/stage-server-dir.ts`），加 Node 24（从 nodejs.org 下、按 SHASUMS256 核对，缓存在 `build/cache/`）、`bin/dfs-console` 和 `version.json`，打成 `build/dfs-console-server-<版本>+<构建>-linux-x64.tar.zst`。`--skip-build`、`--version`、`--node v24.x.y`、`--out <目录>`（包放哪，默认 `build/`）、`--server-key <公钥文件>`（换掉 `server-keys.json` 的自用通道公钥，只给测试用） |
| `pnpm publish:server` | 把服务包签好放进自用通道（0194，`docs/release.md` 的"自用通道"）：`--package <包>`，`keygen --out`、`renew`、`status`；`--channel`、`--key` 换通道目录和私钥（测试用） |
| `pnpm test` | 跑 `src/`、`scripts/` 下的 vitest 测试 |
| `pnpm release-manifest <命令>` | 签版本清单、发布、烟测、续签、查有效期、生成密钥（`docs/release.md`）；`node scripts/serve-fake-release.ts --root <目录> --port <端口>` 起本机假发布站，给它和更新的端到端试用 |
| `node scripts/icons.ts` | 用 Chrome 无头模式把 `resources/*.svg` 画成图标 PNG |

开发时直接跑仓库里的构建：先在 `console/` 跑 `pnpm build:personal`，再在本目录 `pnpm build && npx electron .`（服务就是仓库里的 `console/dist-personal/server.js`，插件照清单用 tsx 跑源码）。

## 规矩

- 主进程只管窗口、托盘、单实例、拉起和停掉服务、更新（`src/updates.ts`）；别的都放在服务里，服务不带界面也要能跑
- 只有打包好的发布版查新版本（发布地址写在暂存的 `app/package.json`），自用版和 `npx electron .` 不查；请求只带 `Accept` 和 `User-Agent`，不带 Cookie、令牌和本机信息。对着本地假发布站试查版：`pnpm build:dev-shell` 后 `DFS_DEV_UPDATE_FEED=http://127.0.0.1:<端口>/<o>/<r>/releases/latest/download/update-v1.json DFS_DEV_UPDATE_KEY=<测试公钥> npx electron .`；这两个变量只有开发构建认，`pnpm build`（打包用的）编出来的产物里没有它，别给打包的程序加别的换地址的口子
- 发布流程见 `docs/release.md`
- Linux 的安装目录、可执行文件路径不带空格：electron-builder 按 `productName` 定 `/opt/<名字>`，Linux 用 `dfs-console`，开始菜单的名字写在 `linux.desktop.entry.Name`；程序里显示的名字照旧取暂存的 `app/package.json`。deb 的依赖、推荐写在 `scripts/builder-config.ts`，改了要在干净的 Ubuntu 上只用 `apt install ./xxx.deb` 装一遍试
- 服务和插件整个放在 asar 外（`resources/server`）：插件在自己的目录里起进程，Vite、rolldown 这些读不了 asar
- 插件的服务端在打包时编成 `dist-server/`（`scripts/bundle-plugin.ts`）：`new URL('<相对路径>', import.meta.url)` 按打出来的文件改写，指向 `server/` 里 `.ts` 的当作另起的入口一起编；清单的命令 `tsx server/x.ts` 换成 `node dist-server/x.js`，工作台用自己的 Electron 当 Node 跑
- Windows 上起子进程用 contracts 的 `process.ts`（`.cmd` 转义、`windowsHide`、`taskkill` 停整棵树）；Windows 的分支在 Linux 上靠单元测试，没有 Windows 机器跑。wine 里装不上安装包（wine 的 `powershell.exe` 是空壳，安装包查不出程序有没有在运行，退出码 2），只能解开查结构：`7z x <安装包>.exe` 再 `7z x '$PLUGINSDIR/app-64.7z'`
- 暂存的 `app/package.json` 要有 `author`：Windows 的 exe 属性里"公司"取它，没有就是 Electron 自带的 GitHub, Inc.
- 发布版去掉 Remotion 的包，打完查一遍（`stage-plan.ts` 的 `remotionLeftovers`），查到就失败
- 包里不带构建机的路径：暂存时删掉 pnpm 留下的 `node_modules/.modules.yaml` 和包自己 `node_modules/.bin` 里的包装脚本（`stage-plan.ts` 的 `pnpmLeftovers`），暂存完和打包完各查一遍构建机家目录、仓库目录（`filesMentioning`），查到就失败；`node_modules` 里和仓库装的同一个包、同一个版本、同一个相对路径的文件逐字节相同时算第三方原样带的，跳过并列出来（`splitUpstream`）；打包后的检查看暂存目录里对应的那份（`splitPackagedUpstream`），因为 mac 的本机签名会改写二进制
- 暂存时删掉 `node_modules` 里运行用不上的文件（`stage-plan.ts` 的 `prunableFile`：`.map`、类型声明、TypeScript 源码、Markdown、`test` 这类目录、lint 配置），LICENSE、NOTICE 这类留着；删前记下各包 `main`、`module`、`bin`、`exports` 指向的文件，删完少了就失败（`packageEntries`、`missingEntries`）。`node_modules` 外的文件（插件的 `AGENTS.md`、`skills/`）不动
- 第三方许可列表按暂存目录里装进去的包重写（`console/scripts/third-party.ts --installed`），加上 Electron；改了要去掉的包（开发用的、用不上的），`console/scripts/third-party.ts` 的同名清单一起改
- Agent SDK 自带的 Claude 程序不进包：工作台只驱动用户自己装的 `claude`
- 客户端窗口里主机的页面按不可信的远程网页对待：不给 preload、开沙箱、隔离上下文，会话只在主进程的内存里、请求时加进请求头；本地页面只经 `dfsClient` 那几个调用和主进程说话

## 常驻服务包

自用版不带界面常驻（`decisions/0066`、`docs/specs/console.md` 的"常驻服务"）。包和清单只放本机，不进公开仓库、不传到任何发布页。

- 装：`tar -xf dfs-console-server-…tar.zst -C <新目录>`，再 `<新目录>/dfs-console-server-…/bin/dfs-console install`。默认装到 `~/.local/share/dfs-console-server`、单元 `dfs-console-server.service`、状态目录 `~/.local/state/dfs-console-server`、数据目录 `~/.dfs-console`（或 `DFS_CONSOLE_HOME`）、端口 9010，命令链接放 `~/.local/bin/dfs-console`；`--prefix`、`--unit`、`--state`、`--unit-dir`、`--data`、`--port`、`--link`、`--no-link`、`--no-start` 换掉。装好后开机由用户的 systemd 起（要 `loginctl enable-linger`）；数据目录被别的工作台占着时只设开机启动、这次不起
- 用：`dfs-console pair` 拿配对链接，`dfs-console status` 看版本和单元；日志 `journalctl --user -u dfs-console-server` 或 `<数据目录>/logs/console.log`
- 从仓库检出的临时单元换过来：先把在跑的对话、出片、上传等完；`systemctl --user stop dfs-console.service` 等它退出（数据目录锁放开），再 `dfs-console install`。数据目录、端口、`tailscale serve` 都不动，已配对的浏览器照旧进；仓库检出以后只给开发用
- 换回从仓库跑：`systemctl --user disable --now dfs-console-server.service`，再照原来的 `systemd-run --user --unit dfs-console …  pnpm --filter @dfs/console dev` 起
- 合并后上线（经自用通道）：在合并后的 main 检出里 `pnpm stage:server --out <仓库外的新目录>`，再 `pnpm publish:server --package <包> --notes "<改了什么>"`（迁移数据有风险的照 `docs/release.md` 加 `--migration` 这些）；主机上 `dfs-console update --check` 看到新版，看一眼没有在跑的对话、出片、上传，再 `dfs-console update`（服务查到、下好之前会写"还没下好"，等一会儿再跑）。它自己备份库、换、核验、删旧版本，只留 `previous`；换完 `dfs-console status` 看版本和"上次换版"，`curl` 查 `http://127.0.0.1:9010/pair` 回 200、`/api/projects` 回 401，日志没有报错。换不过去时看 `~/.local/state/dfs-console-server/update.log`
- 装（第一次，或通道还没建、包里还没有自用公钥时）：照上面"装"，用默认参数 `<解开的目录>/bin/dfs-console install`（装成新的 `versions/<版本>+<构建>`，`current` 指过去、`previous` 留着上一个，重启单元并等它就绪），核对同上；核对通过后删掉 `versions` 里既不是 `current` 也不是 `previous` 的版本目录（目录是只读的，先 `chmod -R u+w` 再删）
- 建自用通道（一次）：`pnpm publish:server keygen --out ~/.config/dfs-console-release/server-signing.key`（不打印私钥，备份自己做），公钥加进 `desktop/server-keys.json` 提交，打包、装上这一版，再把它 `publish:server` 进通道，`dfs-console update --check` 写"通道认得，已是最新"
- 自动安装（默认关）：主机上 `dfs-console update --auto on [--hour <时>]` 打开、`--auto off` 关；`dfs-console status` 看开没开、上次顺延的原因。顺延写在服务日志（"维护时段：这次不装，…"）和状态目录的 `maintenance.json`
- 恢复模式（换版后新版没过核验、库又变了）：打开 `http://127.0.0.1:9010/` 看是哪个库、备份在哪；停服务，从备份拷回那个库，`dfs-console update --leave-recovery`
- 退回上一个构建：`cd ~/.local/share/dfs-console-server && ln -sfn "$(readlink previous)" current.tmp && mv -T current.tmp current && systemctl --user restart dfs-console-server`
- 服务占着 9010 和 `~/.dfs-console`：开发时 `pnpm dev` 另给 `PORT`（空着的端口）和 `DFS_CONSOLE_HOME`（临时数据目录），别和它抢
- 试用一律用临时目录和 `dfs-iso-<任务>` 开头的单元名（`--prefix`、`--state`、`--unit`、`--data`、`--link`、`--channel`），另写一个 drop-in 加 `DFS_CONSOLE_TAILSCALE=off`；用完 `systemctl --user disable --now` 再删单元文件和 drop-in。试换版用临时密钥（`publish:server keygen --out <临时目录>/server.key`，公钥存一个文件给 `stage:server --server-key`）和临时目录当通道；`DFS_UPDATE_STOP_AFTER=<步骤>` 让 `dfs-console update` 记下那一步后自己 SIGKILL，试半路停下

## 试用

- 一律用临时家目录（`HOME`）、空闲的端口（`PORT`，9011–9019 里 `ss -ltn` 看空着的）和 `DFS_CONSOLE_TAILSCALE=off`；Electron 的数据目录跟着数据目录走，单实例锁也是
- 不要在负责人的桌面上开窗口：起一个自己的 Xvfb（显示号不和已有的撞）和单独的 D-Bus 会话（`dbus-run-session`），不然托盘会挂到负责人的面板上；`--remote-debugging-port` 开 CDP 驱动窗口、截图，主进程用 `--inspect`
- 试客户端：主机和客户端各用一个临时家目录，主机在设置里打开内网直连，配对新设备拿内网地址的链接给客户端；`--password-store=basic` 让 Linux 不去开系统钥匙串（会弹解锁框、卡住），这样只能试"简单加密"那条路。私有的 `XDG_RUNTIME_DIR` 也要设，不然会找到负责人桌面的钥匙串和门户
- 别在测试里点主机页面上的外部链接：系统浏览器是负责人桌面上的程序。停测试的程序用 `dfs-console --quit` 或只给 Electron 主进程发 SIGTERM（它会先停服务；别 `pkill -x` 按名字全杀，会丢刚配对的 cookie），别杀外面的 `dbus-run-session`，不然服务没人停、成了孤儿
- 没有 libfuse2 的机器上 AppImage 加 `--appimage-extract-and-run`（试更新时用环境变量 `APPIMAGE_EXTRACT_AND_RUN=1`，重启后的新版本才跟着带上）；deb 可以 `dpkg-deb -x` 解到临时目录直接跑
- 没有 Xvfb 时可以起一个无头的 gnome-shell 当显示（`dbus-run-session -- gnome-shell --headless --wayland --no-x11 --virtual-monitor 1920x1080 --wayland-display <自己的名字>`，临时 `HOME`），程序带 `WAYLAND_DISPLAY=<名字> --ozone-platform=wayland` 跑；这时托盘挂不上，托盘的项看不到
- 试更新：用临时测试密钥（`pnpm release-manifest keygen --out <临时目录>/test.key`，公钥存一个文件），`serve-fake-release.ts` 起假发布站，`pnpm stage --edition release --version <旧> --update-feed http://127.0.0.1:<端口>/<o>/<r>/releases/latest/download/update-v1.json --update-key <公钥文件>` 打旧版本，再打新版本放进假站的草稿，`release-manifest sign`、`publish` 加 `--site`、`--feed`、`--public-key`、`--key`；v0.5.0 及更早的程序查的是假站的 `/repos/<o>/<r>/releases/latest`；"重启并更新"后新进程会继承旧进程的 `--remote-debugging-port` 套接字、CDP 连不上，要停掉重开
