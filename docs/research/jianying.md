# 剪映工程的写入方式

调研日期：2026-12-23。版本或条款变了就更新。

| 方式 | 能做什么 | 限制 | 结论 |
|---|---|---|---|
| 官方 MCP `@capcut/jianying-mcp`（查 0.8.120 的安装指南、README 和工具清单） | 列出、打开草稿，建空白草稿，把要求和素材交给剪映的 Agent 制作，导出成片 | 只支持 macOS 和 Windows，要装剪映并登录。制作会把要求、素材、账号和设备信息交给剪映，消耗积分。没有按时间线写片段的工具 | 不用来导出。装了剪映的电脑上可以用它打开、查看导出的草稿 |
| 草稿文件，格式参照 pyJianYingDraft 0.3.1（Apache-2.0） | 写视频、图片、声音、文字、关键帧，三个系统都能生成 | 不是公开接口。库的说明写着 5.9 和 10.8 能打开生成的明文草稿，剪映 6 以后自己存的草稿加密，读不回来 | 采用，自己写 `draft_content.json` 和 `draft_meta_info.json`，不带 Python |

- 草稿目录：Windows `%LOCALAPPDATA%\JianyingPro\User Data\Projects\com.lveditor.draft`，macOS `~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft`。素材按绝对路径记，换电脑要按那台的目录写
- 时间按微秒，位置以画面半宽、半高为 1，向上为正
- 片段的缩放以“整个放进画布”为 1，裁剪记在素材上，缩放按裁剪后的宽高算
- 字号没有公开的换算。按画面短边的 1% 是一个字号估，要在实机上核对
- 主轨道的第一段要从 0 开始，所以用底图垫满全片
- 任意代码动效在剪映里没有对应物，转成带透明通道的 ProRes 4444

来源：[官方安装指南](https://jianying.com/jianying-pc-mcp.md)、[npm 包](https://www.npmjs.com/package/@capcut/jianying-mcp)、[pyJianYingDraft](https://github.com/GuanYixuan/pyJianYingDraft)
