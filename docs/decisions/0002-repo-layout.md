# 0002 前后端分为独立工程

- 状态：已采纳（原型已删除，见 0025；不建 `frontend/`、`backend/`，改为工作台 `console/` 加 `plugins/` 下的各插件，工程之间只共用 `packages/contracts`，见 0026、0027）
- 日期：2026-11-08

## 背景

前端用 TypeScript，后端用 Rust，将来会有多个前端应用。

## 决定

- 根目录下分为 `frontend/`（pnpm workspace，含 `apps/` 和 `packages/`）和 `backend/`（Cargo workspace）
- 前端之间共享的代码放在 `frontend/packages/`
- UI 原型独立放在 `prototype/`，不加入 frontend 的 workspace

## 理由

- 两边工具链独立，各自启动，边界清楚
- 以后拆成两个仓库不需要改代码
- 原型用完可删，依赖和配置不会混进正式前端

## 代价

- 根目录没有统一的依赖管理，同时启动前后端需要分别执行命令（以后可以加根目录脚本）
