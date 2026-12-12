# 0061 工作台的 Codex 和官方 CLI、桌面版只共用配置和会话记录

- 状态：已采纳
- 日期：2026-12-13

## 背景

0127 起工作台给 Codex 用自己的 `CODEX_HOME`，把官方目录（`~/.codex`）里除了登录、模型缓存（0149）以外的全部链过来。于是工作台的 app-server、官方 CLI、Codex 桌面版三方共用同一套 sqlite 状态库、回填租约、会话索引锁；两边的 Codex 版本不同时，一方升级或迁移就让另一方整库回填。Windows 上没开开发者模式时文件软链退成硬链接、跨盘退成拷贝：sqlite 的 `-wal`、`-shm` 按打开的路径建，硬链接的两边互相看不见对方的写入，可能写坏库；拷贝的库和实时的会话记录对不上。库一坏，Codex 整库回填，工作台的 Codex 每一轮都起不来（0163）。

## 决定

- 共用改成白名单：配置（`config.toml`、`AGENTS.md`、`hooks.json`、`skills/`、`plugins/`、`packages/`）和会话记录（`sessions/`、`archived_sessions/`）照旧链；别的都是工作台自己的
- 不共用登录、模型缓存、状态库和锁：sqlite 用 Codex 自带的 `CODEX_SQLITE_HOME` 和 `-c sqlite_home` 放到数据目录的 `codex-state/`；会话索引、锁目录、`installation_id`、`history.jsonl` 在工作台的 `CODEX_HOME` 里建真文件
- 升级时删掉工作台目录里现有的 sqlite 链接、硬链接和拷贝，让 Codex 回填一次；只删工作台目录里的，官方目录不动
- 不改、也不依赖官方的 `config.toml`

修订 0127 的"`CODEX_HOME` 把官方目录里的东西逐个链过来"。

## 理由

- 会话记录（rollout 文件）一个会话一个文件、只追加，多个进程各写各的是 Codex 本来支持的；状态库、租约和锁是一个进程独占的，共用就会抢、会被别的版本迁移
- 不再拿 sqlite 做硬链接或拷贝，Windows 上写坏库的路就断了
- `CODEX_SQLITE_HOME`、`sqlite_home` 是官方的配置，只驱动官方原版程序

## 代价

- 切换后第一次启动要在工作台里回填一次（几十秒到几分钟），靠 0163 的启动等待撑住
- 工作台的会话索引和桌面版各管各的（改名之类不同步；工作台不列 Codex 的会话列表，影响小）
- `codex-state/` 里的日志库由 Codex 自己维护，多占一份空间
