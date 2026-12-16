# 发布流程

发布版（`decisions/0057`）放在公开仓库 `dfsmeme/dfs-console` 的 GitHub Releases。公开仓库是一份新的干净历史，代码从私有仓库导出过去（见"公开仓库"）。负责人的自用版不走这里：从源码打服务包，经本机的自用通道换上（见"自用通道"）。

## 版本号

- `vX.Y.Z`，tag 和 `desktop/package.json` 的 `version` 一致；CI 打包时用 tag 的版本（`pnpm stage --version`）
- 只发正式版：草稿、预发布不在 `releases/latest` 里，装好的程序查不到

## 步骤

1. 私有仓库的 main 上 `pnpm lint`、`typecheck`、`build`、`test` 都过；改了库的结构的，用上一版的真实库试一次迁移（备份、迁移、再打开）
2. 改 `desktop/package.json` 的 `version`，`pnpm notices` 重新生成第三方声明，一起提交到私有仓库的 main
3. `pnpm export:public --out <公开仓库的本机目录>`：扫描过了才在公开仓库里提交；负责人看过这个提交，推送公开仓库的 main，再在公开仓库打 tag `vX.Y.Z`、推 tag。只打轻量 tag（`git tag vX.Y.Z`）：带注释的 tag 会记下打 tag 的人的邮箱
4. CI（`.github/workflows/release.yml`）：Linux x64 跑全部检查；Linux x64、macOS arm64、macOS x64、Windows x64 各打发布版（`stage --edition release` 和 `package`；Windows 在 Linux 机器上交叉打，`package` 在 `electronuserland/builder:wine` 镜像里跑），mac 查本机签名（`codesign` 显示 `Signature=adhoc`）；汇总后算 `SHA256SUMS.txt`，建草稿 Release，传齐安装包和 `SHA256SUMS.txt`，正文用 `.github/release-notes.md`。CI 不碰签名私钥
5. 负责人在草稿里写"改了什么"（托盘和设置页"更新"显示的就是这一段，签进清单后就定了；签完再改正文要重签）
6. 在持有私钥的那台电脑上（`desktop/` 目录，`DFS_UPDATE_SIGNING_KEY` 指着私钥文件）：
   - `pnpm release-manifest sign --tag vX.Y.Z`（迁移数据有风险的加 `--migration "<一句说明>"`；迁移不可逆再加 `--irreversible`、要手动迁移加 `--manual-migration`，换新版要额外权限的加 `--permission "<一句说明>"`：这三种装好的程序不自动装，等用户确认）：下载草稿里的每个安装包，自己算大小和 sha256，和发布页写的大小、`SHA256SUMS.txt` 逐个对（多一行、少一行、对不上都停）；正文里没有签名公钥指纹的加一行；序号接着公开清单的加一；签好 `update-v1.json` 传到草稿，再下载回来用 `desktop/update-keys.json` 的公钥验签、逐个核对安装包
   - 下载 AppImage、一个 dmg 和 Windows 的 exe 能打开的打开试一次（没有 Windows 机器时请有的人试）
   - `pnpm release-manifest publish --tag vX.Y.Z`：再回读验一次（清单、发布页的大小、`SHA256SUMS.txt` 三边对上）才发布
   - `pnpm release-manifest smoke --tag vX.Y.Z`：读公开直链，验签、版本对，每个安装包的固定地址能下、大小对
   任何一步不过就停、不发布，查清楚再从头签（序号照样往上加）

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
- 发布版暂存时 `update-keys.json` 里没有公钥就失败；`pnpm stage --update-key <公钥文件>` 换成测试公钥，只给测试用
- 测试一律用临时测试密钥，放临时目录，用完删掉

## 指纹

程序内置的公钥对不对，按指纹核对：这里写一份，每版发布页正文写一份（签名时自动加），两处一致、和 `update-keys.json` 算出来的一致才算对。

- 正式公钥：`a11d 0bd8 9d6f 97c6 b0e7 7894 8c1c fba3 a787 6986 f62c 42fe c268 d94d d20a be68`

## 续签

清单签发后 60 天过期。过期后装好的程序写"清单过期"，不下新包（之前验过的照旧能装）。

- 查：`pnpm release-manifest status`：只读公开直链、验签，打印还剩几天；不到 14 天退出码 1，读不到、验不过退出码 2。不碰私钥，谁都能跑
- 续签：不到 14 天还没发新版时，在持有私钥的那台电脑上 `pnpm release-manifest renew --tag v<最新版>`：同一个版本、序号加一、新的签发时间和有效期，换掉发布页上的 `update-v1.json`，回读验签，再跑一遍烟测。只续签最新版；换文件的几秒里直链可能 404，装好的程序当一次普通失败

## 换钥

- 换新钥：先发一版程序，`update-keys.json` 里新旧两把公钥都有；这期间的清单用两把私钥都签（`--key` 给两次，`signatures` 里两项）；大多数人升上来以后，去掉旧公钥再发一版，旧私钥销毁
- 私钥丢了或泄露：没法让装好的程序自己换钥。发一版带新公钥的程序（用还能用的旧钥签，泄露的就只能请用户手动下载），在发布页、README 写明，旧公钥从 `update-keys.json` 删掉

## 测试发版脚本

在本机假发布站上跑，不碰公开仓库的 Release：`node scripts/serve-fake-release.ts --root <目录> --port <端口>` 起假站（目录里 `download/<tag>/` 放文件，`<tag>.json` 写 `{"draft":true,"body":"…"}`；`faults.json` 让某类地址回指定的状态码），发版命令加 `--site <目录> --feed http://127.0.0.1:<端口>/<o>/<r>/releases/latest/download/update-v1.json --public-key <测试公钥文件> --key <测试私钥文件>`。

## 公开仓库

私有仓库留着全部历史（里面有私人邮箱、本机路径、真实项目的内容），公开仓库不是它的镜像，每次同步是一个新提交（0134）。

- `pnpm export:public --out <目录>`：把私有仓库 main 的树（只取提交了的，工作区的改动不带）拷到临时目录，去掉 `scripts/public/rules.txt` 的 `[exclude]`，跑发布前扫描，再比对 `THIRD_PARTY_NOTICES.md` 和现在的依赖；都过了才把目录换成这份树、提交一个新提交，第一次就是根提交。不推送
- 只扫不提交：`pnpm export:public --dry-run`；单扫一个目录：`node scripts/public/scan.ts <目录>`
- 提交作者写 `tim`，邮箱是负责人 GitHub 账号的 noreply 地址（`gh api user` 只取 id 和 login，拼成 `<id>+<login>@users.noreply.github.com`）；提交信息只写私有仓库的提交号。公开仓库的本机目录里用 `git config --local` 设好同样的 `user.name` 和 noreply 的 `user.email`，在那里手动提交或打 tag 也不会用到本机的私人邮箱；目录没了就用 `gh repo clone` 拉回来，别让导出从根提交重来
- 扫描查：负责人用过的邮箱（从私有仓库的 git 配置和提交记录里取，按哈希比，不写出明文）、`/home/<名字>`、`/Users/<名字>` 这类用户目录（`[placeholders]` 里的假名字除外）、真实项目的名字（`scripts/public/private-words.txt`，只在私有仓库）、图片视频音频（`[media]` 里的除外）、密钥形状的长串、`.env`。扫到写明文件、行、哪一类，不打印命中的值，什么都不改就停
- 扫到了在私有仓库里改源头：真实项目的例子换成中性的，本机路径换成假名字，确实能公开的图片加进 `[media]`；不在公开仓库里手改（下次导出会被盖掉）。新的真实项目开做时，把名字加进 `private-words.txt`
- 第一次导出由负责人逐项看过才推送、公开；以后每次推送前看一眼这次提交的差异
- 公开仓库只收 issue，先不收 PR；安全问题走 GitHub 的私密漏洞报告（Private vulnerability reporting），建好仓库后在仓库设置里打开（`CONTRIBUTING.md`）

## 自用通道

负责人的常驻主机（`decisions/0066`）从本机的一个目录收新版，不走 GitHub（`decisions/0057` 的"负责人这台"）。

- 位置：`~/.local/share/dfs-console-channel/`，在仓库外、不在 `~/.dfs-console` 里；里面是签好的 `server-v1.json` 和 `packages/` 下的服务包（只留最新的和上一个）。装服务包时 `--channel` 能换目录，记在 `install.json`
- 清单：格式 `dfs-console-server-v1`，和发布版的 `update-v1.json` 互不认（签名里带着格式名）；序号、60 天有效期、只增不减的版本（版本号加构建时间）和发布版一样。发布版的清单里没有服务包
- 密钥：另一把 Ed25519，和发布版那把分开。私钥 `~/.config/dfs-console-release/server-signing.key`（目录 0700、文件 0600，见到别人能读就不签），不打印、不进仓库、包、日志和截图，备份负责人自己做；公钥写进 `desktop/server-keys.json`（不进公开仓库），打服务包时放进包里。主机只认包里这把公钥；包里没有公钥就不查
- 生成：`pnpm publish:server keygen --out ~/.config/dfs-console-release/server-signing.key`：只打印公钥和指纹，把公钥加进 `desktop/server-keys.json` 再打包
- 发：在 main 上 `pnpm stage:server`，再 `pnpm publish:server --package <服务包> --notes "<改了什么>"`（说明以 `-` 开头时写成 `--notes="- …"`）（迁移有风险的加 `--migration`，不可逆再加 `--irreversible`、要手动迁移加 `--manual-migration`，要额外权限的加 `--permission`：这几种主机不自动换，要在主机上 `dfs-console update --confirm`）。它先核对包里的版本、公钥和通道里的版本（不收更旧的、不收带 `.dirty` 的），拷包、核对大小和 sha256，签清单、回读验签、再核对一遍包，才换掉通道里的清单
- 查：`pnpm publish:server status`（验签，打印版本和还剩几天，不到 14 天退出码 1）；主机上 `dfs-console update --check` 只读，说清认没认得通道、有没有新版
- 续签：不到 14 天还没发新版时 `pnpm publish:server renew`：同一个包、序号加一
- 换：主机每天查一次，查到就下载、核对；换要人点：主机上 `dfs-console update`，或已配对的设备在设置的"更新"里点"立即更新"；主机上 `dfs-console update --auto on` 打开自动安装后，维护时段里所有设备都闲着时自己换（要确认的版本不自动换）。换法见 `specs/console.md` 的"常驻主机换版"
- 测试一律用临时目录当通道、临时密钥（`stage:server --server-key <测试公钥文件>`、`publish:server --channel <目录> --key <测试私钥>`）

## 不做

- Apple 开发者账号的签名和公证、mac 自动更新（`decisions/0057`）；Windows 的代码签名、Windows 机器上的 CI
- 增量更新、更新渠道
