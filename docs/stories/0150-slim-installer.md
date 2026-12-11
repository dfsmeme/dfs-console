# 0150 Windows 上装发布版不用干等

- 状态：已实现
- 步骤：11 发布
- 相关：改 0128（打包时剔掉依赖里运行用不上的文件）、0134（打包扫描照旧）、0136；`decisions/0057`

## 场景

2026-12-11 发 v0.2.0 时，Windows 的安装包解开是 26,628 个文件、680 MB。朋友在 Windows 上装，Defender 一个个文件扫，进度条停了好一阵，以为装坏了。数下来大半是依赖包里带的源码映射（`.map`）、类型声明（`.d.ts`）、TypeScript 源码、README、CHANGELOG、测试目录，工作台和插件跑起来一个都不读。

## 要做成的事

安装包里只剩运行要用的文件，Windows 上装得明显更快，装好的程序和以前一样能用。

## 验收

- 暂存时从 `server/` 下各个 `node_modules` 里删掉：`.map`、`.d.ts`（含 `.d.mts`、`.d.cts`）、TypeScript 源码（`.ts`、`.tsx`、`.mts`、`.cts`）、Markdown 文档、`test`、`tests`、`__tests__`、`.github` 目录、lint 和编辑器的配置文件；`node_modules` 外的（插件的 `AGENTS.md`、`skills/`、`agent/`，工作台的 `THIRD_PARTY_NOTICES.md`）不动
- 许可证类文件（LICENSE、LICENCE、NOTICE、COPYING、AUTHORS 开头的）不删，`THIRD_PARTY_NOTICES.md` 和设置页的第三方列表照旧
- 删完逐个包查 `package.json` 的 `main`、`module`、`bin`、`exports`（类型声明的条件除外）指向的文件还在，少了就失败
- 0128、0134 的打包检查照旧过：构建机路径、第三方原样带的预编译文件按同包同版本同路径字节一致才跳过，发布版里没有 Remotion
- Windows 安装包解开后的文件数和大小、Linux AppImage 的大小，瘦身前后列表对比；Windows 的文件数降到一半以下
- 发布版瘦身后照样能用：启动、第一次的使用须知和上手检查、新建项目、四个插件都起来、HyperFrames 出片，ffmpeg 和 `agy` 调得起来

## 不做

- 把服务、插件和依赖打进 asar：插件在自己的目录里起进程，Vite、rolldown 读不了 asar（`decisions/0057`），照旧放在 `resources/server`
- 按代码引用去掉整个用不上的包（如只给页面用的图标库）：要逐个查运行时有没有读到，留给以后
- 合并各插件版本不同的同一个依赖

## 待定

- 无
