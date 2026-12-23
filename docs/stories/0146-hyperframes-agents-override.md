# 0146 新建 HyperFrames 项目在 video/AGENTS.md 开头加工作台覆盖说明

- 状态：放弃（被 0019 替代：新建不再生成 HyperFrames 工程；以前建的项目里写过的说明照旧有效，不改）
- 步骤：11 发布
- 相关：0123、0144、0145；决策 0028、0050、0051

## 场景

用 HyperFrames 官方脚手架新建项目时，会在 `video/` 下生成官方的 `video/AGENTS.md` 和 `video/CLAUDE.md`（各近 8,000 字符），里面要求助手用 `npx hyperframes preview`、`npx hyperframes snapshot`、`npm run render`、`npm run publish` 等 CLI 命令。这些命令与工作台的规矩直接冲突：截帧必须用剪辑的 `grab_frames`（0123），出片在剪辑里走 `render`，且工作台不做发布（决策 0028）。当助手读取 `video/` 目录下的文件时（尤其是 Claude Code 会自动加载子目录的 `CLAUDE.md`），容易被官方说明带偏去跑终端命令。（调查：DFSConsole优化者 backlog-4 第 4 节）

## 要做成的事

保留 HyperFrames 官方生成的 `video/AGENTS.md` 和 `video/CLAUDE.md` 供助手了解引擎写法，但在新建 HyperFrames 项目时于两者开头各加一句工作台覆盖说明，并在项目根 `AGENTS.md` 也写明一句，明确截帧、出片、发布一律照工作台说明，不用官方文件里的预览、截帧、render、publish 命令。

## 验收

- 新建 HyperFrames 项目时，若官方脚手架生成了 `video/AGENTS.md`、`video/CLAUDE.md`，工作台自动在两者开头加上一句覆盖说明（中文："截帧、出片、发布照工作台的说明（剪辑的 grab_frames、在剪辑里出片、不发布），这里的预览、截帧、render、publish 命令不用"；英文对应同义），保留原文件内容；重试新建时幂等，不重复写入
- 新建 HyperFrames 项目的项目根 `AGENTS.md` 也加上一句说明 `video/AGENTS.md`、`video/CLAUDE.md` 里的预览、截帧、render、publish 命令在工作台里不用，截帧、出片、发布照工作台说明
- 修订决策 0051 与 `docs/specs/console.md` 的「新建」一节，记录对引擎子目录说明文件的覆盖处理
- 已有项目不迁移
- 中英两份通过检查脚本（0132）；`console` 的 `pnpm lint`、typecheck、build、test 通过（含新增单元测试覆盖 `video/AGENTS.md`、`video/CLAUDE.md` 开头写入、幂等和根 `AGENTS.md`）
- 实测（Antigravity 的 neon；临时工作台新建一个 HyperFrames 项目）：核对新建后 `video/AGENTS.md`、`video/CLAUDE.md` 开头和根 `AGENTS.md` 都有覆盖说明；让助手在项目中做一次截帧和一次出片，确认它走剪辑的 `grab_frames` 和 `render`，不跑 `npx hyperframes snapshot` 或 `npm run render`

## 不做

- 迁移已有项目的 `video/AGENTS.md`、`video/CLAUDE.md` 或项目根 `AGENTS.md`
- 删除或重写 `video/AGENTS.md`、`video/CLAUDE.md` 的其余正文
- 修改 Remotion 项目的脚手架文件
