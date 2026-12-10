# storyboard

分镜插件：一个项目一份分镜表，整份带一栏文案，是按顺序的一条条粗分镜（口播、画面描述、风格、关联素材、备注），每条下面挂几个镜头（对着哪几句口播、关键帧画面稿 HTML、怎么动、和下一个镜头怎么接）；粗分镜和镜头各留历史，按镜头、按工程记做没做；在工作面板的"分镜"标签里看着关键帧改、点中一处提意见，助手用它的工具读写。跟着项目（每个打开的项目一个进程），没有视频工程也能用。业务见根目录 `docs/business-architecture.md`，接入方式见 `docs/architecture.md`，设计见 `docs/specs/storyboard.md`，数据格式在 `packages/contracts/src/storyboard.ts`。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `pnpm dev --repo <项目目录>` | 单独启动服务，只监听本机，默认端口 4730，`--port` 或 `PORT` 改端口，`--base` 改路径前缀。终端打印带令牌的地址，要用它打开。项目 ID 读项目目录的 `.dfs/project.json`；素材库、风格库要在工作台里才连得上。改 `server/` 自动重启（令牌会换），改 `web/` 热更新 |
| `pnpm lint` | Biome 检查加注释检查 |
| `pnpm typecheck` | 检查 server 和 web 的类型 |
| `pnpm build` | 类型检查后用 Vite 打包 web，产物供工作台日常打开插件使用 |
| `pnpm test` | 跑 `server/`、`web/src/` 下的 vitest 测试；本机有 Chrome 时真截一张画面稿 |
| `pnpm migrate:one-engine` | 已制作的标记搬成每个镜头一个（0106）：默认只打印会改什么；`--apply --backup` 先备份库再改；`--home` 换工作台数据目录 |

用到本机的 `ffmpeg`（视频的定格）和 Chrome（画面稿的截图），没有时那一处写明，别的照常。

## 目录

```
manifest.json          给工作台的清单：跟着项目、主窗口"分镜"、窗口"爬坡建议"、爬坡、给助手的工具、撤销一轮、给助手的流程和目录和 skill
agent/*.md             给助手的流程和目录（几百字，对话开头给；做样片那段只在项目有工程时给）
skills/<名字>/SKILL.md 给助手的 skill：拆粗分镜、做设计、做样片、爬坡的细则（工作台随会话交给助手）
server/launch.ts       入口：工作台以只清理的方式起时（`DFS_PLUGIN_DELETE_ONLY`）进 delete-only.ts，平时进 main.ts
server/delete-only.ts  只清理的方式：不碰项目目录，只开库、按前缀里的项目 ID 回 health 和删除工程
server/project-delete.ts 删除工程时：列出分镜几条、镜头几个，删掉这个项目在库里的行
server/main.ts         Node HTTP 服务：先过鉴权，按 --base 去掉前缀；/api 交给 Hono，/mcp 给助手，页面默认读 dist/，开发模式交给 Vite
server/auth.ts、routing.ts、events.ts、event-socket.ts  鉴权、路径、事件流（同素材插件）
server/config.ts       数据目录、缓存目录、工作台地址、项目 ID
server/db.ts           库 storyboard.db：整份、粗分镜和镜头的历史、撤销一轮的差别、素材的名字；打开时把一层的分镜搬成粗分镜加镜头、把场和段的旧数据搬成分镜（migrate.ts）
server/one-engine-migration.ts 已制作标记搬成每个镜头一个（scripts/migrate-one-engine.ts 调它）：留项目的工程那份，读不到时留唯一的或最新的；历史里的旧键一起改
server/ops.ts          分镜的操作：整组成功或整组不写、对版本、自动起 ID、盖版本号（stamped）
server/records.ts      整份拆成一条条记录（整份、粗分镜、镜头、已制作标记）：比差别、倒回去、合并几次差别
server/service.ts      拼起来：状态、写入、撤销、撤销一轮、删除工程（交给 project-delete.ts）、退回、叠好的风格、已制作、关键帧的截图
server/frame-html.ts   画面稿（镜头的关键帧）：清洗、列素材、换素材、改一处字和图、改了哪几处、发出去的文档
server/media.ts        画面稿里的图、字体、视频的定格、缺素材的图；长边超过画幅的图缩成 WebP
server/snapshots.ts    用本机的 Chrome 截关键帧（截图叫 snapshot，shot 是镜头）
server/frame-thumbs.ts 关键帧小图：表上、侧栏里的格子用的截图，按需排队截、缓存
server/project-files.ts 项目里的文件（不许出项目目录）、列图和视频、认视频工程
server/build-diff.ts   做画面时、设计时的内容和现在的逐项差别，粗分镜和镜头走到哪一步
server/script.ts       文案分句、未落入分镜的句子
server/climb-plan.ts   爬坡：存下的一轮怎么读、分成几处建议、采纳成哪些操作、口播的检查、给评审的样子
server/climb-service.ts、climb-store.ts  爬坡：接工作台（范围、每轮的样子和检查、改的一方不写分镜）、按处列出、采纳和不要；库里的原样、每轮、决定
server/owners.ts、context-text.ts  按归属记的撤销和经过、告诉助手的话
server/host-client.ts  经工作台问素材插件和风格插件、读本工程的爬坡、列项目
server/take-migration.ts、take-migration-cli.ts  一次性的迁移：口播录音的片段（关联素材）按转写切成每句的录音段，手动跑，先预演再 --apply
server/inherit-style.ts 新项目的分镜表沿用上一个项目的主风格：挑来源项目
server/mcp.ts、mcp-guide.ts  给助手的工具；总说明（只说工具）、关键帧 HTML 的格式、点名 skill 的情况提示
server/app.ts          给页面和别的插件的接口、画面稿的 CSP
server/testing.ts      测试用的：临时项目、假的素材库和风格库、假的截图
shared/api.ts          server 和 web 共用的接口类型
shared/animatic.ts     口播的时长：有录音段的按录音段，别的按字数估（工具返回用，数和 skill『做样片』里写的对上）
shared/climb.ts        爬坡的路径、存下的一轮和按处列出的类型
web/                   Vite + React 页面，@ 指向 web/src
  src/board/page.tsx   分镜页：顶栏（header.tsx）、选中的几条和几个镜头（浮在底部的一条 picked-bar.tsx，挡住点中、改字的那一行时把它滚上来）、按顺序排开的分镜（像编导表格的列表 panel-list.tsx，一行一条粗分镜、展开看镜头，字限三行、有截断的带"展开全文"（展开、改字时高度的过渡和按住被点的那一行在 row-fold.ts），点字直接改 cell-edit.tsx、table-cells.tsx，点别处只选中，拖动框选、Shift 点连续选中 marquee.ts，表头全选、Esc 清掉选择 select-all.ts，行尾"⋯"；配图素材的一串小缩略图 material-thumb.tsx，几列几个 material-strip.ts）、右边一栏（壳和分段 side.tsx，宽度 side-share.ts，分隔线 splitter.tsx）、攒着的意见（tray.tsx）
  src/board/           右边一栏：一条粗分镜（panel-side.tsx）、一个镜头（shot-side.tsx），两边共用的历史、状态一行、写一句（side-parts.tsx）、整份和缺素材（board-side.tsx）、文案（script-side.tsx）、爬坡建议（climb-side.tsx，列表 use-climbs.ts，交接卡片 climb-text.ts）；表上写一句怎么改（comment-dialog.tsx）；表上的弹窗（壳 board-dialog.tsx，看关键帧、关联素材、风格、历史 item-dialogs.tsx，看素材 material-dialog.tsx、试听口播 take-dialog.tsx（一串句子 takes.ts，播放按钮 take-button.tsx）、播放 media-player.tsx、player-time.ts（进度条只铺片段时的范围；"整段"开关在这一页里记着 whole-scrub.ts），在素材窗口里打开 play-material.ts、play-request.ts）；关联素材（materials.tsx）、走到哪一步（build-status.tsx）、序号下标记的气泡（mark-tip.tsx）；关键帧（frame-view.tsx，小格子用 `thumb` 显示截图）、点选和改字（stage.tsx、hit.ts）、右键菜单（一条、一个镜头、选中的几个：panel-menu.tsx，挪到哪、一组还是一条：panel-menu-model.ts；缺素材的一项在 board-side.tsx）、自动存的文本框（auto-field.tsx）、挑素材（ref-picker.tsx：整页一个弹框，素材库一页嵌素材插件的挑素材视图，另一页是项目文件）、风格的列表和叠好的层（style-list.tsx、style-fields.tsx）、填进对话的文字（comments.ts、design.ts）、在剪辑里看（watch-in-editor.ts，参数在 play-request.ts）
  src/lib/context-menu.ts、use-context-menu.ts  右键菜单的规矩和打开、关（照素材插件的写一份），样子在 src/components/item-menu.tsx
  src/lib/host.ts      嵌在工作台里时收主题、视图布局、定位参数、显示没显示，发 ui/compose、ui/update-model-context、ui/open-view，弹框压暗整页
  src/components/ui/   coss ui 的组件（从剪辑、素材里同一份拷来，MIT，许可在 ui/LICENSE-coss）
vite.config.ts         root 是 web/，打包输出到 dist/
```

## 写法约定

- 代码零注释，含义靠命名；注释检查是仓库根的 `scripts/check-comments.ts`（`components/ui/` 除外），`biome-ignore` 也是注释
- 颜色只用主题变量，亮色和暗色都要成立；coss ui 有的组件一律用它。画面稿的底色和字不跟主题
- 断点：`sm:`、`max-sm:` 认视图布局（`<html data-layout>`）；分镜自己按宽度的排布用容器查询，顶栏按量出来的宽度
- 界面文字用中文，标识符用英文，对照见 `docs/glossary.md`
- 不引用工作台或别的插件的代码，共用的约定放 `packages/contracts`；不写项目里的文件
- 写入一律经 `server/ops.ts` 的操作，页面和工具同一套；叠好的风格一律经 contracts 的 `styleLayers`，别处不自己拼
- 画面稿是别人写的内容：进库先过 `cleanFrameHtml`，发出去带 `frameHeaders`，`api/media/` 的响应带 `MEDIA_HEADERS`；页面里只放 `sandbox="allow-same-origin"` 的 iframe，不加 `allow-scripts`，不把它的 HTML 插进页面自己的 DOM。改这几处要补上测试，再拿 `<script>`、`onerror`、外链、`../` 真试一遍
- 接口回 200 加 `ok: false` 表示冲突或值不对；推给页面的事件走 WebSocket，只带序号，页面再取整份

## 截图检查

由工作台启动来看（在项目的对话里开"分镜"标签），截图方法见 `console/AGENTS.md`。视图在 iframe 里，画面稿又在视图的 iframe 里；经 DevTools 协议点关键帧时按坐标点盖在上面的那一层（`data-testid="stage"`）。
