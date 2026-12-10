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
server/auth.ts       鉴权（同剪辑）：单独运行时令牌换 Cookie、写请求查 Origin；工作台启动时只认插件令牌；WebSocket 升级同样
server/routing.ts    去掉前缀、分路径、Vite 允许读的目录
server/config.ts     数据、缓存目录，工作台地址，存储配置（工作台给的或单独运行时的默认）
server/storage.ts    存储的闸门：当前目录、写存储都经它；换目录时打断能打断的写、等别的写完再回、不开始新的写
server/db.ts         自己的库和表（assets、asset_projects、asset_refs、uploads）
server/library.ts    素材的增删改查：按项目（传的、带进来的、用着的）、种类、名字筛，按名字（自然排序）、添加时间、大小排，项目的计数；工程的引用（整份换、按项目去掉）
server/catalog.ts    给页面和工具的素材：加上项目名字、派生状态、能不能直接放；改名字和种类、删除（被用着不能删）；给剪辑的摘要、登记引用、内容和本机路径
server/ingest.ts     存储里一个刚收齐的文件进素材库：内容重复就补记项目，否则改名进 files/、ffprobe、猜种类、入库
server/uploads.ts    续传：按指纹找没传完的会话、按位置追加、收齐后算哈希收尾、放弃、清掉太久没动的
server/importer.ts   整批导入：扫目录和跳过的规则、边拷边算哈希、等存储换完、进度
server/renders.ts    成片：剪辑交来的本机文件边拷边算哈希进存储、种类记成片、记哪个项目第几轮（asset_renders）
server/probe.ts      ffprobe 的读法、扩展名和 MIME、媒体类别、按文件猜种类、浏览器能不能直接放原片
server/derive.ts     派生文件：缩略图、波形、压缩版（ffmpeg 参数、两条队列、进度、按设置换文件名、失败和重试）
server/frames.ts     看素材的画面：从压缩版（没做好用原片）取某一时刻的一帧，存着、超过上限删最早的
server/files.ts      发文件：Range、ETag、下载的文件名、sandbox
server/browse.ts     导入时浏览本机目录：只列子目录，数媒体文件
server/projects.ts   从工作台的 /host/projects 取项目名字，缓存；拿到列表时去掉已经不在列表里的项目的引用
server/project-delete.ts 删除工程时：列出、删掉只给这个项目用的素材和没传完的上传，别的工程在用的留着并写明被谁用着，去掉这个项目的引用和来历；原文件删不掉的留着记录，下次接着删
server/host-client.ts 凭插件令牌经工作台调别的插件（加到当前工程、问工程放素材的地方，都转给剪辑）
server/mcp.ts        给助手的工具（MCP，只在由工作台启动时开）：find_assets、get_asset、look_at_asset、transcribe_asset
server/transcribe.ts 转写：按内容哈希存结果、同一个素材同时只转一次、一次转一个，每次起一个子进程跑 transcribe-worker.ts（ffmpeg 解成 16 kHz 单声道，silero VAD 切段，SenseVoice-Small 识别，经 sherpa-onnx-node）
server/transcribe-model.ts 识别模型：第一次用时下载到 cache/assets/models/，校验大小和 sha256、解压，失败的原因和怎么重试
server/transcript.ts 转写的句子：按标点切句、句子起止、逐字起点；子进程的消息格式
server/transcribe-tool.ts transcribe_asset 的说明、参数、进度和分页的回话
server/sherpa-onnx-node.d.ts sherpa-onnx-node 用到的那几样的类型（包里没带）
server/settings.ts   设置：读清单里的声明，按 DFS_PLUGIN_SETTINGS 或工作台推来的值取值
server/events.ts、event-socket.ts  事件流（/api/events）的 WebSocket：先发当前状态再推变化、心跳
server/testing.ts    测试用的工具：临时目录、假的 ffprobe、现做小媒体文件、不降优先级的 ffmpeg
shared/api.ts        server 和 web 共用的接口类型
shared/bytes.ts      字节数的写法，server 和 web 共用
shared/asset-sort.ts 列表的排序（名字、添加时间、大小，正序倒序）和它在地址里的写法，server 和 web 共用
shared/project-text.ts 写到项目时没有名字的写法（已移除的项目、某个项目），server 和 web 共用
shared/error-detail.ts 出错说明的写法：第一行是中文的原因和下一步，换行后是原始的报错（界面收进"详情"），server 和 web 共用（照工作台的写一份）
web/                 Vite + React 页面，@ 指向 web/src
  src/library/       素材库：列表（library.tsx）、搜、项目的下拉、种类的筛（filters.tsx，种类那一排放不放得下在 kind-row.ts）、挑素材（asset-picker.tsx：地址带 pick=1 时整页只画它，给别的插件嵌在弹框里用）、显示方式和排序的控件（view-options.tsx）、按种类分段（asset-groups.ts，段标题和卡片墙在 asset-sections.tsx）、列表视图（asset-table.tsx，按宽度留哪几列在 table-columns.ts）、卡片（asset-card.tsx）、详情（asset-detail.tsx）、视频和音频的播放控件（media-player.tsx，时间、按键和循环一段在 player-time.ts）、上传进度和没传完的（upload-panel.tsx）、导入目录（import-dialog.tsx，命令面板的部件在 palette.tsx，进度和结果的文字、打开时先看什么在 import-result.ts）、加到当前工程（add-to-project-card.tsx：放在哪、路径、同名时替换还是另存、整个文件夹一起加；结果、能不能点、默认路径、文件夹的几段在 add-to-project.ts）、交给助手的交接卡片（hand-off.ts）、卡片的右键菜单（asset-menu.tsx，卡片上改名先选中的那段在 name-stem.ts）
  src/lib/context-menu.ts、use-context-menu.ts 右键菜单：浏览器自己的菜单什么时候留（输入框、选中的字）、整页不出浏览器菜单（`blockNativeMenu`）、按属性认出的一样东西上右键、菜单键、长按打开和什么时候关；样子在 components/item-menu.tsx（照工作台的写一份）
  src/lib/pick-session.ts 挑素材：打开它的插件说的开关、哪次打开时开始的上传传完要交回、交回和取消的消息
  src/lib/uploads.ts 上传队列：分段大小、XHR 进度、断网重试、等存储换完、暂停和取消；每个文件带着文件夹里的路径
  src/lib/pick-files.ts 选文件夹、拖文件夹：读出每个文件在文件夹里的路径，跳过点开头的
  src/lib/view-state.ts 地址里的范围、项目、种类、搜索和选中的素材，播一段的 from、to（只用一次）；整页打开（有页头）还是在工作面板里（`opensAsPage`）
  src/lib/view-prefs.ts 每个浏览器记住的显示方式、排序、分组和收起的段（localStorage，整页和工作面板共用）
  src/lib/browse-path.ts 导入目录的输入框：路径拆分、上一级、筛子目录、Tab 补全（照工作台的写一份）
  src/lib/api.ts     接口和事件流
  src/lib/request.ts 发请求：连不上、回的不是 JSON 时照出错说明的写法给出中文的原因
  src/lib/host.ts    嵌在工作台里时收工作台发来的主题、视图布局（布局记在 <html data-layout>）和显示没显示（`useHostVisible`），发 ui/open-view 跳到工程的剪辑、ui/compose 把素材交给助手，弹框开着时告诉工作台、收工作台转来的关弹框（`useHostModal`，几个弹框叠着时的先后在 host-modal.ts）
  src/components/    种类的小标、波形、主题、只在 / 后面断行的路径（path-text.tsx，拆段在 lib/path-pieces.ts）、出错说明（error-text.tsx：显示第一行，原始的报错收在能展开的"详情"里）、整块的载入中（area-loading.tsx：过 300ms 还没好才画，lib/loading-delay.ts）；ui/ 是用 shadcn CLI 从 coss ui 拷来的组件（`pnpm exec shadcn add @coss/<名字>`，许可在 ui/LICENSE-coss）
vite.config.ts       root 是 web/，打包输出到 dist/
```

## 写法约定

- 代码零注释，含义靠命名；注释检查是仓库根的 `scripts/check-comments.ts`（`components/ui/` 除外），`biome-ignore` 也是注释
- 颜色只用主题变量（`web/src/index.css`），亮色和暗色都要成立；盖在画面上的时长、进度小标可以用固定的黑底白字
- `index.css` 前半是 coss ui 的主题（`https://coss.com/ui/r/style.json` 的 `cssVars` 和 base 层），原样照抄、不改值，和工作台、剪辑同一份；后面是素材自己的：断点（`@custom-variant` 的 `sm`、`max-sm`、`wide`、`narrow`，见下一条），一段 `@theme inline` 加 `:root`、`.dark` 放字体（Inter、Geist Mono 打包进来，中文用系统字体）和六种素材的颜色 `--kind-*`；base 层末尾让 coss 的提示条、空状态、弹框、弹出层的标题和说明只在标点处折（`docs/specs/ui.md` 的"字号"）
- 断点：`sm:`、`max-sm:` 在 `index.css` 里改成认视图布局（嵌在工作台里时看 `<html data-layout>`，由 `lib/host.ts` 按工作台的消息设；单独打开时没有这个属性，看窗口宽度，和工作台一样在 768px（`48rem`）换，不跟 coss 自带的 640），coss 组件的尺寸靠它们；素材自己按实际宽度的排列用 `wide:`（≥ 640px）、`narrow:`（< 640px），不用 `sm:`
- coss ui 有的组件（按钮、输入框、选择框、分段控件、单选组、切换、滑块、弹框、确认弹框、命令面板、按键、侧滑、卡片、徽标、空状态、骨架、进度、提示条、警示、表单字段、滚动区、表格、提示、菜单）一律用 `components/ui/` 里的，不自己写；缩略图墙、波形、拖文件的遮罩这类它没有的，用主题变量和这些组件拼
- 界面文字用中文，标识符用英文，对照见 `docs/glossary.md`；素材种类的中文名用 `@dfs/contracts` 的 `ASSET_KIND_LABELS`，不另写
- 不引用工作台或别的插件的代码，共用的约定放 `packages/contracts`（素材的格式和接口路径在 `assets.ts`）；不写视频工程里的任何文件，工程的素材清单和拉下来的文件归剪辑（`docs/specs/assets.md` 的"工程的引用"）
- 只给别的插件的接口（登记引用、给本机路径）认工作台加的 `x-dfs-caller-plugin`，浏览器经转发来的没有它
- 写存储（存储目录下的任何文件）一律经 `server/storage.ts` 的闸门；库里只记相对存储前缀的键，不记绝对路径
- 接口回 200 加 `ok: false` 表示冲突或值不对，素材不在时回 `{asset: null}`，文件不在时缩略图和压缩版回 204：浏览器会把非 2xx 记成控制台错误
- 推给页面的事件一律走 WebSocket，不开常驻的 HTTP 请求；不写结尾的 Range 只回一段（`server/files.ts`），不要改回整段
- 派生文件只写缓存目录；删素材时一起删
- 设置的声明只写在 `manifest.json`；加一项要同时改 `shared/api.ts` 的 `AssetsSettings` 和 `server/settings.ts` 的转换
- 主题存储的 key `dfs-theme` 在 `components/theme-provider.tsx` 和 `web/index.html` 的防闪烁脚本里各写一次，改名两处一起改

## 截图检查

由工作台启动来看（插件页在 `/g/assets` 和 `/p/<项目>/assets`），截图方法见 `console/AGENTS.md`：工作台的 `DFS_CONSOLE_HOME`、`TMPDIR` 都用 `mktemp -d /tmp/xxx.XXXX` 这样的短路径，存储目录在设置页换到临时目录。视图在 iframe 里，经 DevTools 协议操作时从 `document.querySelector('iframe').contentDocument` 找元素，上传用 `DOM.setFileInputFiles` 给 `[data-upload-input]`（传文件夹是 `[data-upload-folder-input]`，`files` 给一个目录的路径，文件带着 `webkitRelativePath`）。
