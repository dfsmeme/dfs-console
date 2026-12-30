# storyboard

分镜插件：一个项目一份分镜表，整份带一栏文案，是按顺序的一条条分镜（口播句和录音段、画面描述、配图素材、备注），整份挂主风格、品牌风格和风格描述；每条分镜留历史；在工作面板的"分镜"标签里改、提意见，助手用它的工具读写。镜头、关键帧和动效在镜头表插件（`plugins/shotlist`），分镜表每条只写它落在哪几个镜头（经工作台读镜头表）。跟着项目（每个打开的项目一个进程），没有视频工程也能用。业务见根目录 `docs/business-architecture.md`，接入方式见 `docs/architecture.md`，设计见 `docs/specs/storyboard.md`，数据格式在 `packages/contracts/src/storyboard.ts`。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `pnpm dev --repo <项目目录>` | 单独启动服务，只监听本机，默认端口 4730，`--port` 或 `PORT` 改端口，`--base` 改路径前缀。终端打印带令牌的地址，要用它打开。项目 ID 读项目目录的 `.dfs/project.json`；素材库、风格库要在工作台里才连得上。改 `server/` 自动重启（令牌会换），改 `web/` 热更新 |
| `pnpm lint` | Biome 检查加注释检查 |
| `pnpm typecheck` | 检查 server 和 web 的类型 |
| `pnpm build` | 类型检查后用 Vite 打包 web，产物供工作台日常打开插件使用 |
| `pnpm test` | 跑 `server/`、`web/src/` 下的 vitest 测试 |

用到本机的 `ffmpeg`（视频的定格），没有时那一处写明，别的照常。

## 目录

```
manifest.json          给工作台的清单：跟着项目、主窗口"分镜"、窗口"爬坡建议"、爬坡、给助手的工具、撤销一轮、给助手的流程和目录和 skill
agent/*.md             给助手的流程和目录（几百字，对话开头给；做样片那段只在项目有工程时给）
skills/<名字>/SKILL.md 给助手的 skill：拆分镜、分镜爬坡的细则（工作台随会话交给助手）；做设计、做样片在镜头表
server/launch.ts       入口（`@dfs/plugin-server/launch`）：工作台以只清理的方式起时（`DFS_PLUGIN_DELETE_ONLY`）进 delete-only.ts，平时进 main.ts
server/delete-only.ts  只清理的方式：不碰项目目录，只开库、按前缀里的项目 ID 回 health 和删除工程
server/project-delete.ts 删除工程时：列出分镜几条，删掉这个项目在库里的行
server/main.ts         启动：开库，拼起服务，请求交给 `@dfs/plugin-server/front`；页面默认读 dist/，开发模式用包里的 dev-pages.ts
server/plugin.ts       插件的 ID 和名字（同素材插件）
@dfs/plugin-server/config、project-files  数据目录、缓存目录、工作台地址、项目 ID、项目文件与视频工程
server/db.ts           库 storyboard.db（读写在 `@dfs/plugin-server/project-store`，这里定表名和内容）：整份、分镜的历史、撤销一轮的差别、素材的名字、看过的版本；还没搬去镜头表的旧数据（带镜头的）只读打开，等 `plugins/shotlist` 的搬数据命令
server/migrate.ts      整份的风格：库里多挂的风格并进风格描述，定主风格
server/ops.ts          分镜的操作：整组成功或整组不写、对版本、自动起 ID、盖版本号（stamped）
server/records.ts 和 @dfs/plugin-server/records  整份拆成一条条记录（整份、分镜）：比差别、倒回去、合并几次差别
server/service.ts      拼起来：状态、写入、撤销、撤销一轮、删除工程（交给 project-delete.ts）、退回、叠好的风格、给镜头表的分镜摘要
@dfs/plugin-server/media        素材的图、视频的定格、缺素材的图；长边超过画幅的图缩成 WebP
server/script.ts       文案分句、未落入分镜的句子
server/climb-plan.ts   爬坡：存下的一轮怎么读、分成几处建议、采纳成哪些操作、口播的检查、给评审的样子
server/climb-service.ts、climb-store.ts  爬坡：接工作台（范围、每轮的样子和检查、改的一方不写分镜）、按处列出、采纳和不要；库里的原样、每轮、决定
@dfs/plugin-server/owners、server/context-text.ts  按归属记的撤销和经过、告诉助手的话
server/used-ids.ts     用过的分镜、句、素材 ID（库的 used_ids）：自动起的避开，写进来的只收原来那一个
server/unread.ts       未读改动：助手写的、比看过的版本新的条，和看过的那一版比出改了哪几格（看过的版本记在库的 panel_seen）
server/host-client.ts 和 @dfs/plugin-server/host-client  经工作台问素材插件和风格插件、读本工程的爬坡、列项目、读镜头表的镜头落在哪几条（ShotListClient）
server/inherit-style.ts 新项目的分镜表沿用上一个项目的主风格：挑来源项目
server/mcp.ts、mcp-guide.ts  给助手的工具；总说明（只说工具）、点名 skill 的情况提示
server/app.ts          给页面和别的插件的接口（镜头表读 `api/brief`，页面读 `api/shots`，风格库读设 `api/main-style`）
server/main-style-route.ts 给风格库从库选用读、设主风格和自由度（`api/main-style`），走 update_board
server/visuals.ts      在视频平台上生成缺的画面：请求、负责人确认后提交、等结果、取消、存进素材库并关联回配图素材
server/visual-platforms.ts 各视频平台的接口（fal、HeyGen）：型号、上限、提交、查进度、取消。对照的官方文档见 docs/research/vendor-terms.md
server/visual-testing.ts 测试用的模拟平台
server/item-uses.ts    所有项目里哪些分镜（配图素材、录音段）在用哪些素材，哪些项目的主风格、品牌风格在用哪些风格
server/items.ts        登记分镜和风格：查找的条目、现在的名字、交接卡片
server/testing.ts      测试用的：假的风格库，临时项目和假素材库用 @dfs/plugin-server/testing
shared/api.ts          server 和 web 共用的接口类型
shared/animatic.ts     口播的时长：有录音段的按录音段，别的按字数估（工具返回用，数和镜头表 skill『做样片』里写的对上）
shared/visuals.ts      生成请求的状态和页面看到的内容
shared/climb.ts        爬坡的路径、存下的一轮和按处列出的类型
web/                   Vite + React 页面，@ 指向 web/src
  src/board/page.tsx   分镜页：窗口工具、目录与定位（header.tsx）、按口播时长分组（groups.ts、group-head.tsx）、表格和文案（panel-list.tsx、index.css）、行上的方向键和焦点（包里的 row-keys.ts）、底部操作（picked-bar.tsx）、单个与多选引用（refer.ts、ref-card.ts）、配图素材缩略图（material-thumb.tsx、material-strip.ts）。行内编辑（cell-edit.tsx、table-cells.tsx）复用 @dfs/ui 的编辑器，失败或刷新后恢复（包里的 cell-drafts.ts、draft-alerts.tsx）；框选、展开收起、详情栏与分隔线用 @dfs/ui。意见的描述和定位在 comments.ts，清单由工作台管理
  src/board/           右边一栏：一条分镜（panel-side.tsx）、历史和写一句（side-parts.tsx）、整份和缺素材（board-side.tsx）、文案（script-side.tsx）、爬坡建议（climb-side.tsx，列表 use-climbs.ts，交接卡片 climb-text.ts）；落在哪几个镜头（shot-ranges.ts 读 `api/shots` 并在镜头表里打开，shot-links.tsx）；表上写一句怎么改（comment-dialog.tsx）；表上的弹窗（壳是包里的 board-dialog.tsx，关联素材、历史、试听口播 item-dialogs.tsx，看素材 material-dialog.tsx、试听口播 take-dialog.tsx（一串句子 takes.ts，播放按钮 take-button.tsx）、播放 media-player.tsx、player-time.ts（进度条只铺片段时的范围；"整段"开关在这一页里记着 whole-scrub.ts），在素材窗口里打开 play-material.ts、play-request.ts）；关联素材（materials.tsx）、序号下标记的气泡（包里的 mark-tip.tsx）、未读的"已改"和详情里的"上次看过以后"（unread.tsx）；右键菜单（一条、选中的几条：panel-menu.tsx，挪到哪、一组还是一条：panel-menu-model.ts；缺素材的一项在 board-side.tsx）、自动存的文本框和挑素材在 `@dfs/ui`（auto-field.tsx、ref-picker.tsx）、主风格卡片和选择（main-style.tsx）、风格的列表和叠好的层（style-list.tsx、style-fields.tsx）、填进对话的文字（comments.ts、design.ts 交给镜头表的『做设计』）
  src/main.tsx         `setPluginPage('storyboard', …)` 告诉 `@dfs/ui` 插件 ID 和叫法（包里出错说明、返回按钮的字）；和工作台的消息往来、出错说明、空状态这些共用件在 `@dfs/ui`
vite.config.ts         root 是 web/，打包输出到 dist/
```

## 写法约定

- 代码零注释，含义靠命名；注释检查是仓库根的 `scripts/check-comments.ts`，`biome-ignore` 也是注释
- 颜色只用主题变量，亮色和暗色都要成立；coss ui 有的组件一律用 `@dfs/ui/components/ui/` 里的，右键菜单、主题、语言、事件流、全屏这些通用件也从 `@dfs/ui` 引用，不另写一份（`packages/ui/AGENTS.md`）；`index.css` 先引 `@dfs/ui/theme.css` 和 `@dfs/ui/plugin-layout.css`
- 断点：`sm:`、`max-sm:` 认视图布局（`<html data-layout>`）；分镜自己按宽度的排布用容器查询，顶栏按量出来的宽度
- 界面文字用中文，标识符用英文，对照见 `docs/glossary.md`
- 不引用工作台或别的插件的代码，共用的约定放 `packages/contracts`；不写项目里的文件
- 写入一律经 `server/ops.ts` 的操作，页面和工具同一套；叠好的风格一律经 contracts 的 `styleLayers`，别处不自己拼
- `api/media/` 的响应带 `MEDIA_HEADERS`
- 接口回 200 加 `ok: false` 表示冲突或值不对；推给页面的事件走 WebSocket，只带序号，页面再取整份

## 截图检查

由工作台启动来看（在项目的对话里开"分镜"标签），截图方法见 `console/AGENTS.md`。视图在 iframe 里。
