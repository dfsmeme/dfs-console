# assets

素材插件：素材库（录屏、录音、实拍、图片、成片）的上传、找、看、下载、删除和整批导入，给助手找素材的工具。全局插件，不跟着项目。业务见根目录 `docs/business-architecture.md`，接入方式见 `docs/architecture.md`，设计见 `docs/specs/assets.md`。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `pnpm dev [--storage <存储目录>]` | 单独启动服务，只监听本机，默认端口 4720，`--port` 或 `PORT` 改端口，`--base` 改路径前缀。终端打印带令牌的地址，要用它打开。改 `server/` 自动重启（令牌会换），改 `web/` 热更新 |
| `pnpm lint` | Biome 检查加注释检查 |
| `pnpm typecheck` | 检查 server 和 web 的类型 |
| `pnpm build` | 类型检查后用 Vite 打包 web，产物供工作台日常打开插件使用 |
| `pnpm test` | 跑 `server/`、`web/src/` 下的 vitest 测试；派生文件和导入的测试用 ffmpeg 现做几秒的小视频、录音、图片。`runFfmpeg` 把 ffmpeg 降到 nice 10，机器忙时每次慢几倍；只看产出文件的测试传 `plainFfmpeg` 按正常优先级跑，素材在 `beforeAll` 里做一份共用 |

由工作台启动时按 `manifest.json`：`tsx server/main.ts --port … --base /plugins/assets/`，环境变量 `DFS_PLUGIN_TOKEN` 给令牌（只认请求头 `x-dfs-plugin-token`，读完从环境变量里删掉）、`DFS_PLUGIN_STORAGE` 给存储配置、`DFS_PLUGIN_HOST_URL` 给工作台的地址（取项目名字）、`DFS_PLUGIN_DATA_DIR`、`DFS_PLUGIN_CACHE_DIR`、`DFS_PLUGIN_SETTINGS`。单独运行时数据、缓存按 `DFS_CONSOLE_HOME` 找，存储默认 `${DFS_CONSOLE_HOME:-~/.dfs-console}/storage`；试用时三样都指到临时目录。

## 目录

```
manifest.json        给工作台的清单：全局、侧栏里有一项且整页打开（`sidebar: "page"`）、要用存储、给助手的工具、压缩版的两项设置、给助手的流程和目录
agent/find.md        给助手的流程和目录：先查再答、怎么找一段
server/main.ts       Node HTTP 服务：先过鉴权，按 --base 去掉前缀；上传的 PATCH 和文件（原文件、压缩版、缩略图）自己处理，其余 /api 交给 Hono，/mcp 给助手，页面默认读 dist/，开发模式交给 Vite
server/raw-routes.ts 上传的 PATCH 和远程素材预览文件的地址：解开 ID、解不开的回 400
server/plugin.ts     插件的 ID 和名字（名字在 copy/plugin.ts），鉴权的 Cookie 名和拒绝的说明用；鉴权、路径、事件流、启动、给助手的语言在 `@dfs/plugin-server`
server/config.ts     数据、缓存目录，工作台地址，存储配置（工作台给的或单独运行时的默认）
server/storage.ts    存储的闸门：当前目录、写存储都经它；换目录时打断能打断的写、等别的写完再回、不开始新的写
server/db.ts         自己的库和表（assets、asset_locations、linked_sources、source_projects、asset_projects、asset_refs、asset_favorites、collections、collection_items、uploads、file_hashes）
server/library.ts    素材的增删改查：按来源、目录、项目（关联、带入、使用）、种类、名字筛，按名字（自然排序）、添加时间、大小排，项目的计数；工程的引用（整份换、按项目去掉）
server/catalog.ts    给页面和工具的素材：加上项目名字、派生状态、能不能直接放；改名字和种类、删除（被用着不能删）；给剪辑的摘要、登记引用、内容和本机路径
server/ingest.ts     存储里一个刚收齐的文件进素材库：内容重复就补记位置和项目，否则改名进 files/、ffprobe、猜种类、入库
server/uploads.ts    续传：按指纹找没传完的会话、按位置追加、收齐后算哈希收尾、放弃、清掉太久没动的
server/open-file.ts  打开要收的本机文件：工程里的路径怎么认、哪些拒绝，从打开的那个读、看拷的时候变没变
server/take-file.ts  收一个本机文件：边拷边算哈希进存储、等存储换完、断了删掉半截，清一小时没写过的半截；导入、成片、收工程里的文件都用它
server/known-files.ts 认出已经在库里的文件：大小、硬链接、记着的内容哈希
server/collector.ts  收工程里的文件：后台任务、进度、停止、菜单里的状态、拒绝的原因
server/file-actions.ts 文件窗口的"加入素材库"：菜单里的状态、提示条的字
server/save-tool.ts  save_to_library 的说明、参数和回话
server/importer.ts   整批导入和来源任务共用的目录扫描、跳过规则和进度
server/source-index.ts 原位置只读索引、目录监听、复查和重定位
server/originals.ts  原件读取、按需探测、独立副本落盘和校验
server/offline.ts    按项目准备素材和按需加入，复用 uploads 续传。offline-index.ts 核对项目和版本，offline-cache.ts 核实可回收的下载副本
server/remote-assets.ts  按授权项目读目录、缩略图、预览与原件分块，保留最后获准的列表
server/sources.ts    来源操作、项目关联、转托管和移除预检
server/renders.ts    成片：收剪辑交来的本机文件、种类记成片、记哪个项目第几轮（asset_renders）
server/probe.ts      ffprobe 的读法、扩展名和 MIME、媒体类别、按文件猜种类、浏览器能不能直接放原片
server/derive.ts     派生文件：缩略图、波形、压缩版（ffmpeg 参数、两条队列、进度、按设置换文件名、失败和重试）
server/frames.ts     看素材的画面：从压缩版（没做好用原片）取某一时刻的一帧，存着、超过上限删最早的
server/files.ts      发文件：Range、ETag、下载的文件名、sandbox
server/browse.ts     工作台目录预扫：列出候选文件、大小和跳过原因
server/projects.ts   从工作台的 /host/projects 取项目名字，缓存；拿到列表时去掉已经不在列表里的项目的引用
server/items.ts      登记"这个项目"里的素材：查找的条目、现在的名字、交接卡片
server/uses.ts       经工作台问哪些项目的分镜、镜头在用，算"未使用"也从它的答案来
server/project-delete.ts 删除工程时：列出、删掉只给这个项目用的素材和没传完的上传，别的工程在用的留着并写明被谁用着，去掉这个项目的引用和来历；原文件删不掉的留着记录，下次接着删
server/host-client.ts 凭插件令牌经工作台调别的插件（加入项目、问工程放素材的地方，都转给剪辑）
server/mcp.ts        给助手的工具（MCP，只在由工作台启动时开）：find_assets、get_asset、look_at_asset、transcribe_asset、cut_voiceover、save_to_library
server/transcribe.ts 转写：按内容哈希存结果、同一个素材同时只转一次、一次转一个，每次起一个子进程跑 transcribe-worker.ts（ffmpeg 解成 16 kHz 单声道，silero VAD 切段，SenseVoice-Small 识别，经 sherpa-onnx-node）
server/transcribe-model.ts 识别模型：第一次用时下载到 cache/assets/models/，校验大小和 sha256、解压，失败的原因和怎么重试
server/transcript.ts 转写的句子：按标点切句、句子起止、逐字起点；子进程的消息格式
server/transcribe-tool.ts transcribe_asset 的说明、参数、进度和分页的回话
server/voice-cut.ts  口播精剪：按给的几段逐样本接成一段新录音，段在原录音和新录音里的起止按素材 ID 存着
server/voice-cut-tool.ts cut_voiceover 的说明、参数和回话
server/sherpa-onnx-node.d.ts sherpa-onnx-node 用到的那几样的类型（包里没带）
server/settings.ts   设置：读清单里的声明，按 DFS_PLUGIN_SETTINGS 或工作台推来的值取值
server/testing.ts    测试用的工具：临时目录、假的 ffprobe、现做小媒体文件、不降优先级的 ffmpeg
shared/api.ts        server 和 web 共用的接口类型
shared/bytes.ts      字节数的写法，server 和 web 共用
shared/asset-sort.ts 列表的排序（名字、添加时间、大小，正序倒序）和它在地址里的写法，server 和 web 共用
shared/source-plan.ts 转托管、移除来源能不能确认和不能的原因，server 和 web 共用
shared/project-text.ts 写到项目时没有名字的写法（已移除的项目、某个项目），server 和 web 共用
web/                 Vite + React 页面，@ 指向 web/src
  src/library/       素材库：列表（library.tsx，外壳用 `@dfs/ui` 的 library-frame，读列表和详情在 use-assets.ts，整块的空和出错在 area-states.tsx，拖进来在 use-file-drop.ts）、位置一条和来源状态（location-bar.tsx）、文件夹一排（folder-strip.tsx，层级在 folder-view.ts）、左栏（asset-nav.tsx）和来源树（source-tree.tsx）、收藏和合集（`@dfs/ui` 的 use-organize）、一次删几个（delete-assets-dialog.tsx，分成几份在 delete-plan.ts）、搜、项目的下拉、种类的筛（filters.tsx，种类那一排放不放得下在 kind-row.ts）、挑素材（asset-picker.tsx：地址带 pick=1 时整页只画它，给别的插件嵌在弹框里用）、显示方式和排序的控件（view-options.tsx）、按种类分段（asset-groups.ts，段标题和卡片墙在 asset-sections.tsx）、列表视图（asset-table.tsx，按宽度留哪几列在 table-columns.ts）、卡片（asset-card.tsx，几列多高和方向键在 card-grid.ts，缩略图铺满还是放全在 thumb-fit.ts，长名字留住结尾在 kept-tail.ts）、列数变了时留住位置（scroll-anchor.ts）、滚到选中的和焦点（use-list-focus.ts）、详情（asset-detail.tsx）、哪些分镜和镜头在用（asset-uses.tsx，分项目和收起在 use-groups.ts）、视频和音频的播放控件（media-player.tsx，时间、按键和循环一段在 player-time.ts）、上传进度和没传完的（upload-panel.tsx）、添加和关联项目（add-assets.tsx，和工作台共用 `@dfs/ui` 的 asset-scan、source-selection）、准备离线使用和管理副本（offline.tsx）、原位置和转托管（source-actions.tsx）、导入进度（import-dialog.tsx，命令面板的部件在 palette.tsx，进度和结果的文字、打开时先看什么在 import-result.ts）、临时选用时的项目条和标记（project-bar.tsx，本项目的清单和谁在用在 use-project-assets.ts）、加入项目时改位置（add-to-project-dialog.tsx：放在哪、路径、同名时替换还是另存、整个文件夹一起加；结果、默认路径、标记在 add-to-project.ts）、交给助手的交接卡片（hand-off.ts）、卡片的右键菜单（asset-menu.tsx，卡片上改名先选中的那段在 name-stem.ts）
  src/lib/pick-session.ts 挑素材：打开它的插件说的开关、哪次打开时开始的上传传完要交回、交回和取消的消息
  src/lib/upload-client.ts 交给工作台的上传队列，设备文件选择和拖放共用 @dfs/ui 的 pick-files、upload-handles
  src/lib/view-state.ts 地址里的来源和目录、看哪一部分、项目、种类、搜索和选中的素材，播一段的 from、to（只用一次）；整页打开（有页头）还是在工作面板里（`opensAsPage`）
  src/lib/view-prefs.ts 每个浏览器记住的显示方式、排序、分组和收起的段（localStorage，整页和工作面板共用）
  src/lib/browse-path.ts 本机路径的显示
  src/lib/api.ts     接口和事件流
  src/lib/library-feed.ts 列表、详情和事件流按版本衔接：回复包含了事件就不重读，探测结果只更新一个素材
  src/lib/request.ts 发请求：连不上、回的不是 JSON 时照出错说明的写法给出中文的原因
  src/lib/host.ts    嵌在工作台里时收工作台发来的主题、视图布局（布局记在 <html data-layout>）和显示没显示（`useHostVisible`），发 ui/create-project 请求新建项目、ui/open-view 跳到工程的剪辑、ui/compose 把素材交给助手，弹框开着时告诉工作台、收工作台转来的关弹框（`useHostModal`）
  src/components/    种类的小标、波形、路径前面换成 ~（path-text.tsx，包一层 `@dfs/ui` 的 PathText）
vite.config.ts       root 是 web/，打包输出到 dist/
```

## 写法约定

- 代码零注释，含义靠命名；注释检查是仓库根的 `scripts/check-comments.ts`，`biome-ignore` 也是注释
- 颜色只用主题变量（`web/src/index.css`），亮色和暗色都要成立；盖在画面上的时长、进度小标可以用固定的黑底白字
- 界面组件和通用小件（coss 组件、右键菜单、主题、语言、事件流、弹框告诉工作台、全屏、路径、出错说明、载入中）从 `@dfs/ui` 引用（`packages/ui/AGENTS.md`），插件里不另写一份；要改就改包
- `index.css` 先引 `@dfs/ui/theme.css`（coss 的主题、字体、base 层）和 `@dfs/ui/plugin-layout.css`（`sm`、`max-sm` 认视图布局），后面是素材自己的：`wide` 断点，一段 `@theme inline` 加 `:root`、`.dark` 放六种素材的颜色 `--kind-*`
- 断点：`sm:`、`max-sm:` 认视图布局（嵌在工作台里时看 `<html data-layout>`，由 `lib/host.ts` 按工作台的消息设；单独打开时没有这个属性，看窗口宽度，在 768px 换），coss 组件的尺寸靠它们；素材自己按实际宽度的排列用 `wide:`（≥ 640px），不用 `sm:`
- coss ui 有的组件（按钮、输入框、选择框、分段控件、单选组、切换、滑块、弹框、确认弹框、命令面板、按键、侧滑、卡片、徽标、空状态、骨架、进度、提示条、警示、表单字段、滚动区、表格、提示、菜单）一律用 `@dfs/ui/components/ui/` 里的，不自己写；缩略图墙、波形、拖文件的遮罩这类它没有的，用主题变量和这些组件拼
- 界面文字用中文，标识符用英文，对照见 `docs/glossary.md`；素材种类的中文名用 `@dfs/contracts` 的 `ASSET_KIND_LABELS`，不另写
- 不引用工作台或别的插件的代码，共用的约定放 `packages/contracts`（素材的格式和接口路径在 `assets.ts`）；不写视频工程里的任何文件，工程的素材清单和拉下来的文件归剪辑（`docs/specs/assets.md` 的"工程的引用"）
- 只给别的插件的接口（登记引用、给本机路径）认工作台加的 `x-dfs-caller-plugin`，浏览器经转发来的没有它
- 写存储（存储目录下的任何文件）一律经 `server/storage.ts` 的闸门；库里只记相对存储前缀的键，不记绝对路径
- 接口回 200 加 `ok: false` 表示冲突或值不对，素材不在时回 `{asset: null}`，文件不在时缩略图和压缩版回 204：浏览器会把非 2xx 记成控制台错误
- 推给页面的事件一律走 WebSocket，不开常驻的 HTTP 请求；不写结尾的 Range 只回一段（`server/files.ts`），不要改回整段
- 派生文件只写缓存目录；删素材时一起删
- 设置的声明只写在 `manifest.json`；加一项要同时改 `shared/api.ts` 的 `AssetsSettings` 和 `server/settings.ts` 的转换
- 主题存储的 key `dfs-theme` 在 `@dfs/ui` 的 `components/theme-provider.tsx` 和 `web/index.html` 的防闪烁脚本里各写一次，改名两处一起改

## 截图检查

由工作台启动来看（插件页在 `/g/assets` 和 `/p/<项目>/assets`），截图方法见 `console/AGENTS.md`：工作台的 `DFS_CONSOLE_HOME`、`TMPDIR` 都用 `mktemp -d /tmp/xxx.XXXX` 这样的短路径，存储目录在设置页换到临时目录。视图在 iframe 里，经 DevTools 协议操作时从 `document.querySelector('iframe').contentDocument` 找元素，上传用 `DOM.setFileInputFiles` 给 `[data-upload-input]`（传文件夹是 `[data-upload-folder-input]`，`files` 给一个目录的路径，文件带着 `webkitRelativePath`）。
