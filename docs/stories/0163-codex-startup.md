# 0163 Codex 在工作台里启动不再卡死

- 状态：已实现
- 步骤：11 发布
- 相关：改 0127（工作台的 `CODEX_HOME` 只链白名单，状态库和锁归工作台自己）、0149（模型缓存照旧不链）；接进 0162（失败的统一归类）；`decisions/0061`；`specs/console.md` 的"Codex 的登录"，`research/vendor-terms.md` 的 Codex

## 场景

负责人在 Windows 上同时用 Codex 桌面版、官方 CLI 和工作台。2026-12-12 起工作台里的 Codex 每一轮都失败，写着"codex app-server 未响应 initialize"，点"重新检查"也一样，"详情"里看不到 Codex 自己说了什么。

查下来：Codex 的状态库（`state_N.sqlite` 等）缺了、换了版本或坏了时，app-server 要先从 `sessions/` 里的会话记录回填完，才回应 `initialize`，本机冷启动要一分钟。工作台 20 秒就杀进程，回填被打断、留下约 15 分钟的租约，之后每次启动都先等租约 30 秒、又在 20 秒被杀，循环不止；Codex 的报错被丢掉。工作台的 `CODEX_HOME` 把官方目录里除了登录和模型缓存的全部链过来，状态库、锁和桌面版、CLI 共用，版本不同时一方升级就触发另一方回填；Windows 上没开开发者模式时软链退成硬链接、跨盘退成拷贝，sqlite 的 `-wal`、`-shm` 按打开的路径建，可能分叉甚至写坏，库坏了就整库回填。

## 要做成的事

Codex 启动要整理会话记录时，工作台等它做完，告诉负责人在准备，这一轮做完准备接着跑；真失败了写明 Codex 的原话和下一步。工作台的 Codex 有自己的状态库，不和桌面版、CLI 抢锁，谁升级都不连累别人。

## 验收

- 启动等待：等 `initialize` 时看 Codex 有没有在动（stderr 有输出，或者它在工作台状态库目录里的文件在变；实测 Codex 自己回填时 stderr 一声不出，只有状态库在写）。在动就一直等，最多 10 分钟；完全没动静超过 60 秒判失败。等了几秒还没好，设置和对话框上方的状态写"Codex 正在整理本机会话记录（首次或升级后），可能要几分钟"；这一轮在对话里写一行"Codex 准备中"，好了接着跑，不判失败、不触发 0162 的自动重试
- Codex 因为等别人的回填租约超时退出（stderr 写着 `state db backfill`），10 分钟之内工作台隔一会儿再起，不当失败；租约过期后拿到租约接着回填，自动就绪
- 失败时详情带 Codex stderr 的最后几行：`initialize` 超时和进程退出走同一条路。按 stderr 认出常见原因，标题写一句中文、给下一步：等回填超时（另一个 Codex 进程在整理会话记录）、别的 Codex 进程占着本地数据（库被锁）、本地库损坏；都归进 0162 的统一归类（"助手启动失败"），不另起一套
- 不在回填途中硬杀：放弃时先关 stdin（实测 Codex 会做完回填、放掉租约再退），还没动静再 SIGTERM（Windows 上不加 `/F`）；不留死租约
- 同一个 `CODEX_HOME` 同时只起一个 app-server："重新检查"、对话的下一轮、换了令牌的新指纹，都等正在启动的那个，能共用就共用
- 0127 明确选用本机 Codex 登录时，官方程序直接使用它自己的目录和登录，工作台另指定独立状态库。工作台自己的两种登录继续按下述白名单。
- 共用改成白名单，会话记录照旧共用：链 `config.toml`、`AGENTS.md`、`hooks.json`、`skills/`、`plugins/`、`packages/` 和目录 `sessions/`、`archived_sessions/`；全部 sqlite 用 Codex 自带的环境变量 `CODEX_SQLITE_HOME` 放到数据目录的 `codex-state/`，启动参数另加同一个目录的 `-c sqlite_home=…`（实测官方 `config.toml` 里的 `sqlite_home` 会盖过环境变量，`-c` 盖过它）；`session_index.jsonl*`、`.sqlite-maintenance.lock`、`thread-writer-locks/`、`ipc/`、`.tmp/`、`tmp/`、`cache/`、`installation_id`、`.codex-global-state.json`、`history.jsonl` 和白名单以外的都是工作台自己的；`auth*`、`models_cache*.json` 照旧不碰。不改、也不靠官方的 `~/.codex/config.toml`
- 升级时删掉 `codex-home` 里现有的 sqlite 链接、硬链接和拷贝，以及白名单以外指向官方目录的链接，让 Codex 回填一次；只删 `codex-home` 里的，官方目录里的原文件不动（单测证明删硬链接不影响原文件）
- 实测（临时 `CODEX_HOME` 和临时数据目录，官方 codex 不登录只做 `initialize`，会话记录自己造）：冷启动先"准备中"再自动就绪、第一轮不失败；租约新鲜时详情看得到 Codex 原话、工作台不反复杀进程、过期后自动恢复；工作台回填时同一个官方目录的 CLI 照常能用，`codex-home` 下没有 sqlite；官方换了 `state_N` 不影响工作台。假 app-server 覆盖 60 秒不出声判失败、延迟回应、回填日志，和 Windows 分支的路径逻辑

## 不做

- Claude、Pi 的启动等待（结构不同，以后再说）；Antigravity 结构一样，改动小就一起用上
- 工作台的会话索引和桌面版同步（工作台不列 Codex 的会话列表）
- 清理工作台 `codex-state/` 里的日志库（Codex 自己维护）

## 待定

- 无
