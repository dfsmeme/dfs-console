# editor

剪辑插件：预览视频工程，助手在里面改代码。新建的是网页工程（引擎 `web`），已有的 HyperFrames、Remotion 工程照常打开。业务见根目录 `docs/business-architecture.md`，接入方式见 `docs/architecture.md`，设计见 `docs/specs/editor.md`。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `pnpm dev --repo <视频工程目录>` | 单独启动服务，只监听本机，默认端口 9011，`--port` 或 `PORT` 改端口，`--base` 改路径前缀。终端打印带令牌的地址，要用它打开。改 `server/` 自动重启（令牌会换），改 `web/` 热更新 |
| `pnpm lint` | Biome 检查加注释检查 |
| `pnpm typecheck` | 检查 server、web 和 Service Worker（`web/sw/`）的类型 |
| `pnpm build` | 类型检查后用 Vite 打包 web，产物供工作台日常打开插件使用 |
| `pnpm build:release` | 打发布版的界面（`--mode release`）：打包变量关掉 Remotion，界面里 `remotion`、`@remotion/*` 的引用换成空壳（`scripts/without-remotion.ts`），打完查一遍没有 Remotion 的代码（`scripts/check-release.ts`） |
| `pnpm test` | 跑 `server/`、`web/src/`、`web/sw/`、`scripts/` 下的 vitest 测试，先按自用版跑全套，再按发布版（`--mode release`）跑加载过打包变量的和还没有加载记录的 |

由工作台启动时按 `manifest.json`：`tsx server/launch.ts --repo … --port … --base /projects/<项目>/plugins/editor/`，环境变量 `DFS_PLUGIN_TOKEN` 给令牌、`DFS_PLUGIN_HOST_URL` 给工作台的地址（经它调素材插件和分镜插件，`docs/specs/editor.md` 的"素材清单""时间线"）；这时只认请求头 `x-dfs-plugin-token`，不发 Cookie、不打印令牌，读完就从环境变量里删掉，子进程（tsc、ffmpeg、装依赖）拿不到。

设置（压缩版、本地缓存、时间线、截帧、预览）声明在 `manifest.json` 的 `settings` 里，工作台在设置页的"剪辑"分区里改：启动时经 `DFS_PLUGIN_SETTINGS` 给值，改了以后 `PUT /api/settings` 推来，马上用上；单独运行时用声明里的默认值（`docs/specs/editor.md` 的"设置"）。

## 目录

```
manifest.json        给工作台的清单
agent/*.md           给助手的流程和目录：在剪辑里改、截帧、量化检查、图层和动效
server/launch.ts     入口（`@dfs/plugin-server/launch`）：工作台以只清理的方式起时（`DFS_PLUGIN_DELETE_ONLY`）进 delete-only.ts，平时进 main.ts
server/delete-only.ts 只清理的方式：不打开项目目录，只回 health 和删除工程
server/main.ts       Node HTTP 服务：隔离框的文件只认地址里的通行证（由工作台启动时，标记已经由工作台验过），别的先过鉴权；按 --base 去掉前缀，入口跳到项目的工程（读不到时到"没有工程"页），r/、h/ 交给各自的实例；素材清单的接口和工具自己答，别的插件之间的接口落到 Remotion 工程
server/remotion-instance.ts 一份 Remotion 工程：它的 Vite、接口、事件流、监听和给助手的工具，前缀 r/<目录>/
server/ui-instance.ts 剪辑的固定界面，网页工程和 HyperFrames 的接口、监听，前缀 h/
server/web/          网页工程（`docs/specs/editor.md` 的"网页工程"）：driver.ts 插进页面的驱动（定位、播放、等画面就绪），film.ts 用无头 Chrome 逐帧画、混声音、编码，截帧、检查和出片共用，session.ts 量化检查的接口，layers.ts 跟着驱动插进页面、画图层的脚本
server/edit/         图层（`docs/specs/editor.md` 的"图层"）：store.ts 带版本读写 edit.json 和片长，ops.ts 助手的改动，rough-cut.ts 按分镜铺初剪，service.ts 找工作树、取分镜和素材，tools.ts 给助手的工具，routes.ts 页面的接口
server/jianying/     导出剪映工程（`docs/specs/editor.md` 的"导出剪映工程"）：build.ts 转动效、拷素材，place.ts 位置和轨道的换算，draft.ts 草稿 JSON，folder.ts 草稿目录，manager.ts 一次一个、取消、压缩包，tools.ts 给助手的工具
server/frame-site.ts 发隔离框的文件，预览和 film.ts 共用；frame-page.ts 插守卫、驱动或运行时和 CSP；hyperframes-runtime.ts 找 HyperFrames 的运行时（单独一个文件，出片进程不能带上 Vite）
server/project-delete.ts 删除工程时：按项目目录和用过的工程目录的键（记在 engine-dirs.json）删掉数据目录和缓存目录下这个项目的目录
server/engines.ts    只从 `.dfs/project.json` 读项目的工程（读法在 contracts 的 engines.ts），读不到时写原因；指定或更换时才查候选，按请求核对嵌套目录，提交前复查再原子改绑；engine-target.ts 识别、创建、检查目标；engine-routes.ts 地址
server/hyperframes.ts 隔离框的接口、工程写的版本；film-check.ts 静态检查、按原文找行；sandbox.ts 通行证、隔离框标记从哪来；frame-media.ts 一份 HyperFrames 工程的压缩版和给外层页面下载的地址；frame-media-guard.ts 守卫里的素材交接（换成外层页面交来的本地文件）；frame-ready-guard.ts 守卫里核对当前帧和预载进度；frame-pick-guard.ts 守卫里的点选应答；hyperframes-elements.ts 点中的元素对回 HTML 里的文件和行；hyperframes-media-tags.ts 时间线块的代码位置（静态读根合成和子合成里的视频、声音、图片标签）；hyperframes-stills.ts 用 `hyperframes snapshot` 截帧；hyperframes-process.ts 截帧和量化检查共用的命令执行，和出片共用 Chrome 临时目录短路径
server/plugin.ts     插件的 ID 和名字（名字在 copy/plugin.ts），鉴权的 Cookie 名和拒绝的说明用；鉴权、路径、事件流、启动、给助手的语言在 `@dfs/plugin-server`
server/app.ts        Hono 应用，接口都挂在 /api 下
server/settings.ts   设置：读清单里的声明，按 DFS_PLUGIN_SETTINGS 或工作台推来的值取值，变了通知各部分
server/watch.ts      监听工程代码（跳过 node_modules、public、点开头和输出目录）和 public
server/project-assets.ts 素材清单（项目的 `.dfs/assets.json`，路径在 shared/asset-manifest.ts；一个进程一份，main.ts 起）：搬旧清单、读清单、写 `.gitignore` 那一段（gitignore.ts）、经工作台整份登记引用、排队拉缺的文件、核对已经在的文件（哈希按路径、大小、修改时间、状态变更时间、inode 缓存）、加进工程（写清单）、换文件时列素材库；asset-places.ts 项目的工程默认放哪、Remotion 页面按自己的 public 补路径；asset-routes.ts 它的接口（进程、Remotion、HyperFrames 三处挂同一份）；atomic-write.ts 临时文件再改名的写法
server/pull.ts       拉一个素材文件：新建临时文件，reflink 或整份拷（核对哈希）或下载，再改名；不用硬链接和软链接，不打开已有的文件写；收拾没拉完的临时文件
server/host-client.ts 凭插件令牌经工作台调别的插件（/host/plugins/<插件>/…）、声明多了一份工程（/host/created）；panels.ts 经它取分镜表的分镜、镜头表的镜头和动效给标尺（api/panels）
server/hot-graph.ts  从工程入口找不到了的模块（摘掉、删掉的章节），给页面转成 dfs:hot-prune，并让 Vite 下次 import 时重新执行
server/typecheck.ts  后台类型检查：工程自己的 tsc、防抖、一次一个、解析输出
server/repo.ts       一份 Remotion 工程：入口、public、包管理器、依赖装了没有（只读，不执行工程代码）
server/compression/  压缩版：kinds.ts 每类做哪些文件、档、放在哪、是否有效；encoders.ts ffmpeg 参数和子进程；woff2-worker.ts 转 WOFF2 的子进程；manager.ts 扫描、按类排队、插队、从别的机器来的请求挂着等、设置改了以后怎么办；video-previews.ts 远端视频按哈希借素材库压缩版、固定文件版本；serve.ts /static 给压缩版还是原文件、503；throttle.ts 合并推送
server/media-info.ts 素材信息：ffprobe 读时长、分辨率、有没有画面和声音（按路径、大小、修改时间记在内存），压缩版的状态
server/waveform.ts   波形：ffmpeg 解成单声道 f32，每 10 毫秒一个峰值，缓存
server/thumbnails.ts 缩略图：一次请求抽一条（每张单独 seek，横着拼），有压缩版时从压缩版抽，缓存
server/media-jobs.ts 波形和缩略图共用的 ffmpeg 队列（同时 2 个，同一个 key 合并）
server/local-cache.ts 本地缓存的服务端：返回 sw.js（构建版读 dist/remotion/，开发模式从 web/sw/ 现打，打包在 scripts/service-worker.ts），核对接口（向自己的 /static/ 发 HEAD 取 ETag）
server/static.ts     public 和工程里文件的路径校验（不出那个目录、不经软链接出去）、Range、ETag
server/mcp.ts        给助手的工具（MCP，只在由工作台启动时开）：grab_frames（说明、参数、返回格式；怎么截在 agent-frames.ts：按对话找工作树、找镜头、排队，各种工程怎么截在 climb/stills.ts），跟着项目的 add_asset（新加进清单的带建成声明），参数校验和返回格式；出片的工具在 renders/tools.ts，量化检查的在 checks/tool.ts
server/renders/      出片（跟着项目，main.ts 起一个）：出片进程 runner.ts（Node 直接跑，跑引擎、统一响度、放好成片，写进度文件），它和剪辑共用的任务和进度格式（job.ts）、引擎的参数、HyperFrames 进度行的对法、响度两遍的参数（engine-args.ts，和 runner.ts、job.ts 一样只用能直接擦掉的类型），工程能不能出、用哪个命令、根合成的尺寸（engine.ts），独立进程组起它、看活着没有、结束整个进程树（process.ts），轮次和默认成片名（names.ts），日志的最后几行（log-tail.ts），估计还要多久（eta.ts），工程版本和指纹（revision.ts），出片记录、正在出的、上次的出片要求、收尾、存进素材库（manager.ts），失败原因（failures.ts），量成片（media.ts），经工作台调素材库、保活（host.ts），接口和发成片文件（routes.ts），给助手的工具（tools.ts）
server/publishing/   封面和发布准备（`docs/specs/editor.md` 的"封面和发布准备"）：store.ts 按出片 ID 存和改，cover-image.ts 读图、核对比例、转码，evidence.ts 取成片画面、商单和口播，tools.ts 给助手的三个工具
server/remotion-loopback.ts  截帧和出片进程里 Remotion 的页面服务只监听 127.0.0.1
server/remotion-bundle.ts  截帧和出片共用的工程依赖查找、打包和 webpack 缓存目录。截帧才插检查脚本、接编译错误、链接 public，出片复制 public
server/frames/       截帧：grabber.ts 管截帧进程（临时目录指到缓存目录）、排队（点选的截图和预热插到前面）、指纹和打包是否过期；worker.ts 是截帧进程（工程自己的 bundler、renderer，也替量化检查找镜头、按段渲）；targets.ts 帧号和秒数换算；bundle-problems.ts 编译错误的位置；probe.ts 打包时放在入口前面的检查脚本（渲染时才打开：记每帧的声音、量排版、找镜头的标记和段）
server/checks/       量化检查（`docs/specs/editor.md` 的"量化检查"）：tool.ts 工具的说明和参数，manager.ts 排队、同样的参数接着等、工程没改过时给上次的结果，run.ts 一次检查（找镜头、分段渲、限时、分析、出报告），session.ts 各种工程共用的接口，remotion.ts 经截帧进程查 Remotion 工程，hyperframes-session.ts 查 HyperFrames 工程（检查用的页面、hyperframes render 和 timeline），cdp.ts 开无头浏览器和 DevTools 协议，shots.ts 按镜头分组、范围、分段、切点，pixels.ts 画面的亮度和动没动，layout.ts 排版和平台遮挡区，audio.ts 响度、配音怎么认、单独合一条声音、停顿，analyze.ts 每项的判定和说法，report.ts 报告，thresholds.ts 阈值和默认值
server/climb/        爬坡（`docs/specs/editor.md` 的"爬坡"）：范围、截帧和检查的接口（routes.ts），排队和截帧（capture.ts），截哪几帧（plan.ts），各种工程怎么截（stills.ts，助手的截帧也用它），Remotion 在别的目录另开一份（variants.ts），对比窗口的接口和取出的一轮（view.ts）
shared/api.ts        server 和 web 共用的接口类型
shared/renders.ts    出片的类型（正在出的、出片记录、出片要求、状态、步骤），server 和 web 共用；shared/render-settings.ts 出片要求的校验、分辨率能出的档；shared/render-text.ts 时长、哪一步、出片要求、失败交给助手的话这些说法，页面和工具共用
shared/publishing.ts 封面、发布备选、平台活动的类型、取值和时效，server 和 web 共用
shared/climb.ts      爬坡对比窗口的参数和接口类型，server 和 web 共用
shared/local-cache.ts 本地缓存里页面、Service Worker 和服务端共用的约定：路径、请求头、消息
shared/media-files.ts 按扩展名认视频、音频、图片：查看文件的种类、工程里 public 以外的文件能不能读（`repo-files/`、`?repo=`），和清单里查看文件的 `extensions` 对得上（`server/manifest.test.ts`）
web/sw/              本地缓存的 Service Worker：拦哪些请求（main.ts），从 IndexedDB 回整段或 Range、存缩略图和波形（serve.ts）
web/                 Vite + React 页面，@ 指向 web/src
  src/remotion/internals.ts  用到的 Remotion 非公开接口全在这里
  src/remotion/static-files.ts  remotion_staticBase 和换过的 public 文件的地址
  src/jianying/      导出剪映工程的按钮、弹框和进度
  src/edit/          图层的界面：时间线、右侧面板、画布上拖动、加素材、初剪；edit-store.ts 存改动、撤销和冲突
  src/editor/        顶栏（editor-header.tsx；放不下时按量出的宽度一样样收：不写工程名和合成尺寸、状态换短写法、按钮收成图标、收进"⋯"，header-fit.ts 算，header-actions.tsx 是按钮、"⋯"菜单和量宽度用的几份看不见的按钮）、合成选择、预览和播放控制（各种工程共用 transport.tsx 的操作和读数，frame-store.ts 按变化保存位置，frame-memory.ts 管归属和保留上限）、右侧面板（side-panel.tsx，片段和选中两页）、预览画面的右键菜单（preview-menu.tsx，菜单项和时间的写法 preview-menu-model.ts）、这一刻写一句（moment-note.tsx，标题 moment.ts，意见的定位、截图和跳转 review.ts、review-source.tsx；浮在画面下沿的小输入框 note-box.tsx，片段添加意见也用它）、右侧面板放哪和预览、时间线各占多高（layout.ts，各种工程共用的排布 editor-body.tsx）、编译错误（compile-error-overlay.tsx）、顶栏的状态（status.ts 汇总素材清单、类型检查、压缩、本地缓存，status-indicator.tsx 对勾、三种写法（顶栏挑）、弹出的详情）、类型错误的列表（typecheck.tsx）、压缩的状态（compression.ts、当前合成用到的素材 composition-media.ts）、时间的写法（timecode.ts）、预览里放不出来的媒体（media-problems.tsx，在捕获阶段接住 Player 里媒体的 error，话在 media-problem-text.ts）、热更新没换上的模块和热更新的事件 `dfs:hot-update`、`dfs:hot-prune`（发在 window 上，hot-failures.ts）、错误的文件和行号（error-location.ts 读调用栈、按 Vite 的 source map 换回源文件，located-error.tsx 显示）
  src/timeline/      时间线（timeline.tsx，各种工程共用；一行轨道和块 track-row.tsx，整片缩略条 overview.tsx，放进播放控制的工具 timeline-tools.tsx，太窄时合并 condense.ts）：口播按录音段切成一句一块（narration.ts、use-narration.ts），选一段（time-range.ts、range-layer.tsx），选区、点过的段、记住的样子和回到原处（use-timeline-desk.ts、view-memory.ts），位置的写法和找法（place.ts、place-request.ts、locate.ts、shot-jump.ts、use-starts.ts），底栏写哪一处和引用卡（focus.ts、desk-bar.tsx），目录和定位（directory.ts、desk-finder.tsx），全片扫描、换算绝对帧（sequences.ts）、实际挂着的时间（observed.ts）、媒体上轨道、音频按文件长度截断、排轨（tracks.ts，文件长度由 use-media-lengths.ts 取）、分镜的标尺：按镜头的标记（没有标记的旧样片按代码里的段）对上分镜和镜头、分两层、只播和只循环跟着跳、这一刻在哪（panels.ts），下面一行动效（按动效的标记画、重叠的分行 motions.ts，添加意见和挑参照效果 motion-note.tsx），标尺和它的右键菜单（panel-ruler.tsx，各种工程共用，菜单项 ruler-menu-model.ts，循环按钮 ruler-toggle.ts），取分镜、镜头和动效，拼出标尺的几行（use-panels.ts）、引用按文件归组和热更新后找回选中（references.ts）、选中对到时间线上的片段（pick-match.ts）、交给助手的卡片和快捷短语（actions.ts），给一块添加意见的小输入框（clip-note.tsx，和这一刻的同一个 editor/note-box.tsx），面板和输入框共用的这一块是哪一块（use-reference-context.ts）、右侧面板里的素材（selection-panel.tsx）、循环一段（loop.ts）、素材块的右键菜单（菜单项 clip-menu-model.ts，菜单 clip-menu.tsx，右键、菜单键、长按和关 use-clip-menu.ts；片段面板里同一个菜单是 clip-menu.tsx 的 PanelClipMenu）、块的 key 对不上时按种类、文件和起点找回（use-key.ts）、波形、缩略图、缩放
  src/pick/          选择：工程代码的 jsx-dev-runtime 换成记位置的一层（source-plugin.ts、jsx-dev-runtime.ts、sources.ts），fiber 取层和所在组件（fiber.ts、layers.ts），把 JSX 对到 Sequence 和媒体的登记上、给时间线用（registrations.ts），命中（hit.ts），截图画框（shot.ts），各种工程各自怎么命中、取层、截图（picker.ts 是接口和 Remotion 的，HyperFrames 的在 hyperframes/frame-picker.ts），盖在画面上的一层（pick-overlay.tsx），弹框或放进右侧面板的那一页（pick-panel.tsx），选中的那一层的右键菜单（pick-menu.tsx）
  src/solo/          单独预览一个文件（solo-preview.tsx）、用到的几段和逐帧、循环的换算（solo.ts）、文件放哪个地址和它在素材库里是哪个（sources.tsx）、从素材库和查看文件跳回来时找用它的块（jump.ts，收参数、选中 use-file-jump.ts）
  src/viewer/        查看文件这种窗口（地址 viewer）：页面和启动（viewer-app.tsx，各种工程共用的 ViewerPage、ViewerView）、同一个对话里共用扫描结果（shared-scan.ts 消息和谁答谁收，use-shared-scan.ts 答的一方和问的一方）、没人答时自己载入工程扫全片得出用到的几处（viewer-scan.tsx）、预览和进度条（viewer-player.tsx）、文件信息和来源和用到的几处（viewer-info.tsx）、放哪个地址和文件信息（viewer-media.ts）、哪几块算用了它、突出哪一处、打开和跳回的参数（viewer.ts）、剪辑里打开它的按钮和请求（open-viewer.tsx）、右键菜单（viewer-menu.tsx）
  src/renders/       出片：出片标签（renders-app.tsx，地址 renders）、正在出的和选中的那一片和出片记录（render-views.tsx）、出片的弹框（start-dialog.tsx）、剪辑顶栏的"出片"和出完的提示条（render-button.tsx）、地址和参数、放哪个文件、交给助手的卡片（renders.ts）、出片记录和正在出的那一片的右键菜单（render-menu.tsx）
  src/publishing/    出片标签里成片下面的封面、发布备选、平台活动
  src/climb/         爬坡：对比窗口（climb-app.tsx，地址 climb）、两轮来回切着播（round-player.tsx）、配对截帧和问题对到哪一帧、默认看哪两轮、交给助手的卡片（climb.ts）、顶栏和标尺的"爬坡"（climb-action.tsx）
  src/local-cache/   本地缓存的页面这一侧：按 site 起（Remotion 注册 Service Worker，HyperFrames 不注册）、打开时核对、下载队列和淘汰（downloader.ts）、读出存好的文件交给隔离框、大小的写法（format.ts）
  src/hyperframes/   网页工程和 HyperFrames 工程的页面：隔离框的播放器（frame-player.ts，网页工程用 web-player.ts）、点选（frame-pick.ts 核对守卫的回话、交给服务端的位置线索、层；frame-picker.ts）、素材交接的路径和版本（frame-media.ts）、它的本地缓存（frame-cache.ts）、时间线（运行时的片段排成轨道 timeline-message.ts，取代码位置和文件长度 use-frame-tracks.ts）、工程目录当作 public 的那份工程信息（frame-project.ts）、查看文件（frame-viewer.tsx）、出错
  src/lib/host.ts    和工作台的消息往来用 `@dfs/ui/lib/host`，这里只留剪辑自己的：视图参数的旁听和同一轮订阅都能领到、交给助手时带上当前位置、单独打开时的说法
  src/lib/media-site.ts  文件信息、波形、缩略图、文件列表的接口按引擎拼（Remotion 的 api/，HyperFrames 的 api/hyperframes/<目录>/）
  src/lib/app-url.ts  插件前缀下的地址；工作台给的归属（地址里的 ?owner=，载入时读一次），按它记播放位置
  src/lib/limit.ts   同时最多跑几个请求（时间线取文件长度用）
  src/lib/context-menu.ts  右键菜单的规矩：浏览器自己的菜单什么时候出（blockBrowserMenus、keepsBrowserMenu，按事件所在的文档判断，预览的 iframe 里也能用）、灰掉原因的提示放哪；菜单键、长按、挪开距离用 `@dfs/ui/lib/context-menu`
  src/lib/clipboard.ts  复制路径和结果的提示条（复制本身用 `@dfs/ui/lib/clipboard`）
  src/index.css      先引 `@dfs/ui/theme.css`（coss 的主题、字体、base 层），再引 `editor-theme.css`
  src/editor-theme.css  剪辑自己多的变量（时间线各轨道的颜色 `--track-*`、画面上选择框的选中色 `--selection`、进度条上用到的几段 `--used-range`），用 coss 的调色板定，亮暗两套；滚动条；按视图布局（`<html>` 的 `data-layout`）认的 `sm`、`max-sm` 变体
  src/components/    用 coss 组件拼的几个小件：语气对徽标和字色（tone.tsx）、带提示的按钮（hint.tsx，按钮禁用时套一层 span 接悬停）、选择框（compact-select.tsx）、分段控件接单选（segmented-choice.tsx）、面板里一块一层边框的分区（section-frame.tsx，coss 的 Frame 改成不套卡片）、视频的进度条（media-bar.tsx，细轨道、用到的段、线加圆点的播放头，查看文件和单独预览共用；素材插件的播放控件照它的样子另写一份）、整块的空和载入中（area-empty.tsx，中心在 40%；载入中过 300ms 还没好才画，lib/loading-delay.ts）、整块的出错（area-failure.tsx，连不上、打不开时照空状态的样子，带"再试一次"）、原因下面的"详情"（failure-detail.tsx）、只在 / 后面折行的路径（path-text.tsx，拆段和把前后的字连上在 lib/path-pieces.ts）、右键菜单的弹出和开关（page-menu.tsx：`data-page-menu` 标出有菜单的东西，右键、菜单键、长按、关）和菜单的标题、一行（menu-parts.tsx）
vite.config.ts       root 是 web/，打包输出到 dist/；react、react-dom、remotion、@remotion/player 只用 editor 的一份
tsconfig.sw.json     web/sw/ 用 WebWorker 的类型单独检查
vitest.config.ts     收 server/、scripts/、web/src/ 和 web/sw/ 下的 *.test.ts
```

工作台默认使用 `dist/` 的固定界面。Remotion 预览使用 `dist/remotion/` 的界面，由工程的 Vite 解析共用依赖、编译工程源码并推送热更新。工作台设置 `DFS_CONSOLE_DEV=1` 或单独运行开发命令时，Vite 也编译插件界面源码。压缩版（`compressed/<档>/`）、ffprobe 结果、素材文件的哈希（`asset-hashes.json`）、波形、缩略图、截帧的打包结果和截帧进程的临时目录（`frames/`）、助手截帧时的临时目录（`grab/`）、出片的临时目录（`renders/`）和 webpack 缓存（`render-webpack/`）、Vite 的依赖预构建（`vite/`，每个工程一份，不用插件自己的 `node_modules/.vite`，见 `docs/specs/editor.md` 的"加载工程代码"）缓存在 `~/.dfs-console/cache/editor/<工程目录的哈希>/`（工作台启动时用 `DFS_PLUGIN_CACHE_DIR` 告诉插件；单独运行时按 `DFS_CONSOLE_HOME` 找，`decisions/0030`），随时可删。出片记录是插件自己的数据，不能删，放在 `~/.dfs-console/data/editor/<工程目录的哈希>/`（`DFS_PLUGIN_DATA_DIR`，规则同上；以前存的审片数据留在那里，不读不删）。出片数据和缓存遇到同路径换项目时按项目 ID 分开，见 `docs/specs/editor.md` 的"进程"。启动时终端会打印这两个目录。

## 写法约定

- 代码零注释，含义靠命名；要说明的约束写进本文件或 `docs/`。注释检查是仓库根的 `scripts/check-comments.ts`（`*.gen.ts` 除外），`node ../../scripts/check-comments.ts . --fix` 批量删除
- `biome-ignore` 也是注释，会被拦下，只能改代码满足 Biome 规则；Biome 配置在仓库根的 `biome.json`
- 颜色只用主题变量（`@dfs/ui/theme.css` 和 `web/src/editor-theme.css`），亮色和暗色都要成立；表示视频画面的区域可以用固定颜色。剪辑要多的颜色加在 `editor-theme.css`，和包里同名的变量不改名
- 界面文字用中文，标识符用英文，对照见 `docs/glossary.md`
- 界面组件用 coss ui（`docs/decisions/0037`、`0059`）：coss 有的一律用 `@dfs/ui/components/ui/` 里的，不自己写；主题、语言、事件流、弹框告诉工作台、全屏和全屏按钮、拖文件的保护、剪贴板、路径的拆段、载入的延迟这些通用件也从 `@dfs/ui` 引用（`packages/ui/AGENTS.md`），不另写一份；要改就改包。组合组件用 `render` 属性（coss 的 Button 用 `useRender`，渲染成链接不用加别的）。coss 的 Input、Textarea 的 `className` 给的是外面那层，里面输入框的样式用 `size` 或 `*:` 写
- coss 组件的大小（手机尺寸更高、字更大）看 `<html>` 的 `data-layout`：嵌在工作台里时 `@dfs/ui/lib/host` 按工作台给的视图布局写它（没收到时 `desktop`），单独打开时不写、按视口 768px 分（和工作台的手机布局一样）；`sm`、`max-sm` 两个变体在 `editor-theme.css` 里改成认它，不要用 Tailwind 原来的视口断点写尺寸。剪辑自己的排布按容器查询和 `editor/layout.ts` 的宽度，不看布局
- 按钮、开关的说明用 `components/hint.tsx` 的 Hint，不写 `title`：coss 的按钮禁用后 `pointer-events: none`，`title` 和直接套的 Tooltip 都看不到；Hint 遇到禁用的子元素会套一层 span 接悬停，提示里写为什么不能点
- 右键菜单一律用 `components/page-menu.tsx`（给东西加 `menuTarget(...)`，菜单项用 `menu-parts.tsx` 的 MenuRow），时间线的素材块除外（`use-clip-menu.ts` 在滚动层上听）；浏览器自己的菜单什么时候出只在 `lib/context-menu.ts` 判断，不要在别处 `preventDefault` 掉 `contextmenu` 或另写一套
- 开关类的按钮（看原片、选择、循环、交给助手的操作）用 Toggle 的 `pressed`/`onPressedChange`，不用 `aria-pressed` 自己画按下的样子
- 主题存储的 key `dfs-theme` 在 `@dfs/ui` 的 `components/theme-provider.tsx` 和 `web/index.html` 的防闪烁脚本里各写一次，改名两处一起改
- `remotion`、`@remotion/player` 固定成 `packages/contracts` 的 `REMOTION_VERSION`（4.0.537），新建的工程也锁这个版本；升级时两处一起改，`server/versions.test.ts` 核对；`zod` 是 `@modelcontextprotocol/sdk` 要的，我们自己的代码只在测试里用
- 不引用工作台或别的插件的代码，共用的约定放 `packages/contracts`
- `Internals.*`、`PlayerInternals.*` 只在 `web/src/remotion/internals.ts` 里用，升级 Remotion 时只核对这一处
- React 的非公开结构（DOM 上的 `__reactFiber$`、根容器上的 `__reactContainer$`、fiber 的 `tag`、`key`、`type`（找 Context 的提供者）、`memoizedProps`、`return`、`child`、`_debugOwner`，根 fiber 的 `stateNode.current`）只在 `web/src/pick/fiber.ts` 里用，例外是量化检查的检查脚本 `server/frames/probe.ts`（在 Remotion 渲染的页面里找 `<Sequence>` 提供的范围，只读 `__reactContainer$`、`memoizedProps`、`child`、`sibling`、`return`），升级 React 时核对这两处；`_debugOwner` 只有开发版 React 有。DOM 上取到的 fiber 可能是旧的那一份，要整棵当前的树时从根的 `stateNode.current` 往下走
- 工程代码对 `react/jsx-dev-runtime` 的引用由 `web/src/pick/source-plugin.ts` 换成 `web/src/pick/jsx-dev-runtime.ts`（只记位置，元素原样返回）；剪辑插件自己的代码和 `node_modules` 不换。这个 Vite 插件要排在 `@vitejs/plugin-react` 前面
- 页面里的地址（`/api`、`/static`、`remotion_staticBase`、`@fs` 入口）都用 `appUrl()` 从页面的挂载前缀拼，不写死 `/`；服务端按 Vite 的 `base` 去掉前缀再分路由。例外只有单独预览、查看文件放素材库的压缩版和原片：用 contracts 的 `pluginBase(null, 'assets')` 拼工作台上素材插件的地址，只在嵌在工作台里时用
- 鉴权只在 `@dfs/plugin-server/auth`，新的凭据方式加在那里，各插件一起变
- 嵌在工作台里时主题跟工作台的消息走（`packages/contracts` 的 `HostMessage`），不显示自己的主题切换；消息只收 `window.parent` 发来、同源的
- Vite 自带的报错层关掉，编译错误由 `vite:error` 收进自己的报错层；每次热更新后重新请求出错的模块，成功才去掉那一条
- public 的文件换了：换过的文件经 `window.remotion_staticFiles` 换成带 `?v=` 的地址再重挂 Player（同一页里浏览器不会为同一个地址重新取图片和视频）。模块顶层就算好的 `staticFile` 地址换不过来
- 类型检查只跑工程自己的 `node_modules/.bin/tsc --noEmit --pretty false`，不写文件；工程的 tsconfig 开了 `incremental` 会写 tsbuildinfo，要另想办法
- 读合成列表的那棵不显示的 `<Root/>` 不跟着页面重渲染（`CompositionRegistry` 是 `memo`）：`defaultProps={{…}}` 这样的内联字面量每渲染一次是新对象，合成列表就跟着变，页面再渲染又带出新对象，会一直循环。代码改了由 Fast Refresh 更新它
- 查看文件（`src/viewer/`，`docs/specs/editor.md` 的"查看文件"）和剪辑是同一个 Vite 应用的两个页面，按地址分（`App.tsx`）；用到的几处先问同一个对话里的剪辑和别的查看文件要扫描结果（`shared-scan.ts` 的 BroadcastChannel，只传扫描结果，不传帧和选中），没人答才自己载入工程代码、用时间线同一套扫描算。不显示时（`lib/host.ts` 的 `useHostVisible`）停下播放，扫描用 `useTimelineItems` 的 `active` 推迟，还没载入工程代码的等显示了再载入
- 页面不包 `StrictMode`：工程代码跑在 Player 里，StrictMode 会让它的副作用跑两遍（如 `<Img>` 的 decode 被打断），和真实渲染不一样
- 浏览器对同一主机最多 6 个 HTTP/1.1 连接（整个浏览器共用，别的标签页也算，经工作台时和工作台共用），WebSocket 不占：事件流走 WebSocket，在 `pagehide` 时关、没人订阅时关，不要为别的事开 SSE、长轮询这类常驻的 HTTP 请求；`/static` 对不写结尾的 Range 只回一段且不让缓存（`server/static.ts`），不要改回整段返回，否则在播的素材会一直占着连接
- 派生数据（压缩版、ffprobe 结果、波形、缩略图、出片的临时文件）只写缓存目录，出片记录只写数据目录，都不写进视频工程；装依赖只在用户点"安装依赖"后做。写进视频工程的只有素材清单、按它拉的文件和 `.gitignore` 里剪辑管的那一段、出片的成片
- 出片只经 `server/renders/manager.ts`：出片进程用 `detached` 起、自成进程组，不能挂在剪辑的进程组下（工作台停剪辑时会结束整组）；结束出片要按 `/proc` 找整棵进程树，只结束自己起的那棵；进度只认 `runner.ts` 写的进度文件，HyperFrames 的进度只认它的 `@hf-progress` 行，不解析人看的日志；起 HyperFrames 一律带 `engine-args.ts` 的 `HYPERFRAMES_ENV`（关掉上报和自己更新；`HYPERFRAMES_RENDER_DETACHED=1` 让它不因剪辑重启而自己停下）；Remotion 出片和截帧一样只用工程自己的 `@remotion/bundler`、`@remotion/renderer`，webpack 缓存改到缓存目录；出片的临时文件（含 `TMPDIR`）只放缓存目录
- `server/renders/runner.ts` 和截帧进程一样由 Node 自己去掉类型直接跑：只用 Node 内置模块、共用约定、文案、同目录的 `job.ts`、`engine-args.ts` 和 `server/remotion-bundle.ts`、`server/remotion-loopback.ts`、`server/hyperframes-process.ts`、`server/web/` 和它引用的文件，写法只用能直接擦掉的类型
- 拉素材只经 `server/pull.ts`：先建临时文件再改名，不打开已有的文件写，不用硬链接、软链接（会和素材库共用原文件），工程里的改动绝不能改到素材库里的原文件；调素材插件只经 `server/host-client.ts`，不读它的库和存储目录（本机路径由它的接口给）
- 设置的声明只写在 `manifest.json`，代码里不另写默认值；加一项设置要同时改 `shared/api.ts` 的 `EditorSettings` 和 `server/settings.ts` 的转换，`server/settings.test.ts` 核对两边对得上
- 转 WOFF2 的子进程（`server/compression/woff2-worker.ts`）和截帧进程一样由 Node 直接跑，不经 tsx：只用 Node 内置模块和 `wawoff2`，写法只用能直接擦掉的类型
- 从别的机器来的请求只按 `X-Forwarded-Host`（工作台转发时带上）认，判断只在 `@dfs/plugin-server/routing` 的 `isRemoteRequest`；页面按自己的主机名认（`web/src/editor/compression.ts`）
- 截帧不用剪辑插件自己的 Remotion：`@remotion/bundler`、`@remotion/renderer` 只在截帧进程里从工程的 `node_modules` 解析。截帧进程（`server/frames/worker.ts`）由 Node 自己去掉类型直接跑，不经 tsx：只用 Node 内置模块、共用约定、文案、同目录的文件和 `server/remotion-bundle.ts`、`server/remotion-loopback.ts`，写法只用能直接擦掉的类型（`erasableSyntaxOnly`）
- webpack 的缓存目录由截帧进程里的插件改到缓存目录，不能去掉，否则会写进工程的 `node_modules/.cache`
- 时间线的轨道来自 Player 报上来的 Sequence 和媒体：看得见的 Player 外面套 `TimelineSequenceObserverContext` 收当前挂着的；全片扫描用一个不挂进文档的 React 根，里面是 `<Thumbnail>`，在空闲时逐帧 `flushSync` 渲染再读登记表。扫描时媒体经 Remotion 的预载上下文换成内存里的静音 WAV 和 1 像素 GIF，不去下载真的视频和声音。片段的起止按扫描时实际挂着的取样帧算，不直接用登记的范围（没包 Sequence 的 `<Img>` 登记成整片）
- 时间线播放时不整条重渲染：播放头直接改样式，每条轨道各自订阅当前帧，片段 `memo`；横向窗口按四分之一屏取整，滚动不到就不重渲染
- 同一个地址（`/static/` 的路径加 `?v=`）在服务运行期间字节不变：做好的压缩版只给 `v` 不小于推出它那次 `public` 事件版本号的本机请求（`server/compression/manager.ts` 的 `publishedAt`），不能让它直接在原来的地址上生效；Service Worker 和下载只认和记下的 `v` 完全一样的请求（`shared/local-cache.ts` 的 `servesVersion`）；Service Worker 对 `static/` 一律回自己造的响应，走网络的也包一层（`web/sw/serve.ts` 的 `ownResponse`），否则同一个媒体地址的段来源不一致，Chrome 报错
- HyperFrames 的点选只经守卫（`server/frame-pick-guard.ts`，同素材交接的写法）：外层不读框里的 DOM，框里回的是数据，逐项核对再用（`web/src/hyperframes/frame-pick.ts`）；不用 HyperFrames 运行时的编辑通道（要把页面标成 Studio 预览，会改它别的行为）
- HyperFrames 的本地缓存不经 Service Worker：外层页面读 IndexedDB、把 `Blob` 交给框里的守卫（`server/frame-media-guard.ts`，字符串拼进守卫，改它只能用框里有的 API，不能引用别的代码）；守卫换地址时 `getAttribute`、`src`、`currentSrc` 要照样给工程里的地址，运行时靠它们认素材
- 本地缓存（`docs/specs/editor.md` 的"本地缓存"）：`web/sw/` 只能引用 `shared/` 和 `@dfs/contracts/local-cache`，不引用 `web/src`；页面和 Service Worker 共用的东西放 `shared/local-cache.ts`。下载一次一个、低优先级，不开常驻的请求；不存带 `X-Editor-Compressed: pending` 或 `borrowed` 的响应，借用版不进队列。键不带 `v`，打开时和收到 `public` 事件时向服务端核对 ETag，不能收到事件就删
- 时间线上每一块的代码位置由 `web/src/pick/registrations.ts` 在扫描每取一帧时走一遍 fiber、把有位置的 JSX 对到登记上（`docs/specs/editor.md` 的"时间线"）；不用 Remotion 的 `_remotionInternalStack`，它在 Player 里不可靠
- 时间线只向服务端要它看得见的那部分：缩略图按缩放取间隔、16 张一页，只请求视野里的页；文件不在或抽不出来时接口回 204，不让页面报错

## 截图检查

先 `pnpm dev --repo <视频工程目录>`，用终端打印的带令牌地址，再用无头 Chrome 截图并输出控制台日志。令牌换成 Cookie 后同一个配置目录里接着访问不用再带令牌。URL 加 `theme=dark` 切暗色；它会写进 localStorage，同一个配置目录里接着截亮色要显式加 `theme=light`：

```bash
profile="$(mktemp -d)"
google-chrome --headless=new --window-size=1440,900 --virtual-time-budget=4000 \
  --user-data-dir="$profile" --enable-logging=stderr --v=0 \
  --screenshot=/tmp/editor-dark.png "http://127.0.0.1:9011/?token=<令牌>&theme=dark" 2>&1 | grep CONSOLE
rm -rf "$profile"
```

每个配置目录约 200MB，不删会占满 `/tmp`，用完一定删。

要交互时用 `--remote-debugging-port` 启动无头 Chrome，通过 DevTools 协议操作、等待、再截图，结束时按 PID 关掉 Chrome 再删配置目录。后台跑 `pnpm dev` 时用 `setsid pnpm dev &` 让它自成进程组，记下 PID，用 `kill -- -<PID>` 停掉整组。不要用 `pkill -f`，它会匹配到执行它的 shell 自己，后面的删除就不跑了。

## 测试环境的坑

在私有 `HOME`、私有 dbus 的临时环境里测 HyperFrames 的找镜头和量化检查时，起插件前 `unset DBUS_SESSION_BUS_ADDRESS`（或指回 `/run/user/<uid>/bus`）：无头浏览器继承了没有桌面服务的总线，打开 http 页面要等总线超时，会报"页面没打开"（`docs/specs/editor.md` 的"量化检查"）。

## 发布版

打包变量 `__DFS_RELEASE__`（`shared/edition.ts` 的 `REMOTION_ENGINE`）关掉 Remotion（`decisions/0057`）：服务端不加载 `remotion-instance`，Remotion 的项目在剪辑里写明打不开（`NO_REMOTION_PROJECT`），指定工程时不列 Remotion 的。桌面程序打包时把服务端编成 `dist-server/`（`desktop/scripts/bundle-plugin.ts`），发布版的依赖里去掉 Remotion 的包。只在一种构建成立的测试用 `it.runIf(REMOTION_ENGINE)` 标出来
