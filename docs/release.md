# 发布流程

发布版（`decisions/0057`）放在公开仓库 `dfsmeme/dfs-console` 的 GitHub Releases。公开仓库是一份新的干净历史，代码从私有仓库导出过去（见"公开仓库"）。负责人的自用版不走这里，照旧从源码打（`desktop/AGENTS.md`）。

## 版本号

- `vX.Y.Z`，tag 和 `desktop/package.json` 的 `version` 一致；CI 打包时用 tag 的版本（`pnpm stage --version`）
- 只发正式版：草稿、预发布不在 `releases/latest` 里，装好的程序查不到

## 步骤

1. 私有仓库的 main 上 `pnpm lint`、`typecheck`、`build`、`test` 都过；改了库的结构的，用上一版的真实库试一次迁移（备份、迁移、再打开）
2. 改 `desktop/package.json` 的 `version`，`pnpm notices` 重新生成第三方声明，一起提交到私有仓库的 main
3. `pnpm export:public --out <公开仓库的本机目录>`：扫描过了才在公开仓库里提交；负责人看过这个提交，推送公开仓库的 main，再在公开仓库打 tag `vX.Y.Z`、推 tag。只打轻量 tag（`git tag vX.Y.Z`）：带注释的 tag 会记下打 tag 的人的邮箱
4. CI（`.github/workflows/release.yml`）：Linux x64 跑全部检查；Linux x64、macOS arm64、macOS x64、Windows x64 各打发布版（`stage --edition release` 和 `package`；Windows 在 Linux 机器上交叉打，`package` 在 `electronuserland/builder:wine` 镜像里跑），mac 查本机签名（`codesign` 显示 `Signature=adhoc`）；汇总后算 `SHA256SUMS.txt`，建草稿 Release，正文用 `.github/release-notes.md`
5. 负责人在草稿里写"改了什么"（托盘和设置页"更新"显示的就是这一段），下载 AppImage、一个 dmg 和 Windows 的 exe 核对校验和，能打开的打开试一次（没有 Windows 机器时请有的人试），然后发布

## 发布页上要有的

| 文件 | 用来 |
|---|---|
| `dfs-console-X.Y.Z-release-x86_64.AppImage` | Linux，装好的程序自己下载、换 |
| `dfs-console-X.Y.Z-release-amd64.deb` | Linux（Debian、Ubuntu），提醒去下载 |
| `dfs-console-X.Y.Z-release-arm64.dmg`、`-x64.dmg` | macOS，提醒去下载 |
| `dfs-console-X.Y.Z-release-x64.exe` | Windows 10、11 的安装包（NSIS，不签名），装好的程序自己下载、换 |
| `SHA256SUMS.txt` | 每个安装包一行 sha256（`sha256sum` 的格式）；名字固定，自动下载靠它校验，没有就不下 |

- 正文：改了什么、下载哪个、怎么核对校验和、mac 第一次打开怎么点"仍要打开"、Windows 的 SmartScreen 怎么点"仍要运行"（模板里有）
- 发布后不换已发布的安装包：校验和对不上，装好的程序不会装；有问题就发下一个版本号

## 公开仓库

私有仓库留着全部历史（里面有私人邮箱、本机路径、真实项目的内容），公开仓库不是它的镜像，每次同步是一个新提交（0134）。

- `pnpm export:public --out <目录>`：把私有仓库 main 的树（只取提交了的，工作区的改动不带）拷到临时目录，去掉 `scripts/public/rules.txt` 的 `[exclude]`，跑发布前扫描，再比对 `THIRD_PARTY_NOTICES.md` 和现在的依赖；都过了才把目录换成这份树、提交一个新提交，第一次就是根提交。不推送
- 只扫不提交：`pnpm export:public --dry-run`；单扫一个目录：`node scripts/public/scan.ts <目录>`
- 提交作者写 `tim`，邮箱是负责人 GitHub 账号的 noreply 地址（`gh api user` 只取 id 和 login，拼成 `<id>+<login>@users.noreply.github.com`）；提交信息只写私有仓库的提交号。公开仓库的本机目录里用 `git config --local` 设好同样的 `user.name` 和 noreply 的 `user.email`，在那里手动提交或打 tag 也不会用到本机的私人邮箱；目录没了就用 `gh repo clone` 拉回来，别让导出从根提交重来
- 扫描查：负责人用过的邮箱（从私有仓库的 git 配置和提交记录里取，按哈希比，不写出明文）、`/home/<名字>`、`/Users/<名字>` 这类用户目录（`[placeholders]` 里的假名字除外）、真实项目的名字（`scripts/public/private-words.txt`，只在私有仓库）、图片视频音频（`[media]` 里的除外）、密钥形状的长串、`.env`。扫到写明文件、行、哪一类，不打印命中的值，什么都不改就停
- 扫到了在私有仓库里改源头：真实项目的例子换成中性的，本机路径换成假名字，确实能公开的图片加进 `[media]`；不在公开仓库里手改（下次导出会被盖掉）。新的真实项目开做时，把名字加进 `private-words.txt`
- 第一次导出由负责人逐项看过才推送、公开；以后每次推送前看一眼这次提交的差异
- 公开仓库只收 issue，先不收 PR；安全问题走 GitHub 的私密漏洞报告（Private vulnerability reporting），建好仓库后在仓库设置里打开（`CONTRIBUTING.md`）

## 不做

- Apple 开发者账号的签名和公证、mac 自动更新（`decisions/0057`）；Windows 的代码签名、Windows 机器上的 CI
- 增量更新、更新渠道
