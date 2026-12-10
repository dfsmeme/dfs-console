# 0029 全部用 TypeScript，不用 Rust

- 状态：已采纳
- 日期：2026-11-19

## 背景

最早定的是前端 TypeScript、后端 Rust（0001、0002、0003）。插件体系（0027）下已经没有统一的后端；也考虑过工作台用 GPUI 这类 Rust 原生界面。

## 决定

- 工作台和各插件的前后端都用 TypeScript
- 界面是 Web，在浏览器里用；想要桌面应用的体验时，用 Tauri 这类外壳把同一套界面包起来，不重写
- 契约仍由 schema 生成，不排斥以后个别插件用别的语言，但不作为常规

## 理由

- 手机要用浏览器访问，界面只能是 Web；插件的视图和 Remotion 预览也都是网页，原生界面只剩一个外框
- GPUI 还没到 1.0，文档和组件少；助手写 TypeScript 和 React 最熟练
- Claude Agent SDK 只有 TypeScript 和 Python 版；剪辑插件本来就要 Node（Vite、Remotion）
- T3 Code 也是 TypeScript，参照和搬代码都方便；一种语言，工作台和插件之间切换没有成本

## 代价

- 放弃 Rust 在性能和内存安全上的好处；服务端真遇到瓶颈时再单独评估
