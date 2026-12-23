# topics

选题插件：每日线索和初筛、商单要求和三份大纲、资料和实测，按项目给下游选题简报。全局插件，按项目 ID 存。业务见根目录 `docs/business-architecture.md`，接入方式见 `docs/architecture.md`，设计见 `docs/specs/topics.md`。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `PORT=<端口> pnpm dev` | 单独启动服务，只监听本机，端口要自己给，`--base` 改路径前缀。终端打印带令牌的地址。没有工作台时不能初筛、确认和交给助手 |
| `pnpm lint` | Biome、注释、文案和助手文案检查 |
| `pnpm typecheck` | 检查 server 和 web 的类型 |
| `pnpm build` | 类型检查后用 Vite 打包 web |
| `pnpm test` | 跑 vitest。实测的用例要本机有 Chrome 和 `ffmpeg`，桌面实测的还要 GNOME 和 `bwrap`，没有就跳过 |

由工作台启动时按 `manifest.json`，环境变量同风格插件。试用时把 `DFS_CONSOLE_HOME` 指到临时目录。

## 目录

```
manifest.json         清单：全局、整页、三个创作流程入口、每天叫醒（daily）、工具、流程和目录、skill
agent/topics.md       给助手的流程和目录
skills/topic-outlines/ skill『三份大纲』
skills/topic-research/ skill『取材和实测』
server/main.ts        启动，拼起各部分
server/app.ts         接口（/api），含给下游的 /api/brief
server/mcp.ts         给助手的工具。不提供确认线索和选定大纲
server/db.ts          topics.db 的表
server/collector.ts   每天采集、重试、分批初筛；feed.ts 读 RSS 和 Atom；presets.ts 预置信息源
server/screening.ts   初筛的提示和答复，经工作台请助手判断
server/leads.ts       线索、信息源和采集记录，去重
server/topics.ts      选题、大纲、资料和简报；material-text.ts 拼简报里资料的字
server/notes.ts       授权的笔记目录：按词找、读一篇
server/bench.ts       实测的会话和步骤；screen.ts 两种画面共用的约定；recording.ts 录屏
server/web-screen.ts  网页实测；chrome.ts 独立的无头浏览器
server/desktop-screen.ts 桌面软件实测；desktop-stage.ts 在独立桌面里由 gjs 运行的脚本；desktop-apps.ts 找装了的软件
server/host.ts        经工作台取项目、会话状态，把录屏收进素材库
shared/               server 和 web 共用的类型、上限和大纲相似的判断（outlines.ts）
web/src/pages/        线索、信息源、选题列表、选题、改大纲、资料、笔记授权
web/src/lib/          请求、地址里的状态、没存的字、文字格式
```

## 写法约定

- 代码零注释，界面的字在 `copy/`，给助手的字在 `agent-text/`、`agent/`、`skills/`，中英两份一起改。改完助手的字运行 `node ../../scripts/check-agent-text.ts . --update`
- 确认线索和选定大纲只能由页面调，不给助手加这样的工具
- 从网页、笔记和信息源来的字一律标明是外部内容再给助手
- 实测不输入密码、不下载、不用负责人的浏览器资料目录。改 `web-screen.ts`、`desktop-screen.ts` 后跑 `server/bench.test.ts`、`server/desktop-screen.test.ts`

## 截图检查

由工作台启动来看，整页在 `/g/topics?project=<项目 ID>&view=section%3Dresearch`，`/plugins/topics/` 直接打开时交不了助手、建不了项目。元素用 `data-testid` 找。
