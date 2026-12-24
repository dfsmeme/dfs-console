# 架构

业务上分成哪些插件、各管什么，见 `business-architecture.md`；这里写工程怎么组织、怎么连、怎么部署。取舍见 `decisions/0026`、`0027`、`0036`。

## 工程

一个仓库，根目录是 pnpm workspace，依赖一次装好。工作台和每个插件都是独立工程：自己的依赖、脚本和 AGENTS.md，自己启动、自己部署，互不引用代码，只共用 `packages/` 里的包：`contracts` 的约定、`ui` 的界面件、`plugin-server` 的插件服务端通用件（0059，工作台与剪辑共用其中的空白视频工程和找浏览器的办法）、`updater` 的查版、数据目录锁、库格式检查和换版通用件（0133、0194）。包直接导出 TypeScript 源码，各工程构建时把用到的部分打进自己的产物。Biome 配置和注释检查脚本在根目录，各工程共用。

```
dfs-console/
├─ console/              工作台（核心）：server/ + web/ + shared/
├─ desktop/              桌面程序：Electron 外壳（窗口、托盘、单实例、本机工作台和命令行、旧连接列表、文件交接）和打包脚本
├─ plugins/
│  ├─ editor/            剪辑：server/ + web/
│  ├─ capture/           录制
│  ├─ assets/            素材
│  ├─ storyboard/        分镜表（文案、分镜、风格）
│  ├─ shotlist/          镜头表（镜头、关键帧、动效）
│  ├─ styles/            风格（风格库：一条是资料、工作台用法和示例的一整套）
│  └─ topics/            选题（每日线索、商单和大纲、资料和网页实测）
├─ packages/contracts/   共用的约定：ID、事件、清单、视图消息的格式，各插件接口的描述；由 schema 生成，别的语言也能用；上传的分段、重试、优先级（`uploads.ts`）工作台、插件、桌面客户端共用一份
├─ packages/ui/         页面共用的界面件：coss 组件、主题、右键菜单、语言、事件流等通用小件
├─ packages/plugin-server/ 插件服务端共用的：鉴权、路径、事件流、启动、给助手的语言
├─ packages/updater/    桌面程序和常驻服务共用的更新件：签名清单、查版记录、续传下载、库的快照和兼容判断（0194）
├─ scripts/              仓库级的检查、各工程测试共用的临时目录收尾（test-tmpdir.ts）；public/ 是公开仓库的导出、扫描和排除规则（0134）
├─ docs/
└─ references/           参照的源码，不进 git：t3code/、planner_v1/
```

`plugins/` 下现在有 editor、assets、storyboard、shotlist、styles 和 topics，其余插件开做时再建。

## 仓库外的依赖

路径都可配置。工作台和插件只读取或调用它们，不改动：

| 东西 | 默认位置 | 谁用、怎么用 |
|---|---|---|
| 视频工程 | 新建的放在 `~/Documents/DFS Console/<短名>/`（设置里能换；0128 以前装的工作台照旧是 `~/Projects/dfs/`），别处的也能添加 | 剪辑插件预览，助手在里面改代码；一个项目同时只用一份工程，引擎和工程目录只从 `.dfs/project.json` 读，新建的是网页工程，已有的 Remotion、HyperFrames 也行（`specs/editor.md` 的"项目的工程"）；代码、版本都在项目目录和它的 git 里；用到素材库里的素材时，项目里只记素材清单（进 git），文件由剪辑拉进来（不进 git）。网页工程只约定对接的几件事（`decisions/0072`），另两种只认引擎自己的东西（`decisions/0049`） |
| Claude Code | 本机安装的 `claude` | 工作台经 Agent SDK 驱动它；登录由负责人自己用 `claude auth login` 完成；查新版本问 `downloads.claude.ai` 或 npm，立即更新执行它自己的更新命令 |
| Codex | 本机安装的 `codex` | 工作台启动它的 `app-server`。本机明确选用官方 Codex 登录时由原版程序直接使用自己的目录和账号，工作台独立指定 SQLite 目录。本机默认以及远程项目和跨机委托用工作台登录，`CODEX_HOME` 是数据目录里自己的 `codex-home/`，模型目录用官方 CLI 缓存的副本（0149）；登录在设置里用 ChatGPT 登录或填 API key，令牌按敏感值存在数据目录（0127）；查新版本问 `releases.openai.com` 或 npm，立即更新同上 |
| Antigravity | 本机安装的 `agy` | 工作台启动它的 `agy acp`（ACP，stdio），关掉它的自动更新和遥测；登录由负责人自己在终端里运行 `agy` 完成，工作台不碰它的凭据和钥匙串；不查新版本，版本过旧时提示 `agy update` |
| Pi | 本机安装的 `pi` | 工作台启动它的 `pi --mode rpc`（stdio），用自己数据目录里的扩展（`--extension`）接插件的工具和批准；登录由负责人自己在终端里 `pi` → `/login` 完成，工作台不读它的凭据，只用 `pi auth check` 认登录方式、筛掉不许第三方客户端的订阅登录；不查新版本，版本过旧时"立即更新"执行 `pi update` |

## 插件怎么接进来

每个插件对外有四种接口，用一份清单（JSON）声明：

| 接口 | 给谁 | 用来 |
|---|---|---|
| 业务 API（HTTP，OpenAPI） | 别的插件、本插件的视图 | 读写本插件的数据；唯一的写入口 |
| 助手工具（MCP） | 助手 | 业务 API 外面的一层，说明写给模型看；插件的工具由工作台在 `/agent/mcp/<插件>` 转发，助手凭工具令牌用，只能用当前项目的插件实例；转发时带上对话和轮次，声明了 `turnUndo` 的插件按它们记下助手的改动，撤销一轮时由工作台请插件一起撤（`specs/console.md` 的"插件的数据一起撤"）；返回某个文件、素材、某一处时附上工作台里能点的地址（contracts 的 `projectViewLink`、`pageViewLink`）；返回里能写建成声明（`dfs/created`，工作台在这个对话的工作面板里开窗口）、插件卡片（`dfs/card`，工作台把插件的一个视图放进对话的时间线，状态和操作归插件）和工具的对象（`dfs/subject`，工作记录里这次调用后面写的短名） |
| 视图（网页） | 工作台 | 插件自己的网页，工作台经转发用 iframe 嵌进来；能往对话里发消息、告诉助手用户在看什么 |
| 事件 | 别的插件、工作台 | 告诉别人发生了什么，订阅方自己决定做什么 |

工作台除了驱动负责人的对话，还自己调便宜的模型给对话起标题：经工作台管着的 `codex app-server` 开临时会话，或经本机 `agy` 的单次调用，用的是这两家已接好的登录（`decisions/0064`，`specs/console.md` 的"起标题"）。

工作台自己也给助手一组工具：编排（派子对话、查和管别的对话，`specs/console.md` 的"编排"）和爬坡（`specs/console.md` 的"爬坡"），同样是 MCP，服务名 `console`、地址 `/agent/mcp/console`，凭同一个工具令牌，只在工作台开的会话里有；插件 ID 不能用 `console`。

引用当前内容只走瞬时通知，能力由当前窗口登记。交接卡片的来源和项目书签用同一种定位（窗口加稳定编号），指不指得到东西由工作台按插件登记的项目内容查（`specs/console.md` 的“引用当前内容和返回来源”“项目书签和查找”）。

视图和工作台之间用 postMessage 通信，消息格式定义在 `packages/contracts`，命名照 MCP Apps（如 `ui/message`、`ui/update-model-context`、`ui/open-view`），但不实现 MCP Apps，插件也不打算装进别的宿主。视图之间不直接通信：要跳到别的插件的视图时请工作台打开它（`ui/open-view`），参数经工作台交给目标视图（第一次载入时在地址里，已经开着时用 `ui/notifications/view-params`）。例外是一个视图在自己的弹框里嵌别的插件的视图、用它挑东西（分镜挑素材，0104）：同源的 iframe，两者直接用 postMessage 交结果，格式同样在 `packages/contracts`，工作台不经手。视图开着弹框时告诉工作台（`ui/notifications/modal-changed`），工作台把视图以外的地方一起压暗。工作台在视图显示、藏起来时告诉它（`ui/notifications/visibility-changed`），视图据此停下播放、推迟重活。视图要换到工作台里的地址（对话、工程、整页）时请工作台换页（`ui/open-link`）。视图要把一件要好几轮的事交给助手时请工作台开一个对话、发一张交接卡片（`ui/delegate`；在对话里开成它的子对话）。素材视图需要关联新项目时，工作台用自己的新建窗口完成创建，回传项目 ID 和名称（`ui/create-project`，0223），原视图继续处理选中的素材。对话里的插件卡片也是视图，按内容报高度（`ui/notifications/size-changed`）。

桌面工作面板通过宿主上下文的可选字段 `windowBar` 传出左右已占宽度和栏高（CSS 像素）。视图在自己的页面调用 `@dfs/ui/lib/host` 的 `useWindowBar()`，由它用 `ui/notifications/window-bar` 通知工作台共用这一行。空间不足、手机和整页返回 `null`，视图在自身内容区安排工具。未接入的视图保持原来的布局。

清单还写：名字、一句说明、图标、启动命令、作用范围（跟着项目还是全局）、贡献了什么（工具（和撤销一轮时能不能撤工具的改动）、视图和几种窗口（按文件各开一个的窗口写明能开哪些工程文件，助手回复里指向这些文件的链接就在它里面打开）、项目类型、以后的导航入口）、要不要用存储（见"数据"）、有哪些设置（声明；工作台存值、在设置页给插件一个分区，启动时和改了以后把值交给插件，`specs/console.md` 的"插件的设置"）。还写给助手的说明（`decisions/0051`）：几段做片子的流程和目录（对话开头给）和一个 skill 目录（每一步的细则），工作台开会话时收集，只随工作台开的会话交给助手（`specs/console.md` 的"给助手的说明"）。工作台不认识任何具体插件，加插件不改工作台。

- **项目上下文由工作台带过去**：项目插件（如剪辑）的接口和视图按项目挂在工作台的不同路径下（如 `/projects/<项目>/plugins/editor/…`），启动时带上本机目录，只管单个项目，不管多项目、配对和远程。全局插件（如素材）整个工作台一个实例，挂在 `/plugins/<插件>/…`，不跟着项目启动；在对话的工作面板里、或带着当前对话的工程整页打开时视图地址带 `?project=<项目 ID>`，助手用它的工具时工作台在请求头带上对话所在的项目（`specs/console.md` 的"插件宿主"）
- **插件用工作台的接口**：插件凭自己的插件令牌调工作台的 `/host/…`（项目列表、对话的标题和工程、建成声明、项目内容变了、插件卡片、在对话下开子对话、请默认助手按格式写一次内容（`/host/generate`）、爬坡、插件之间的调用、读获授权的别的机器上的同一个插件（`/host/remote-read`，清单声明 `remoteRead`，`specs/remote.md`）、远程项目的出片页转到那台出片（`/host/remote-renders`，清单声明 `remoteRenders`，只有为远程项目起的出片入口能用）），格式在 `packages/contracts`
- **插件之间只走约定**：只调 `packages/contracts` 里定的业务 API、收发那里定的事件，经工作台的 `/host/plugins/<插件>/…`（项目插件 `/host/projects/<项目>/plugins/<插件>/…`）转发，由工作台换成目标的令牌、带上调用方和项目；不跨插件读表，也不跨插件做事务。现在有剪辑调素材插件（登记引用、拉文件、列素材、存成片）、剪辑调分镜插件（时间线标尺的分镜一行，`STORYBOARD_PANELS_PATH`）、剪辑调镜头表插件（标尺的镜头和动效、截帧和量化检查认镜头，`SHOTLIST_SHOTS_PATH`）、镜头表插件调分镜插件（画幅、口播句和分镜的边界、配图素材，`STORYBOARD_BRIEF_PATH`）、镜头表插件调素材插件和风格插件（关键帧里的素材和句中起点用的缓存逐字时间（`ASSET_API.words`）；对动效挑参照效果时列效果、取封面，`EFFECTS_API`）、分镜插件调镜头表插件（每条分镜落在哪几个镜头，`SHOTLIST_SHOTS_PATH`）、素材插件调剪辑（加入项目）、分镜插件调素材插件（挑素材前问连不连得上、取名字和缩略图、取关键帧里素材的文件，查用到的素材还在不在）、分镜插件调风格插件（列风格、取长相和封面、存新的一条，`STYLES_API`；"添加意见"里挑参照效果时列效果、取封面，`EFFECTS_API.list`、`EFFECTS_API.cover`）、风格插件调镜头表插件（风格提议的示例取镜头的关键帧，`SHOTLIST_SNAPSHOTS_PATH`）、风格插件调分镜插件（从库选用时读、设项目的主风格和自由度，`STORYBOARD_MAIN_STYLE_PATH`，写照分镜自己的写入路走）、剪辑调风格插件（效果演示要的试做台目录，`EFFECTS_API.bench`；剪辑照这个目录开一份只读的 HyperFrames 站点给逐帧看、点着问，不拷进视频工程）。工作台自己的页面也照约定调插件：对话栏把拖进来的文件经 `/plugins/assets/…` 传进素材库、取素材的简介（`ASSET_API.uploads`、`ASSET_API.briefs`，0143）
- **爬坡**：循环在工作台里（轮次、停的条件、派改和评的子对话、工作树、挑一轮），爬什么、范围、截帧和量化检查、对比的界面由插件在清单的 `climb` 里声明、由插件的接口给；工作台调插件的 `scope`、`capture`，插件经 `/host/climbs` 读爬坡、取出某一轮、取截帧的图。结果不在工程里的（分镜）声明另存建议：不开工作树，每轮的结果由插件存，`capture` 回这一轮的样子给评审，停下后在插件里逐条采纳。工作台不写风格、剪辑和分镜的知识，换一种爬坡只换插件这一边（`specs/console.md` 的"爬坡"）
- **项目内容由插件登记**：哪些东西能查找、加书签、引用，由插件在清单的 `items` 里声明种类、给一个接口回条目、名字和卡片；只能引用和返回、不能收藏的位置登记在 `places`；工作台存书签、合并查找结果，不写各插件的规则（`specs/console.md` 的"项目书签和查找"）
- **文件菜单项由插件声明**：插件在清单的 `fileActions` 里声明文件窗口右键菜单里的项，工作台照着显示、转发，不认识具体插件；路径由插件自己再查一遍（`specs/console.md` 的"插件的菜单项"）
- **谁在用由用的插件现答**：插件在清单的 `items.uses` 里声明用了别的插件的哪种东西，工作台问遍它们再合成一个答案；被用的插件（如素材）不写别的插件的规则，也不另存登记；没查到的要说没查到（`specs/console.md` 的"谁在用"）
- **工作台给插件的事件**：清单声明了 `events` 的插件收工作台推的事（项目移除、换语言、用着的东西变了），没在运行的插件下次启动时自己对一遍项目列表
- **删除工程时问插件**：清单声明了 `projectDelete` 的插件由工作台直接调（浏览器和别的插件调不到），先列出会删的和留着的，再删掉自己存的这个项目的数据；删自己的数据不依赖项目目录：项目目录打不开时，工作台以只清理的方式起跟着项目的插件（环境变量 `DFS_PLUGIN_DELETE_ONLY`），插件只按项目 ID 回答；项目目录由工作台删（`specs/console.md` 的"删除"）
- **问插件手上的活**：清单声明了 `work` 的插件由工作台直接调（`GET`，带插件令牌），回 `{kinds}`；只问在跑的实例，没在跑的没有活。插件用 `@dfs/plugin-server/work` 的 `WorkTracker` 记：长活（出片、试跑、转写、下载）开始和结束时报，写请求在处理时自动算"在写"。凌晨维护（0185）用它判断主机空不空（`specs/console.md` 的"凌晨维护"）

## 界面

工作台从左到右是常驻窄栏、当前项目的内容和会话、工作面板、当前会话（`decisions/0065`）。工作面板跟着项目，同一项目的会话共用，窗口按标签切换。插件通过清单里的 `workspace` 声明常用窗口顺序、库名称和项目内容入口。最近用过的 5 个对话和它们项目的窗口一直挂着，切对话、去别的页面再回来不重新载入；视图地址带着项目的归属，交给对话的东西交给这个项目正显示的对话。插件在侧栏里有没有一项、点了整页打开还是进工作面板、能不能当工作面板的窗口、全部项目的列表里加不加一列、新建的项目先开哪种窗口，由清单声明，工作台照着摆。插件里面怎么分（合成、分镜）由插件自己的界面管，工作台不替插件画导航（`decisions/0032`、`specs/console.md` 的"布局和导航"）。

## 助手

- 对话界面照 T3 Code：输入框里选 provider、模型和权限模式。接四个 provider：Claude（Agent SDK 驱动本机的 `claude`）、Codex（本机的 `codex app-server`，stdio）、Antigravity（本机的 `agy acp`，stdio）和 Pi（本机的 `pi --mode rpc`，stdio）；每个对话开始时选定 provider
- 权限模式按对话设，照 T3 Code 分四档：每次询问、自动接受文件修改、由助手判断（provider 自己审核）、全部放行；要批准的请求在对话里批，手机上也能批
- 不自动提交 git：改动留在视频工程的工作区，什么时候提交由负责人定
- 代码参照 T3 Code 用普通 TypeScript 写，不引入 Effect；能独立拿出来的部分（如界面组件）直接搬，保留 MIT 版权声明

## 数据

- 都在 `~/.dfs-console/`（`DFS_CONSOLE_HOME` 可以换，`decisions/0030`）。工作台的库 `console.db`（SQLite）只存工作台自己的数据：对话的事件、设备、设置，以及暂时代管的项目记录（`business-architecture.md` 的"第一期"）；`checkpoints/` 下是每个项目的影子仓库，`worktrees/` 下是子对话的 git 工作树和爬坡取出来的各轮（分支在工程自己的仓库里），`media/` 下是工具返回的图片和爬坡的截帧（按内容哈希，事件里只记引用），`secrets/` 下是 provider 环境变量和 Claude 登录配置的敏感值、视频平台的 key（每个一个文件，0600，Windows 上另用 DPAPI 按当前用户加密；不回给页面）（`specs/console.md`）。provider 自己的会话记录只用来续接对话；`pi/` 下是给 pi 挂的扩展 `dfs-console.js`、给它的说明 `instructions/`（启动时清掉）和查模型时短进程用的空目录 `probe/`，pi 的会话记录在 pi 自己的目录里
- 远程项目（`specs/remote.md`）：身份私钥在 `secrets/remote-identity`；远程会话的 Codex 数据目录、空工作目录和自检结果在 `remote/`。助手端用 Linux 的 bubblewrap 和 seccomp、Windows 的 WSL 2 加同样限制或 macOS 的 sandbox-exec 隔离运行，逐轮核验，无隔离时不开远程会话。别的机器经远程会话改过的文件改前改后的内容在 `remote/writes/blobs/`；对端、连接码（只存哈希）、授权、操作记录、别的机器授权过来的项目、远程写入的操作 ID 和每轮改过的文件在 `console.db` 的 `remote_*` 表
- 插件的派生数据在 `cache/<插件>/`，随时可删：剪辑插件的压缩版、波形、缩略图、截帧用的打包结果和 webpack 缓存在 `cache/editor/`（`specs/editor.md`）
- 插件自己的数据在 `data/<插件>/`，要留着：每个插件用自己的库，放在这里，不共用 `console.db`（`decisions/0036`）；剪辑插件的出片记录、出片日志在 `data/editor/`（`specs/editor.md` 的"出片"），素材插件的库在 `data/assets/`（`specs/assets.md`），分镜插件的库在 `data/storyboard/`（所有项目一个库，按项目 ID 分行，`specs/storyboard.md`），镜头表插件的库在 `data/shotlist/`（同样一个库按项目分行，`specs/shotlist.md`），风格插件的库在 `data/styles/`（`style-library.db`，含各版，和按内容哈希存的封面、资料、示例 `blobs/`，各版共用；更早的 `prompts.db`、`covers/`、`library/`、`styles.db` 变过来以后留着不动，`specs/styles.md`），选题插件的库在 `data/topics/`（线索、信息源和按项目分行的选题，`specs/topics.md`）
- 文件存储：素材的托管原件和核验过的独立副本放在存储里。保留在原位置的外部文件只在用户选定的范围内读取，来源路径另记在素材库中，换存储时不搬动（0224、0225）。跨机按需准备的文件复用同一套存储和续传，离线保留按项目记在素材库，不移动工程（0226）。现在是本机的一个目录（默认 `~/.dfs-console/storage/`，设置页"存储"分区能换，换的时候工作台把文件搬过去），以后可以是兼容 S3 的服务（地址、桶，密钥在 `secrets/`）。插件在清单里声明要用存储，工作台启动它时把存储配置（种类、目录、它专用的前缀 `<插件 ID>/`）传进去，配置变了推给它；插件只在自己的前缀下读写，库里只记相对前缀的键（`specs/console.md` 的"存储"）
- 工作台在视频工程里只写 `.dfs/project.json`（项目 ID、标题、项目的工程）、新建时的几个文件，和文件窗口里负责人做的改名、删除（删掉的进 `.dfs/trash/`，`decisions/0062`），新建时写一份空白网页工程（`specs/console.md` 的"新建"）；剪辑在指定或更换工程时可新建工程并更新 `.dfs/project.json`；剪辑写素材清单 `.dfs/assets.json` 和它在 `.gitignore` 里的那几行；分镜和镜头表插件不写工程里的文件
- 浏览器本地缓存：剪辑视图把预览用的素材和时间线的缩略图、波形存在打开它的浏览器里（IndexedDB `dfs-local-cache`；Remotion 工程由 Service Worker 从这里回，网页工程和 HyperFrames 工程的隔离框不透明、没有存储，由外层页面读出来交进框里），每个浏览器、每个地址各存一份，有上限，设置页能清空；格式在 `@dfs/contracts/local-cache`（`specs/editor.md` 的"本地缓存"）

## 部署

联调实例（0213）只由本机单独启动，开发改动经独立只读共享目录拉取。签名、暂存和切换见 [联调实例](specs/development.md)。工作台连接、正式安装和更新通道均不提供这个入口。

| 位置 | 部署什么 |
|---|---|
| 本机工作站 | 工作台：由桌面包的窗口和命令行共用的本机服务，或不带界面的独立服务（开发、没有桌面的机器），默认监听所有 IPv4 网卡（关闭内网直连后只监听 127.0.0.1，0129），默认端口 9010；同一个数据目录只能有一个（数据目录锁）；所有插件：工作台按清单启动，只监听本机，端口由系统分配（剪辑插件单独运行时默认端口 9011）。本工程在本机端口登记 `~/.config/ports.toml` 里占 9010–9019，worktree 里另起工作台用 9012–9019 |
| Linux 源码联调（0212） | 仓库根目录的 `pnpm isolated` 直接启动三份工作台源码，各用独立的回环地址、动态端口、临时数据和工程副本。隔离范围见 `specs/console.md` 的“Linux 联调实例”，用法见 `console/AGENTS.md` |
| 工作台构建 | 自用版：`pnpm dev` 跑源码、`pnpm build` 打界面，`pnpm build:personal` 再把服务打成 `console/dist-personal/server.js`，Claude 能用订阅、有 Remotion。仅日用桌面从 main 安装时用 `build:main`，沿用自用版布局、引擎和许可，Claude 按发布版限制，不查公开更新（[决策 0071](decisions/0071-main-desktop.md)）；发布版：`pnpm build:release` 打到 `console/dist-release/`（服务一个 `server.js`、界面 `web/`），打包变量关掉 Claude 订阅和 Remotion（`decisions/0057`）；剪辑的 `build:release` 把界面里的 Remotion 换成空壳、构建后查有没有漏。两种构建都在界面的打包目录里生成第三方许可列表 `third-party.json`（从各工程的依赖往下找，设置的"关于"读它，0130） |
| 桌面程序（0128、0216） | `desktop/`：`pnpm stage --edition personal`（或 `release`） 按版本构建工作台和插件，拷进 `desktop/build/stage-<版本>/`：`app/`（只有外壳 `shell/`：主进程 `main.cjs`、客户端页面的 preload 和本地页面 `ui/`，加图标，进 asar）、`server/`（工作台、插件、contracts、ui 照仓库的目录摆，插件的服务端用 esbuild 编成 `dist-server/`，清单的命令从 `tsx server/x.ts` 换成 `node dist-server/x.js`；`pnpm install --prod` 平铺装依赖，不带 tsx 和 Agent SDK 自带的 Claude 程序，发布版再去掉 Remotion 的包并查一遍；各个 `node_modules` 里删掉运行用不上的源码映射、类型声明、TypeScript 源码、Markdown 文档和测试目录，许可证类文件留着，删完查各包 `package.json` 的入口文件都还在，0150）。`pnpm package` 用 electron-builder 打包，`server/` 整个放在 `resources/server`、不进 asar：插件按清单在自己的目录里起进程，Vite、rolldown、esbuild、sharp 的原生二进制要从真实的文件读。同一安装提供窗口、命令行和本机工作台。窗口默认进本机，服务与窗口通过已有的用户私有管理通道通信，旧连接单独开窗。安装记录指向该目录时由原服务包继续管理，见决策 0068。Linux 出 AppImage 和 deb（装在 `/opt/dfs-console`，目录不带空格，Chromium 退到 setuid 沙箱时才起得来；开始菜单里叫 DFS Console；deb 在 electron-builder 默认依赖上加 `libasound2t64 | libasound2` 和 `libatomic1`，推荐 `fonts-noto-cjk`），macOS 出 dmg（Apple 芯片和 Intel 各一个，不用开发者账号签名、不公证，只做本机签名 ad-hoc，要在 mac 上打；Info.plist 带本地网络权限的说明；`stage --platform mac --arch arm64`（或 `x64`） 装对应平台的原生包），Windows 出 NSIS 安装包（x64，装在用户自己的 `%LOCALAPPDATA%\Programs\dfs-console`，不要管理员，桌面和开始菜单里叫 DFS Console；不签名；在 Linux 上交叉打：`stage --platform windows` 装 win32 的原生包、不跑依赖的安装脚本，`package` 在 electron-builder 的 wine 镜像 `electronuserland/builder:wine` 里跑，改 exe 的图标和版本信息要 wine）。`stage --version` 换版本号，发布版的 `--update-feed`、`--update-key` 换清单直链和公钥（测试用），没有正式公钥时发布版暂存失败。暂存时按 `server/node_modules` 里真正装进去的包重写 `third-party.json`，加上 Electron，发布版里有 Remotion 就失败；删掉 pnpm 留下的写着本机路径的文件，暂存目录和打好的程序目录里出现构建机的家目录、仓库目录也失败（`node_modules` 里和仓库自己装的同一个包、同一个版本、同一个相对路径的文件逐字节相同的，是从 npm 原样拷来的，跳过并列出来：GitHub 各台 runner 的家目录是同一个，别人在 runner 上编的预编译二进制里也写着它；打包后 mac 的本机签名会改写二进制，所以打包后的检查看暂存目录里对应的那份） |
| 常驻服务包（0191） | 自用版的不带界面部署（`decisions/0066`）：`pnpm stage:server` 打 `desktop/build/dfs-console-server-<版本>+<构建>-linux-x64.tar.zst`，里面 `app/`（和桌面程序 `server/` 同一套暂存，同版的 `server.js`、启动迁移时只读显示进度的 `migration-listener.js`、`service.js` 和接续核验的 `resume-monitor.js` 放在同一目录）、`node/`（官方 Node 24 的 `bin/node` 和许可证）、`bin/dfs-console`（管理命令，跑 `console/dist-personal/service.js`）、`version.json`、`server-keys.json`（自用通道的公钥）。`dfs-console install` 装到 `~/.local/share/dfs-console-server/versions/<版本>+<构建>/`（只读），`current`、`previous` 是指向它的链接，`install.json` 记单元名、数据目录、端口；写用户级单元 `dfs-console-server.service`（`DFS_CONSOLE_SERVICE=1`，PATH 取装的时候登录 shell 的）。`dfs-console start`、`stop`、`restart`、`status`、`open` 管起停，`install`、`uninstall` 只管开不开机就起（常驻模式、普通模式，0197）；`dfs-console pair`、`stop` 经数据目录 `run/console.sock` 和正在跑的工作台说话。发布版的包（`--edition release`，跑 `dist-release`，带桌面版公钥）不查通道，从负责人签的试用包 `dfs-console update --from` 换（0200，`release.md` 的"试用包"）。Windows 的包（0198，只有发布版）：`stage:server --edition release --platform win32` 在 Linux 上交叉打出每用户的安装程序（NSIS，不要管理员，装进 `%LOCALAPPDATA%\Programs\dfs-console-server`），换版用的 `-win32-x64.tar.zst` 另放（进试用包）；版本目录里是 `app\`、官方 Node 24 的 `node\node.exe`；安装目录另有不随版本变的启动器（PE 子系统改成窗口程序的 `node.exe` 副本加 `launch.cjs`）、`bin\dfs-console.cmd`（加进用户 PATH）和指向文件 `current`、`previous`（代替链接）。没有 systemd：看护进程管起停和崩溃重起，常驻模式是用户的登录项（`HKCU\…\Run`），本机管理通道是命名管道加令牌；和桌面版用同一个数据目录和 9010，先开的占着（`specs/console.md` 的"常驻服务"）。macOS arm64 的包（0199，只有发布版，在 Linux 上打，要 macOS 13.5 及以上，同 Node 24）：zip 里一个本机签名的 `DFS Console Server.app`，主程序是 node 单文件程序，第一次打开把包里的版本目录拷进 `~/Library/Application Support/dfs-console-server/versions/`、去掉隔离属性再从那里起（不受 App Translocation 影响）；`current`、`previous` 照 Linux 是链接，看护进程同 Windows，常驻模式是 LaunchAgent，换版用的 `-darwin-arm64.tar.zst` 另放；终端命令默认不在 PATH 里。新版经本机的自用通道（`~/.local/share/dfs-console-channel/`，`pnpm publish:server` 签好放进去）换上：`dfs-console update`、设置里"立即更新"，或打开自动安装后在维护时段里闲着时自己换（0195），换法见 `specs/console.md` 的"常驻主机换版"、`release.md` 的"自用通道"。装法、过渡见 `desktop/AGENTS.md` |
| 发布（0133） | GitHub Releases（公开仓库 `dfsmeme/dfs-console`）：打 tag 后 CI（`.github/workflows/release.yml`）打 Linux、macOS、Windows 的发布版（Windows 也在 Linux 机器上打）、算 `SHA256SUMS.txt`、建草稿，负责人写发布说明，在持有私钥的电脑上签版本清单（离线 Ed25519，0183）、回读验证后发布，流程见 `release.md`。发布版的桌面程序读 `releases/latest/download/update-v1.json`、验签：AppImage 和 Windows 的安装包自己从固定 tag 的地址下载、核对清单里的大小和 sha256、点了重启才换，mac 和 deb 只提醒去下载；自用版的桌面程序不查，常驻服务查自用通道（`specs/console.md` 的"桌面程序"）。公开仓库（0134）不是私有仓库的镜像：`pnpm export:public` 把私有 main 按排除规则拷出来、扫过，在公开仓库的本机目录里提交一个新提交，负责人看过自己推 |
| 兼容 S3 的存储（以后，可选） | 只放插件的文件，不放库；现在文件在本机的存储目录 |

Mac 开发客户端（0214）单独构建，只有客户端外壳和内置连接页。应用标识、数据目录、单实例锁、登录和开发来源都与正式版分开。工作台的授权、远端页面和浏览器入口不经开发分发。见 `specs/console.md` 的“开发客户端”。

## 远程访问

所有访问都经过本机的工作台：手机和别的电脑经 Tailscale HTTPS 连工作台，桌面程序也保留已配对工作台的连接窗口（0216），每台设备先配对；插件的视图和接口都由工作台转发。给人用的认证只有配对这一套，插件不建登录体系。

- **大文件不绕道本机**：放在 S3 的文件，由持有存储配置的插件签发有时效的下载链接，经工作台照常转发给已配对的设备，设备凭链接直接从 S3 读，不占家里的上行带宽
- **本机关机就都看不到**，包括 S3 里的文件（拿不到链接）
- **内网直连的设备访问仅限桌面客户端**（0129，默认开、可关闭）：主机只收本机、内网和 tailnet 地址来的连接，浏览器经这个地址进来只给一页说明（明文 HTTP 下没有 Service Worker、Cookie 能被看到）；客户端把它当安全来源，会话加密存在客户端本机，请求时才带上。给助手的 `/agent/`、给插件的 `/host/` 只收本机（`specs/console.md` 的"内网直连"）
- **本机安装工具**（0128）：桌面主进程核对本机主窗口、页面和缺项，原生确认后按固定来源、参数安装。工作台只负责探测、刷新 PATH，没有安装用的 HTTP 接口。远程窗口、插件和助手没有安装桥。
- **会话文件定位**（[0060](stories/0060-context-menus-conversation.md)）：仅本机桌面主窗口在用户选择菜单项后调用系统文件管理器。工作台只读核对会话、项目和文件，无权触发桌面操作。连接窗口、插件、普通浏览器和远程工程无此能力
- **桌面客户端替页面读本机文件上传**（0060）：主机的页面只经 preload 的 `dfsUploads` 交文件，路径和会话令牌不进页面；客户端只读用户给的文件，队列和暂存在客户端的 `<数据目录>/desktop/uploads/`
- **工作台之间（0129、0205、0217）**：可用 Tailscale HTTPS 或经核实的 Tailscale IP 直连，不用明文内网地址。持有对方地址的一端连对方的 `/api/remote/link`（WebSocket），握手 `/api/remote/handshake` 凭对方本机生成的一次性连接码；这两个路径不看设备会话，凭连接码和两边的身份密钥（Ed25519，私钥在 `secrets/remote-identity`）互相签名认人，两边都人眼核对过指纹才通。任一台都能发起连接，同一条连接可双向请求，不继承普通设备登录或第三台的权限。每台只给直接相连的工作台授权，各自按对端身份和自己登记的项目核对类别、到期、代次并记录操作。发起端和助手端分开时，发起端向项目机登记任务，获准的助手从自己的直连认领。项目机独立核实任务关联，按两端授权交集执行。登录和会话留在助手端，文件与成片留在项目机，已受理任务不依赖发起端在线。没有可信关联或助手调用权时拒绝分机操作。做法见 `specs/remote.md`
- **Codex 里的面板（0241、`decisions/0079`）**：插件页经宿主和本机控制通道读写项目，不用网络地址。页面专用的工具模型调不了，只开放列出的操作
- **嵌在 Codex 里（0232、`decisions/0074`）**：插件页打开完整工作台时，只框它的 HTTPS 地址，用单独的一次性码和分区 Cookie，权限和配对过的设备一样。工作台不读 Codex 的登录，也不改它的配置文件
- **Codex 的对话读写项目（0240、`decisions/0078`）**：Codex 的 MCP 进程只经本机控制通道找工作台，工作台按“对话 + 项目 + 权限”核对后，转给插件名单里的工具。插件令牌、直达码和控制令牌都不进模型的上下文，不起工作台的助手
- **装进 Codex（0242、`decisions/0080`）**：只有桌面主窗口里的真实点击能装、更新和移除 Codex 插件，经 preload 桥交给主进程，没有 HTTP 接口。服务由 Codex 用到时按需启动，同一数据目录只有一个，用户停过的不自动拉起
- **每个请求都要有会话**，本机来的也一样：Tailscale 转发进来的请求看起来也来自本机。插件隔离框取文件不带 Cookie，改凭工作台发的隔离框标记：绑一台设备、一个项目的一个插件，只读，由工作台自己验，没有有效的标记请求到不了插件；撤销设备、会话过期、工作台重启马上失效（`specs/console.md` 的"插件宿主"）

## 同步

数据只存一份，在拥有它的插件里，不做双向同步：

- **只在本机**：视频工程（git 工作副本；可以推到私有的远端仓库备份，不是必须；素材清单进 git，清单里的文件是从素材库拉的本机副本，不进 git，换台机器打开时再拉）、对话、各插件的库
- **交给拥有它的插件**：渲染的成片、录的素材交给素材插件（文件进它的存储）
- **别人要知道的变化**：拥有方发事件，订阅方自己处理

## 约束

- **合规**：只驱动官方原版的 agent 程序或用 API key，代码不读、不存、不转发第三方账号的凭据；接了订阅的工作台只给负责人自己用，发布版的 Claude 只用用户自己填的 API key 或云厂商（`research/vendor-terms.md`、故事 0126）
- **范围**：工作台只打开加进项目列表的视频工程，工程可以在本机任何目录（`decisions/0031`）；浏览目录只列目录名；助手的工作目录限定在当前项目
- **截帧**：剪辑插件在子进程里用工程自己装的引擎渲染（版本跟工程走），打包结果和缓存都不写进工程
- **出片**：剪辑插件调引擎自己的出片命令，出片要求由负责人设、没设的照引擎默认；出片进程自成进程组（Windows 上不挂在工作台的作业对象里）、不跟剪辑的进程走，状态和日志写进剪辑的数据目录、临时文件放剪辑的缓存目录，剪辑重启后接上；成片在这份工程的 `out/`，出完另存一份进素材库（`specs/editor.md` 的"出片"）
- **工程目录的监听**：工作台只在有页面开着文件窗口时监听这个工程（Node 的 `fs.watch`；Linux 按顶层子目录、跳过 `node_modules`，别的系统整棵递归，不行就轮询展开的目录），变化经每个工程一条 WebSocket 推给开着的页面，不进 `/api/events`（`decisions/0062`）
- **子进程**：工作台、外壳和插件起子进程都走 contracts 的 `process.ts`：Windows 上 `.cmd`、`.bat` 经 `cmd.exe` 转义后跑，不弹控制台窗口，停时 `taskkill /T /F` 停整棵树；Linux、macOS 照旧用进程组。找命令照 `PATHEXT`，环境变量的 `Path` 不分大小写
- **插件界面的加载**：工作台默认通过插件原有的鉴权和转发路径读取预构建界面。插件按挂载前缀提供入口页，带内容哈希的资源由浏览器缓存。工作台自己的界面也一样，默认读 `console/dist/`，没打包时退回 Vite 并警告。开发模式只有一个开关：工作台以 `DFS_CONSOLE_DEV=1`（旧名 `DFS_CONSOLE_PLUGIN_DEV=1` 照样认）启动时，自己的界面走内嵌 Vite，并给插件传 `DFS_PLUGIN_DEV=1`，两边都用 Vite 热更新；插件单独启动时也用开发模式。素材和风格在工作台的开发模式里启动时先在插件进程里打一份包，新打开的页面用它，省掉逐个模块的几百个请求；包连同源码签名存在插件的缓存目录，重新启动时源码没变就接着用。源码一变旧包就不再给，开着的那一页刷新一次、改走 Vite 热更新（正在输入、有没保存的内容、在上传时等空下来再刷新；源码编译不过时不刷新，改好了再刷），停手 15 秒后重新打包；没打好或打包失败照常走 Vite，这样打开却是空白的页面在源码再变时自己重新载入（`packages/plugin-server` 的 `dev-pages.ts`）。不开开发模式时，改了工作台或插件的界面要先 `pnpm build` 才看得到
- **剪辑插件的预览**：视图里直接跑视频工程的源码（剪辑插件内嵌 Vite 编译）；工程的 `remotion` 版本和剪辑插件不一致时照样打开，只提示；一个页面只能注册一次根组件，换工程要重新载入视图；读合成列表等用到 Remotion 的非公开接口，升级时逐个核对


对话里的意见清单（0148）只在浏览器本机保存。工作台和项目窗口经 contracts 的 `ui/review` 和 `ui/notifications/review-changed` 交换条目、截图和标记。插件的通用输入和同步放在 `packages/ui`（0059），各插件各自描述和定位目标。见 `specs/console.md` 的“意见清单”。
