# 0001 前端技术栈

- 状态：已采纳
- 日期：2026-11-08

## 背景

需要选定前端框架、构建工具和 UI 库。视频剪辑基于 Remotion。

## 决定

- React 19 + TypeScript（严格模式）
- Vite，纯前端单页应用
- TanStack Router（按文件生成路由）
- shadcn/ui + Tailwind CSS v4，图标用 lucide-react
- 主题：默认亮色，可切换暗色
- 状态：Zustand（剪辑器），TanStack Query（后端数据）
- 表单：react-hook-form + zod
- 代码检查与格式化：Biome
- 包管理：pnpm

## 理由

- Remotion 只支持 React
- 后端是 Rust，不需要 Next.js 这类带 Node 服务端的框架
- 剪辑器几乎全是自定义界面，shadcn 组件源码在项目内，可以随意修改
- zod 同时用于表单和 Remotion 模板参数，属性面板可以按参数定义自动生成

考虑过 Mantine（组件全，但深度定制受限）和 Ant Design（后台组件最全，但风格难以做成专业剪辑工具）。

## 代价

- 表格、日历等复杂组件需要自己组装
- shadcn 组件复制进项目后，更新要自己维护
