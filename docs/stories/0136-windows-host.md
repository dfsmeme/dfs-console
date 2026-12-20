# 0136 Windows 版：双击安装就能用

- 状态：已确认
- 步骤：11 发布
- 相关：0216（同一安装的本机工作台和命令）、改 0128（安装包加 Windows）、改 0133（自动更新加 Windows）、改 `decisions/0057`（平台一条：Windows 提前到这一版）；0126、0127

## 场景

负责人的几个博主朋友用 Windows。上次给的是 WSL2 加 deb：先装 WSL 和 Ubuntu、重启，再在终端里敲命令装 deb、nvm、Node、codex，退出要敲 `dfs-console --quit`，看成片要从资源管理器的 `\\wsl$` 进去，半小时起步，出了问题只能远程指挥。朋友只想双击一个安装包。负责人手上没有 Windows 电脑，真机只有朋友的。

## 要做成的事

Windows 上双击安装包就是工作台：能建项目、和助手聊、出片；停得掉助手和渲染，完全停止后不留服务进程；有新版本自己更新（0133）。

## 验收

- 出一个 Windows x64 的安装包：装在用户目录、不要管理员权限，开始菜单有 DFS Console，装完能直接打开，同一安装的 `bin/dfs-console.cmd` 可以管理本机工作台；卸载不删数据目录（`%USERPROFILE%\.dfs-console`）。不签名：第一次运行时 SmartScreen 拦"未知发布者"，安装说明写明点"更多信息 → 仍要运行"
- 停得掉：停止对话、取消渲染、关插件、退出程序时，连同它们起的子进程（助手、npx、无头浏览器、ffmpeg）一起结束；退出后除了正在出的片（和 Linux 一样活过退出，出完自己结束），任务管理器里没有残留的相关进程
- 建工程、渲染、效果试跑、转写在 Windows 上走得通：npx、npm 这类 `.cmd` 命令能起来；用户名和路径带中文、空格（如 `C:\Users\张三\Documents\DFS Console`）照样能用
- 凭据（API key、ChatGPT 登录的令牌、配对会话）在 Windows 上不靠文件权限保护，改用系统加密存储（Windows 上是 DPAPI）；同一台电脑上别的 Windows 用户读不到
- 上手检查在 Windows 上查 git、Node（22.19 以上）、ffmpeg（所有平台都加这一项，0128）、助手命令行、Tailscale（可选，认得默认安装位置），本机安装和复查同 0128，系统安装用 WinGet 或官方安装程序；Claude（API key）和 Codex（用 ChatGPT 登录）能聊；Windows 上用不了的助手写明
- 没有 Windows 机器，不加 Windows 的 CI 测试（负责人 2026-12-12 定）：Windows 的分支（结束进程树、`.cmd` 命令、路径、凭据存储、更新）在 Linux 上用单元测试覆盖；安装包在这台 Linux 上交叉打出来；发布时 Windows 安装包和 Linux、mac 的一起上发布页、进 `SHA256SUMS.txt`
- 朋友实测：照安装说明在自己的 Windows 上装上、建项目、用 Codex 聊一轮、出一个片段、退出再打开、收到一次自动更新；截图和日志记到这条

## 不做

- Windows arm64；Windows 10 22H2 以前的版本
- 买代码签名证书（以后用户多了再说）
- 从 WSL 版迁移数据：朋友 WSL 里的项目要的话手动拷
- 负责人的自用版出 Windows 包
- Windows 的 CI 测试（真机只有朋友的电脑）

## 待定

- 无
