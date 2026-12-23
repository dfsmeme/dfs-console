# 发布流程

[合入 main](../AGENTS.md#验证与合并) 后，由合入的工作者接着[装到自己的电脑](#装到自己的电脑)，不用另外授权。发版把签好的产物交到指定通道，部署才把目标主机换到该构建。分别按授权执行，发到已开启自动安装的通道也可能触发后续部署。

| 用途 | 清单与签名格式 | 从哪里取、信哪把钥匙 |
|---|---|---|
| [公开桌面版](#公开桌面版) | `update-v1.json` · `dfs-console-update-v1` | 公开仓库 GitHub Releases 的 latest 直链，桌面公钥，只有桌面安装包 |
| [自用常驻服务](#自用通道) | `server-v1.json` · `dfs-console-server-v1` | 主机本地目录，自用公钥，限自用服务包 |
| [试用](#试用包) | `trial-v1.json` · `dfs-console-trial-v1` | 离线 `.dfs-trial` 文件，桌面公钥，限发布版服务包 |

格式参与签名，三种清单互不通用。以下 `pnpm release-manifest`、`pnpm stage` 和假发布站命令在 `desktop/` 运行。其余 pnpm 命令从仓库根运行，服务包脚本由根目录转到 `desktop/`，路径参数用绝对路径。主机命令 `dfs-console` 指目标安装的 `<程序目录>/current/bin/dfs-console`（Linux），先核对命令指向和 `<程序目录>/install.json`。

## 发布前

- 对准已验证的 main 提交、构建版本、目标平台和通道。打包前查 `git status`，打包后核对提交号和产物。服务包输出放仓库外的新目录，`--out` 不改变内部暂存目录 `desktop/build/stage-server/`，同一工作区串行打包。
- 对照上一版检查工作台和插件的库迁移、额外权限、可否回退。涉及迁移时在[隔离副本](../console/AGENTS.md#需要工作台数据副本时)验证备份、迁移、重新打开和失败恢复。上线前先为工作台和插件的库做一致备份，核对备份可恢复、可用空间充足。工作台及插件的库快照不含视频工程和外部存储，受影响内容另行备份。
- 签名时按风险加 `--migration "<迁移风险说明>"`。不可逆再加 `--irreversible`，需手动迁移再加 `--manual-migration`，两者都要求有迁移说明。额外权限用 `--permission "<权限说明>"`。仅写迁移说明会提示风险。不可逆、手动迁移或额外权限会阻止自动安装，要求显式确认。适用于 `release-manifest sign`、`publish:server` 和 `publish:server trial`。

## 版本号

- `vX.Y.Z`，tag 和 `desktop/package.json` 的 `version` 一致；CI 打包时传 `--version vX.Y.Z`，脚本去掉前缀 `v`
- 只发正式版：草稿、预发布不在 `releases/latest` 里，装好的程序查不到
- 从 main 装到自己电脑的用 `X.Y.Z-main.<UTC 年月日时分>.g<提交号>`，`X.Y.Z` 是公开最新版的下一个补丁号。构建脚本仍核验公开清单来确定版本号，装好的自用版不查公开更新。前后两次从 main 打的按时间排先后

## 装到自己的电脑

负责人的 Linux 和 Mac 各自从源码构建带 Remotion 的自用桌面包，Claude 仍限 API key 或云厂商（[决策 0071](decisions/0071-main-desktop.md)）。只供本人使用，不发布、不放进试用包。每个改动验证并合入 main 后，由合入的工作者直接装到负责人的每台电脑，不等另外安排。只改文档、测试等不进安装包的内容不用装。在仓库根运行：

```sh
pnpm install:main --mac <Mac 的 SSH 主机名> --wait
```

- 打的是本地 main 已提交的内容（`--ref` 换别的提交），工作区里没提交的不算。两台同时各打各的包，都打好才依次安装，任一台失败就暂停后面的安装。不给 `--mac` 就只装本机；`--build-only` 只打包不装
- 有会话、上传、出片在跑的那台不装，命令失败并写明原因。`--wait` 等它们结束再装。工作者一律带 `--wait`，不用等键鼠空闲
- 同时有几个改动要装就排队，一次装完再装下一个。后装的要包含先合入的：从最新的本地 main 装，不用 `--ref` 指更早的提交。几个改动挨着合入时，最后一个装一次就够
- 装之前看各台有没有没用完的连接码、刚开始的登录或配对，有就等它用掉或过期：重启会打断它们
- 装完核对在跑的版本，没过就报错，把上一个能用的程序留在旁边的 `.previous`，不自动换回：新版可能已经改过库。原来开着窗口的会重新打开，`--open` 一律打开。数据、连接、登录、自启都不动
- Linux 装在 `~/Applications/dfs-console.AppImage`，带应用菜单项和 `~/.local/bin/dfs-console`，文件名不带版本，需要 libfuse2。Mac 装在 `/Applications/dfs-console.app`，显示为 DFS Console。两台后续都用上述命令更新。切换时停服务后先持有安装锁再退出旧外壳，防止其抢装公开更新。保留更新设置。手动改装公开版将无法打开已有的 Remotion 工程，工程文件仍保留，重新从 main 安装即可继续使用
- Mac 日常更新保留 `/Applications/dfs-console.app` 目录本身。程序坞的书签记录目录的文件编号，同路径整包改名仍会改变编号。安装器先核验暂存包签名，将它移到 `.previous`，用 `renamex_np(RENAME_SWAP)` 一次交换两包的 `Contents`，再核验安装位置的签名。原程序这时在 `.previous` 里，待运行版本和数据库核验通过才删除。正式版下载 dmg 后手工覆盖不经过这个流程
- Mac 安装器在停服务前，按单实例锁里的进程号核对应用标识、安装路径和窗口进程是否已启动完成。只请求停止核对前的服务实例。拿到安装锁后重新核对窗口，再通过 [NSRunningApplication.terminate](https://developer.apple.com/documentation/appkit/nsrunningapplication/terminate%28%29) 请求正常退出。包内 `--quit` 会短暂启动第二个外壳，程序坞也能收到它的就绪通知，安装器不走这个入口。
- 核对失败、退出请求遭拒或原进程和锁未在限时内退出时，安装器不强退、不换包。若此时服务已停，旧窗口会显示断开。安装器无法确认服务是否由用户主动停止，不自动重启。等安装命令结束，确认仍是旧包且没有待恢复的换版后，可从程序坞或托盘重新打开，或只用包内命令 `start` 起服务。
- Mac 自动恢复由系统自带的 `osascript` 调用 [NSWorkspace](https://developer.apple.com/documentation/appkit/nsworkspace/openconfiguration/activates)，关闭激活和加入[最近项目菜单](https://developer.apple.com/documentation/appkit/nsworkspace/openconfiguration/addstorecentitems)，只请求启动指定位置的应用一次。窗口首次显示不拿焦点。启动报错或超时仍保留旧包，先核对进程与日志，不重发启动请求。`--open` 沿用原来的打开方式。只有服务时用包内 `start`，原先都没开时核验后再 `stop`。后台服务不继承打包用的临时目录。
- Mac 的最近项目菜单和程序坞分开核对。安装前、退出后、重开后和至少 75 秒后复查程序坞的固定项和最近使用的应用。逐项核对 GUID 和书签指向的文件编号，同一有效目录也可能对应多个图标。安装器不改已有记录，旧的重复项可等系统自然替换，或只把最近使用区域里多余的图标拖出程序坞，看到“移除”再松开
- 打包日志在每台的 `~/.cache/dfs-console-build/`。Mac 上要有 Node 24 以上和 pnpm（Homebrew 的即可）
- 不签清单、不上传，也不动公开发布和自用通道

## 桌面数据库保护

- AppImage、Windows 自动安装和 `install:main` 的 `install-package` 在服务停止后持有同一把数据目录锁，换包前给选中的本机工作台拍快照。另一服务还占着目录就不换。mac、deb 手工覆盖、老安装器首次换入新版没有这一步，新程序首次打开原库、发现程序版本改变或需要升级时，在任何迁移前补拍。不能保护用户在外部安装器中删掉的文件。桌面接入已有常驻服务时，只换外壳，不停服、不为外壳单独备份或回退服务数据。服务包仍按 0194/0200 用自己的维护锁、换版记录和 `update-*` 快照。
- 快照位于 `<数据目录>/backups/upgrade-<时间>-<编号>/`，包括顶层 `*.db` 及 `data/<插件>/` 下至多两层非隐藏子目录内的库，保留相对路径。包括 `console.db`、`data/assets/assets.db`、`data/styles/style-library.db`、`data/styles/effects/effect-library.db`、`data/storyboard/storyboard.db` 和 `data/shotlist/shotlist.db` 中实际存在的库。在线备份含已提交的 WAL 内容，`snapshot.json` 记时间、库名和版本。**只备份 SQLite**，另行保全视频工程、素材原件、插件文件、密钥、桌面登录和外部存储。运行中才出现的旧插件库另在库旁 `.backups/` 留单库副本。
- `database-state.json` 记上次就绪的程序版本、库清单和尚待核验的目标及快照。旧安装器另查 `desktop/update-install.json`。断电重开，逐库对照现库、快照和版本，已提交的步骤跳过，未提交的由 SQLite 回滚。快照不完整、原库丢失或版本异常时保留现场，先看 `logs/console.log`、`logs/desktop.log` 和上述记录。未登记过、无历史记录且文件和配套日志都不存在的库无法与从未使用区分，旧安装升级前应另核对目录和原有备份。
- 出错先停写，退出目标服务和自启项，保全数据目录（包括 `-wal`、`-shm`、`-journal`）、程序、记录、日志和快照。核实路径、权限、空间后优先用同一新版继续。换回程序前核对各库完整性和版本，新建库只有完全空白才算兼容；不能只看 `.previous`。任何自动换回都不还原数据。`install:main` 失败留旧程序供核对，手工换包需自行保留程序。
- 确需恢复时，先在独立目录按快照清单复制出整套库，逐个核对 `PRAGMA integrity_check` 为 `ok`、`PRAGMA user_version` 等于清单，并用匹配版本隔离验证项目、会话和设置。确认快照后的写入可能丢失且获准后才在停服状态切换至验证过的一致副本，不混入现库的日志或其他批次的库。快照、恢复现场和用户自备份不自动轮换。手工清理前确认新版已核验且没有未结记录引用，另留可恢复的副本。`.partial` 不作恢复依据。

## 公开桌面版

1. 改 `desktop/package.json` 的 `version`，在根目录 `pnpm notices` 重新生成第三方声明，一起提交到私有仓库的 main
2. 在待发布提交上核对 `pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm test` 和[发布前检查](#发布前)结果
3. 按[公开仓库](#公开仓库)的检查和审阅要求运行 `pnpm export:public --out <公开仓库的本机目录>`，核对导出提交后按授权推送公开仓库的 main，再在公开仓库打 tag `vX.Y.Z`、推 tag。只打轻量 tag（`git tag vX.Y.Z`）：带注释的 tag 会记下打 tag 的人的邮箱
4. CI（`.github/workflows/release.yml`）：Linux x64 跑 lint、类型检查和测试；Linux x64、macOS arm64、macOS x64、Windows x64 各打发布版（`stage --edition release` 和 `package`；Windows 在 Linux 机器上交叉打，`package` 在 `electronuserland/builder:wine` 镜像里跑），mac 查本机签名（`codesign` 显示 `Signature=adhoc`）；汇总后算 `SHA256SUMS.txt`，建草稿 Release，传齐安装包和 `SHA256SUMS.txt`，正文用 `.github/release-notes.md`。CI 不碰签名私钥
5. 负责人在草稿里写"改了什么"（托盘和设置页"更新"显示的就是这一段，签进清单后就定了；签完再改正文要重签）
6. 在持有私钥的那台电脑上（`desktop/` 目录，`DFS_UPDATE_SIGNING_KEY` 指着私钥文件）：
   - 按[发布页清单](#发布页上要有的)核对平台是否齐全。运行 `pnpm release-manifest sign --tag vX.Y.Z`（按风险带上面的参数）。下载草稿中识别出的安装包，逐个核对大小、sha256 和 `SHA256SUMS.txt`，补齐正文中的公钥指纹。序号默认接着公开清单加一。上传签好的 `update-v1.json` 后，用 `desktop/update-keys.json` 回读验签，对照本地核算的包名、大小和哈希
   - 下载 AppImage、一个 dmg 和 Windows 的 exe 能打开的打开试一次（没有 Windows 机器时请有的人试）
   - `pnpm release-manifest publish --tag vX.Y.Z`：再回读验一次（清单、发布页的大小、`SHA256SUMS.txt` 三边对上）才发布
   - `pnpm release-manifest smoke --tag vX.Y.Z` 检查公开直链、签名、版本和各包固定地址的可达性与大小，不重新下载整包计算哈希

发布前失败就停在草稿，查明原因、修正后重新签验。草稿重签默认仍以公开序号为基准。发布或续签后烟测失败时先核实发布页和直链实际内容，暂停分发，排除缓存或网络问题后复测。已发布的坏包用新版本修正。桌面自动安装失败看 `<数据目录>/logs/desktop.log`，新版核验通过才清理 `.previous`。主机数据不兼容时保留现场，按[退回旧版本](../README.md#退回旧版本)处理，另核对插件库。

## 发布页上要有的

| 文件 | 用来 |
|---|---|
| `update-v1.json` | 版本清单（`specs/console.md` 的"版本清单"）：装好的程序从 `releases/latest/download/update-v1.json` 读它发现新版本、核对安装包；没有它，0183 以后的程序写"找不到发布" |
| `dfs-console-X.Y.Z-release-x86_64.AppImage` | Linux，装好的程序自己下载、换 |
| `dfs-console-X.Y.Z-release-amd64.deb` | Linux（Debian、Ubuntu），提醒去下载 |
| `dfs-console-X.Y.Z-release-arm64.dmg`、`-x64.dmg` | macOS，提醒去下载 |
| `dfs-console-X.Y.Z-release-x64.exe` | Windows 10、11 的安装包（NSIS，不签名），装好的程序自己下载、换 |
| `SHA256SUMS.txt` | 每个安装包一行 sha256（`sha256sum` 的格式）；给人手动核对，也给 v0.5.0 及更早的程序（它们经 GitHub REST 查版、靠它校验）。先一直传，什么时候停另定 |

- 文件名一直照上面：v0.5.0 及更早的程序按这些名字找包，第一个带公钥的版本靠它们升上来，升上来以后改读清单
- 正文：改了什么、下载哪个、怎么核对校验和、mac 第一次打开怎么点"仍要打开"、Windows 的 SmartScreen 怎么点"仍要运行"（模板里有）、签名公钥指纹（签名时自动加）
- 发布后不换已发布的安装包：清单和校验和对不上，装好的程序不会装；有问题就发下一个版本号

## 签名密钥

- 离线的 Ed25519 密钥。私钥放在持有它的那台电脑上、仓库外、只有本人能读的文件里（`chmod 600`，签名命令见到别人能读就不签），另有备份；不进仓库、安装包、CI 和日志。签名、续签命令从 `--key` 或 `DFS_UPDATE_SIGNING_KEY` 读路径，私钥用口令加密的，口令放 `DFS_UPDATE_SIGNING_PASSPHRASE`
- 生成：`pnpm release-manifest keygen --out <私钥文件>`（有口令时先设 `DFS_UPDATE_SIGNING_PASSPHRASE`）：私钥只写进文件、不覆盖已有的，屏幕上只打印公钥和指纹。公钥加进 `desktop/update-keys.json`（`{"keys":[{"publicKey":"…","fingerprint":"…"}]}`），指纹写进下面的"指纹"
- 发布版暂存时 `update-keys.json` 里没有公钥就失败；`pnpm stage --edition release --update-key <公钥文件>` 换成测试公钥，只给测试用
- 测试一律用临时测试密钥，放临时目录，用完删掉

## 指纹

程序内置的公钥对不对，按指纹核对：这里写一份，每版发布页正文写一份（签名时自动加），两处一致、和 `update-keys.json` 算出来的一致才算对。

- 正式公钥：`a11d 0bd8 9d6f 97c6 b0e7 7894 8c1c fba3 a787 6986 f62c 42fe c268 d94d d20a be68`

## 续签

三种清单有效期均为 60 天。公开桌面和自用通道的 `status` 只读验签，显示版本、序号和到期时间，不用私钥。退出码 0 正常，1 剩余不足 14 天或已过期，2 读取或验签失败。查版拒绝过期清单，先核对时钟。上次验过的结果和已核对的包仍可能可用。

| 目标 | 检查 | 没有新版且临近到期时，在签名机续签 |
|---|---|---|
| 公开桌面版 | `pnpm release-manifest status` | `pnpm release-manifest renew --tag vX.Y.Z`，只续已发布的最新版，替换清单、回读并自动烟测。替换期间直链可能短暂 404 |
| 自用通道 | `pnpm publish:server status` | `pnpm publish:server renew`，同包续签，回读验签并核对包后替换清单。自定义通道两条命令都带 `--channel <目录>` |

续签保持版本和包不变，序号递增，更新签发和过期时间。再用对应的 `status` 核对，验签失败先查公钥、通道和文件来源。试用包没有独立的 `status` 或 `renew`，过期重新签发并交付。

## 桌面版换钥

- 换新钥：先发一版程序，`update-keys.json` 里新旧两把公钥都有；这期间的清单用两把私钥都签（`--key` 给两次，`signatures` 里两项）；大多数人升上来以后，去掉旧公钥再发一版，旧私钥销毁
- 私钥丢了或泄露：没法让装好的程序自己换钥。发一版带新公钥的程序（用还能用的旧钥签，泄露的就只能请用户手动下载），在发布页、README 写明，旧公钥从 `update-keys.json` 删掉

## 测试发版脚本

在 `desktop/` 用临时密钥和本机假发布站，不碰公开仓库的 Release。`node scripts/serve-fake-release.ts --root <目录> --port <端口>` 起假站（目录里 `download/<tag>/` 放文件，`<tag>.json` 写 `{"draft":true,"body":"…"}`；`faults.json` 让某类地址回指定的状态码），发版命令加 `--site <目录> --feed http://127.0.0.1:<端口>/<o>/<r>/releases/latest/download/update-v1.json --public-key <测试公钥文件> --key <测试私钥文件>`。

## 公开仓库

私有仓库留着全部历史（里面有私人邮箱、本机路径、真实项目的内容），公开仓库不是它的镜像，每次同步是一个新提交（0134）。

- 先核对目标确为干净的公开仓库 main，备好需保留的未跟踪或忽略文件，导出会替换 `.git` 以外的内容。`pnpm export:public --out <目录>` 把私有仓库 main 的树（只取提交了的，工作区的改动不带）拷到临时目录，去掉 `scripts/public/rules.txt` 的 `[exclude]`，跑发布前扫描，再比对 `THIRD_PARTY_NOTICES.md` 和现在的依赖；都过了才把目录换成这份树、提交一个新提交，第一次就是根提交。不推送
- 只扫不提交：`pnpm export:public --dry-run`；单扫一个目录：`node scripts/public/scan.ts <目录>`
- 提交作者写 `tim`，邮箱是负责人 GitHub 账号的 noreply 地址（`gh api user` 只取 id 和 login，拼成 `<id>+<login>@users.noreply.github.com`）；提交信息只写私有仓库的提交号。公开仓库的本机目录里用 `git config --local` 设好同样的 `user.name` 和 noreply 的 `user.email`，在那里手动提交或打 tag 也不会用到本机的私人邮箱；目录没了就用 `gh repo clone` 拉回来，别让导出从根提交重来
- 扫描查：负责人用过的邮箱（从私有仓库的 git 配置和提交记录里取，按哈希比，不写出明文）、`/home/<名字>`、`/Users/<名字>` 这类用户目录（`[placeholders]` 里的假名字除外）、真实项目的名字（`scripts/public/private-words.txt`，只在私有仓库）、图片视频音频（`[media]` 里的除外）、密钥形状的长串、`.env`。扫到写明文件、行、哪一类，不打印命中的值，什么都不改就停
- 扫到了在私有仓库里改源头：真实项目的例子换成中性的，本机路径换成假名字，确实能公开的图片加进 `[media]`；不在公开仓库里手改（下次导出会被盖掉）。新的真实项目开做时，把名字加进 `private-words.txt`
- 第一次导出由负责人逐项看过才推送、公开；以后每次推送前看一眼这次提交的差异
- 公开仓库只收 issue，先不收 PR；安全问题走 GitHub 的私密漏洞报告（Private vulnerability reporting），建好仓库后在仓库设置里打开（`CONTRIBUTING.md`）

## 自用通道

[自用常驻主机](decisions/0066-resident-server-package.md) 从本机目录收新版。下面按 Linux x64 说明。通道放在仓库和数据目录外，含 `server-v1.json` 和 `packages/`（本次和上一份包）。发包命令默认用 `~/.local/share/dfs-console-channel/`，核对安装记录的 `channel`，不同则给发包、查询和续签命令都传 `--channel "<通道目录>"`。主机查版从安装记录取路径。

- 首次建通道用独立的 Ed25519 密钥。持有人在专用目录执行 `pnpm publish:server keygen --out <私钥文件>`，目录 0700、文件 0600。私钥默认 `~/.config/dfs-console-release/server-signing.key`，也能用 `--key` 或 `DFS_SERVER_SIGNING_KEY` 指定。单独备份，不打印或放进仓库、包、日志和截图。公钥加进私库的 `desktop/server-keys.json` 后打包。首次安装、包里没有公钥或丢失自用私钥时，按[服务包安装](../desktop/AGENTS.md#常驻服务包)装带可信公钥的包，核验后从同一包建立通道，此时 `dfs-console update --check` 应显示已是最新。旧密钥丢失时另建通道，保留旧通道供核对。
- 测试用[隔离安装](../desktop/AGENTS.md#隔离安装服务包)和临时密钥，`stage:server` 加 `--server-key <测试公钥文件>`，`publish:server` 和续签显式传临时 `--channel`、`--key`，`status` 传临时 `--channel` 和 `--public-key <测试公钥文件>`（单行 base64）。

### 发包与上线

1. 完成[发布前检查](#发布前)。确认命令指向目标主机，先用 `dfs-console status` 核对当前构建、数据目录、端口、单元和自动安装设置。若开了自动安装，先核实维护时段和已有待装版本，避免在使用中部署。在仓库根按顺序执行以下命令，自定义通道和迁移参数按上文补齐。

   ```bash
   pnpm stage:server --out "<仓库外的新目录>"
   pnpm publish:server --package "<刚生成的服务包绝对路径>" --notes="<改了什么>"
   pnpm publish:server status
   ```

   默认打自用版，取 `dfs-console-server-<版本>+<构建>-linux-x64.tar.zst`。用 `--notes="…"` 可保留以 `-` 开头的说明，迁移和权限参数加在发包命令上。脚本核对包名、类别、版本、签名公钥和已有清单，默认拒绝 `.dirty` 和更旧的构建。拷包、核对大小和 sha256，签名、回读验签并复核包后才替换清单。核对输出中的构建、序号和有效期，失败先查原因，勿跳过校验或继续部署。[续签](#续签)不换包。

2. 在主机运行 `dfs-console update --check`，确认认得通道且目标构建正确。它直接读取清单，参考 `<状态目录>/update-check.json` 的已见序号和摘要做防回放检查，不下载、不刷新服务缓存。`dfs-console update` 通过管理通道向服务取包，服务未运行时自行查、下。设置页和换版都可能复用查版结果，距上次请求不足 5 分钟可能仍显示旧结果，失败还可能保留上次有效包。未下载好时等复用期或冷却结束，再从设置页检查。已有待装包（`ready`，未标为失败版本）时，更新器会沿用它，过了 5 分钟也不一定读新清单。待装版本与目标不符就暂停部署，核实该包能否先装，勿删查版记录或反复重启。
3. 查各设备的会话、排队和待批准任务、出片和上传，核实没有未保存编辑、在途写入或其他忙碌任务，确认可短暂断开。忙或无法确认就推迟。空闲后执行 `dfs-console update`。提示未下好时等下载校验完成再试。需确认的版本先落实备份、迁移和权限安排，再在主机用 `dfs-console update --confirm`。维护锁、空闲复查、库快照与换版核验见[常驻主机换版](specs/console.md#常驻主机换版0194)。
4. **核验结果**。再跑 `dfs-console status`，核对版本加构建号、上次换版结果和当前运行状态，检查 `systemctl --user status <单元名>`、`journalctl --user -u <单元名>`、`<状态目录>/update.log` 和 `<数据目录>/logs/console.log`。用不带登录信息的请求检查 `http://127.0.0.1:<端口>/pair` 回 200、同地址 `/api/projects` 回 401。若已配置转发，核对原入口、目标端口、访问控制和设备重连。核对工作台及插件库能打开、迁移版本符合预期、原项目和会话可读。命令退出或单元活跃本身不能证明换版成功。

自动安装默认关。主机用 `dfs-console update --auto on [--hour <开始整点>]` 开、`dfs-console update --auto off` 关。维护时段内按[自动安装的空闲条件](specs/console.md#常驻主机的自动安装0195)判断，忙则顺延。原因见服务日志和 `<状态目录>/maintenance.json`。

### 服务包失败与恢复

- 先查 `dfs-console status`、`<状态目录>/update.log` 和 `<状态目录>/update-switch.json`。换版中断会按事务记录续判，勿并发换版、删锁或改指向。换前的在线快照在 `<数据目录>/backups/update-<时间>-<编号>/`，`snapshot.json` 记库名和版本。核验成功后 `current` 指新版，`previous` 保留上一构建。它只保留程序，不能据此判断库能否降级。
- 新版核验失败时，更新器停新版，比对旧服务停下时和当前各库的 `PRAGMA user_version`。原有库都在、完整且版本相同，新增库确认是空白第 0 版，才自动换回旧程序并恢复原 `previous`。不会拿备份覆盖现库。成功上线后若另需撤回，优先用修正后的新构建，手动退回前须停写、备份并验证旧程序与所有现库兼容，不能直接改链重启。
- 不兼容时 `current` 也会指回旧版，但只在本机 `http://127.0.0.1:<端口>/` 返回恢复页（503），不开库。按页上列的库、备份和日志定位问题。先停目标服务，保全现库及对应的 `-wal`、`-shm`、事务记录和日志。核对快照与受影响库，确认可能丢失快照后的写入且获准恢复后，才按一致的备份恢复所需库，勿混用遗留日志文件。备份不全、原版本不可读或无法确认兼容时保留现场，先解决数据问题。
- 只有事务在 `recovery` 且库已处理好时才运行 `dfs-console update --leave-recovery`。它停服务重查同一兼容条件，仍不兼容就重启恢复页并报错。兼容才恢复原指向、完成回退、启动旧服务。按上面的上线核验复查旧版和数据。

## 试用包

[0200](stories/0200-trial-package-update.md) 的发布版服务包走离线文件。经授权后用桌面签名私钥（`--key` 或 `DFS_UPDATE_SIGNING_KEY`，口令同桌面版），测试时显式传临时密钥。

1. `pnpm stage:server --edition release --out "<仓库外的新目录>"` 打包，内置 `desktop/update-keys.json` 的公钥，缺公钥就失败。测试改用 `--server-key <测试公钥文件>`。
2. `pnpm publish:server trial --package "<发布版服务包绝对路径>" --out "<仓库外已有目录>"`，按需带 `--notes="…"` 和风险参数。输出 `dfs-console-<版本>+<构建>.dfs-trial`，也可指定以 `.dfs-trial` 结尾的新文件，不覆盖。签名公钥必须在包里。签好后回读 tar 内的 `trial-v1.json`（`channel: "trial"`，序号取签发时间的秒数）和 `packages/`，验签并核对大小及 sha256。
3. **平台限制**。参数解析允许多个 `--package`，但 [readPackage](../desktop/scripts/server-channel.ts) 只接收 Linux x64，且[清单核验](../packages/updater/src/server-manifest.ts)拒绝重复平台与架构。目前用一份 Linux x64 包。Windows 的双击入口和 macOS 的命令入口均需对应平台的签名包，当前签发脚本无法产出。
4. 在匹配的发布版服务上先核对备份和空闲，再用 `dfs-console update --from "<试用包>"`，需要时同命令加 `--confirm`。核验签名、平台、类别、序号和版本后仅安装更新的构建，已见记录在 `<状态目录>/trial-check.json`。核验和[失败恢复](#服务包失败与恢复)同上，不查自用通道。

## 不做

- Apple 开发者账号的签名和公证、mac 自动更新（`decisions/0057`）；Windows 的代码签名、Windows 机器上的 CI
- 增量更新、公开桌面版的多条更新渠道
