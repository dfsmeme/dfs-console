# shotlist

镜头表插件：一个项目一张镜头表，按整片的顺序排镜头（对着分镜表里连续的几句口播，或没有口播、自己写秒数；一张关键帧画面稿 HTML），镜头之间、镜头里的动都写成动效（一段文字挂在连续的几个镜头上，可挂参照效果）；镜头和动效各留历史；口播句只在分镜表里，显示和给助手时向分镜插件取。在工作面板的"镜头表"标签里看着关键帧改、点中一处提意见，助手用它的工具读写。跟着项目（每个打开的项目一个进程）。业务见根目录 `docs/business-architecture.md`，接入方式见 `docs/architecture.md`，设计见 `docs/specs/shotlist.md`，数据格式在 `packages/contracts/src/shotlist.ts`，取舍见决策 0058。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `pnpm dev --repo <项目目录>` | 单独启动服务，只监听本机，`--port` 或 `PORT` 改端口，`--base` 改路径前缀。终端打印带令牌的地址，要用它打开。分镜表、素材库、效果库要在工作台里才连得上 |
| `pnpm lint` | Biome 检查加注释、文案、给助手的文字检查 |
| `pnpm typecheck` | 检查 server 和 web 的类型 |
| `pnpm build` | 类型检查后用 Vite 打包 web，产物供工作台日常打开插件使用 |
| `pnpm test` | 跑 `server/`、`web/src/` 下的 vitest 测试；本机有 Chrome 时真截一张画面稿 |
| `pnpm migrate` | 从分镜表搬镜头（0153、0154）：不加 `--apply` 只预演、列问题；`--apply` 先把两个插件的库备份到 `<home>/backups` 再写；`--home` 换工作台数据目录，`--project` 只搬列出的项目。先停工作台，插件启动时不自动搬 |

用到本机的 `ffmpeg`（视频的定格）和 Chrome（画面稿的截图），没有时那一处写明，别的照常。

## 目录

```
manifest.json          给工作台的清单：跟着项目、主窗口"镜头表"、给助手的工具、撤销一轮、删除工程、两个环节（design、animatic）和 skill
agent/model.md         给助手的镜头表数据模型（对话开头给）
skills/<名字>/SKILL.md 给助手的 skill：『做设计』（shotlist-design）、『做样片』（shotlist-animatic）
server/launch.ts       入口（`@dfs/plugin-server/launch`）：只清理的方式进 delete-only.ts，平时进 main.ts
@dfs/plugin-server/config、project-files  数据目录、缓存目录、工作台地址、项目 ID、项目文件与视频工程
server/main.ts         启动：开库，拼起服务，请求交给 `@dfs/plugin-server/front`；页面读 dist/，开发模式用包里的 dev-pages.ts
server/db.ts           库 shotlist.db（读写在 `@dfs/plugin-server/project-store`，这里定表名和内容）：整张表、镜头和动效的历史、撤销一轮的差别、看过的版本
server/ops.ts          镜头和动效的操作：整组成功或整组不写、对版本、自动起 ID、动效的范围检查
server/records.ts 和 @dfs/plugin-server/records  整张表拆成一条条记录（表、镜头、动效）：比差别、倒回去、合并几次差别
server/service.ts      拼起来：状态（向分镜表取口播、算对不上的句和没盖住的接缝）、写入、撤销、退回、截图、给别的插件的 api/shots
server/frame-html.ts   画面稿：清洗、列素材、换素材、改一处字和图、发出去的文档
@dfs/plugin-server/media、server/frame-thumbs.ts、server/snapshots.ts  画面稿里的图和定格；关键帧小图；用 Chrome 截关键帧
server/unread.ts、@dfs/plugin-server/owners、server/context-text.ts  未读改动；按归属记的撤销和经过、告诉助手的话
server/host-client.ts 和 @dfs/plugin-server/host-client  经工作台问分镜插件（口播）、素材插件、风格插件（效果库）
server/mcp.ts、mcp-guide.ts  给助手的工具；总说明、关键帧 HTML 的格式、情况提示
server/storyboard-migration.ts  搬数据：读分镜表旧库里的镜头、怎么动、过渡，写成镜头和动效（scripts/migrate-from-storyboard.ts 调它）
server/app.ts          给页面和别的插件的接口、画面稿的 CSP
server/asset-uses.ts   所有项目里哪些镜头的画面直接写了哪些素材
server/items.ts        登记镜头：查找的条目、现在的名字、交接卡片
shared/timeline.ts     镜头和分镜的起止，页面和给别的插件的接口共用
shared/api.ts          server 和 web 共用的接口类型
web/src/board/page.tsx 镜头表页：窗口工具（header.tsx）、四种看法和各自的滚动位置、行上的方向键和焦点（包里的 row-keys.ts）、节奏条（rhythm-bar.tsx、rhythm.ts）、底栏和对应分镜（shot-bar.tsx、panel-links.ts）、引用（refer.ts）、镜头带（shot-strip.tsx、strip-layout.ts）、要补全的几处（交给助手补全 hand-off.ts）、按顺序排开的镜头（shot-list.tsx：分镜的边界画成分隔行，跨条的镜头写明跨了哪几条，没盖住的接缝画成一行提示；动效从它的第一个镜头起写字、能直接改，后面的镜头写"接上"）、右边一栏（镜头 shot-side.tsx、动效 motion-side.tsx）、右键菜单 shot-menu.tsx、意见的描述和定位（comments.ts，清单由工作台管理）
web/src/board/         关键帧（frame-view.tsx，小格子用截图）、点选和改字（stage.tsx、hit.ts）、未读（unread.tsx）、跳到分镜表和剪辑（open.ts）、读状态和写入（use-board.ts）
```

表格、侧栏、意见、未读、选择这些和分镜表一样的件都在 `packages/ui`（决策 0059），这里只传镜头表的类型和文案。

## 写法约定

- 代码零注释，含义靠命名；`biome-ignore` 也是注释
- 颜色只用主题变量，亮色和暗色都要成立；通用件一律从 `@dfs/ui` 引用，不另写一份（`packages/ui/AGENTS.md`）。画面稿的底色和字不跟主题
- 界面文字和给助手的字都有中英两份；标识符用英文，对照见 `docs/glossary.md`
- 不引用工作台或别的插件的代码，共用的约定放 `packages/contracts`；不写项目里的文件
- 写入一律经 `server/ops.ts` 的操作，页面和工具同一套
- 画面稿是别人写的内容：进库先过 `cleanFrameHtml`，发出去带 `frameHeaders`；页面里只放 `sandbox="allow-same-origin"` 的 iframe，不加 `allow-scripts`，不把它的 HTML 插进页面自己的 DOM。改这几处要补上测试
- 接口回 200 加 `ok: false` 表示冲突或值不对；推给页面的事件走 WebSocket，只带序号，页面再取整份

## 截图检查

由工作台启动来看（在项目的对话里开"镜头表"标签），截图方法见 `console/AGENTS.md`。视图在 iframe 里，画面稿又在视图的 iframe 里；经 DevTools 协议点关键帧时按坐标点盖在上面的那一层（`data-testid="stage"`）。
