# contracts

工作台和插件共用的约定：ID、事件、清单、视图消息的格式（根目录 `docs/architecture.md`、`docs/decisions/0027`）。现在有项目 ID 和素材 ID、插件清单（含作用范围、入口、主窗口的名字、插件的设置、存储和事件）、存储配置、工作台给插件的接口和插件之间的调用、素材插件和剪辑之间的接口、视图消息、设置的声明、浏览器的本地缓存、工程约定、录屏切片和分镜。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `pnpm dev` | vitest 监听模式 |
| `pnpm lint` | Biome 检查加注释检查 |
| `pnpm typecheck` | 类型检查 |
| `pnpm build` | 同 `typecheck`；不产出文件 |
| `pnpm test` | 跑一遍 vitest |

## 目录

```
src/index.ts      对外导出，别的工程只从 @dfs/contracts 引入；只在浏览器里用的本地缓存单独从 @dfs/contracts/local-cache 引入（用到 IndexedDB 的类型，Node 那边的类型检查没有 DOM）
src/ids.ts        项目 ID（prj_）和素材 ID（ast_）：前缀加 26 位 ULID（Crockford base32，按时间排序）
src/plugin-page.ts 插件界面的加载约定和静态响应，使用 Fetch API，构建产物由插件读取；通过 @dfs/contracts/plugin-page 单独引入
src/plugin.ts     插件清单（manifest.json，含作用范围 project/global、入口（侧栏 sidebar 是 page/panel、能不能当工作面板窗口 panel）、可选的给助手的工具路径 mcp、要用存储时收存储配置的路径、设置的声明和收设置的路径）、清单的解析（设置写错只算设置的问题）、按作用范围查启动命令的占位符、插件前缀（项目插件 /projects/<项目>/plugins/<插件>/，全局插件 /plugins/<插件>/）、插件令牌、隔离框标记的请求头、项目 ID 的请求头和地址参数、视图的归属（地址参数 owner）、工作台地址的环境变量、设置的值（环境变量、按声明逐项取值）
src/engines.ts    项目的工程：从 `.dfs/project.json` 读引擎和工程目录、读不到的三种原因（文件由调用方读），指定工程目录时看一个目录像什么引擎、目录在地址里的写法
src/edit.ts       网页工程的图层文件 `edit.json`：各种图层的字段、动效的参数表、读写、切开、默认位置，剪辑的服务端和页面共用
src/console-links.ts 工作台里能点的地址（视图链接：对话、进工程、整页，`ViewLinkTarget`），建成声明（工具返回 `_meta` 的 `dfs/created`、`createdMeta`、`createdTargetsOf`）
src/storage.ts    存储配置（现在只有 local：目录和插件的前缀）、给插件的 {config, moving}、环境变量 DFS_PLUGIN_STORAGE 的读法
src/host.ts       插件凭令牌调的工作台接口（/host/projects、/host/created）和返回格式、插件之间的调用的路径（hostPluginPath）和调用方请求头、工作台给插件的事件（HostEvent）
src/collections.ts 收藏和合集：名字、出错和加入移出的格式
src/main-style.ts  分镜给风格库的主风格和自由度：读、设，路径和格式
src/item-uses.ts    谁在用：插件的接口格式、工作台给全局插件的接口格式
src/file-actions.ts  文件菜单项：工作台问插件的四种请求和回应
src/project-items.ts 项目内容：插件的接口格式、定位怎么拼和认、查找的配对和次序（findItems）
src/assets.ts     素材插件和剪辑之间的约定：插件 ID、素材种类和中文名、素材摘要和给剪辑的摘要、登记引用、给内容、列表的格式，接口路径（ASSET_API），剪辑加素材的接口和工程能放哪（PROJECT_ASSETS_API、AssetPlacesResponse），素材清单在哪（`ASSET_MANIFEST_FILE`）、里面的路径怎样算合规（`isAssetPath`）、默认路径
src/settings.ts   设置：键、输入（开关、数字、文字、选项）、值的校验、一项设置的声明（插件在清单里声明设置时用）
src/local-cache.ts 本地缓存（IndexedDB `dfs-local-cache`）：记录的格式、键（去掉 `v` 的地址）、按 1 MiB 分块读写和续传、Range、淘汰的顺序、按插件和项目统计、清空、清空后的广播、持久存储
src/view.ts       视图消息（命名照 MCP Apps）：工作台发给视图的主题通知、交接卡片和上下文发出去了的通知；视图发给工作台的 ui/message（文字、图片和选中信息 pick）、ui/compose、ui/update-model-context、ui/open-view（换到另一个插件的视图，带给它的参数）和工作台的回复
src/storyboard.ts 分镜（分镜插件，`docs/specs/storyboard.md`）：分镜表、一条分镜、素材（带素材的一段和拿不准，时刻的写法 `mediaClock`、`segmentText`、`parseClock`，一段的问题 `segmentProblem`）、已做标记的格式和上限，ID 重复的检查（`storyboardIssues`），叠好的风格只由 `styleLayers` 算，做画面时的内容（`buildContent`、`buildStyleLayers`），画面稿里素材的地址（`parseFrameRef`、`frameRefText`），视图参数（`STORYBOARD_PANEL_PARAM`），给剪辑的已做版本（`STORYBOARD_BUILDS_PATH`）
src/style-summary.ts 风格长相的一句摘要（去掉套话、几条之间隔开、到第一个句号），风格库和分镜共用
src/style-prompts.ts 风格提示词：格式、风格插件的接口
src/error-detail.ts 出错说明的写法：第一行是原因和下一步，换行后是原始的报错（`withDetail`、`errorParts`），服务端和页面共用
```

## 写法约定

- 直接导出 TypeScript 源码（`exports` 指向 `src/index.ts`），没有构建步骤；使用方用自己的工具链（tsx、Vite、tsc）编译
- 浏览器和 Node 都要能跑：只用两边都有的 API（如 `crypto.getRandomValues`），不用 `node:` 模块和 DOM 专有对象；`local-cache.ts` 例外，只在浏览器（页面和 Service Worker）里用，IndexedDB 在调用时才取，测试用 `fake-indexeddb`
- 格式用 zod 定义，类型从 schema 推出；ID 用品牌类型，不同种类的 ID 不能混用
- 新的领域概念先在 `docs/glossary.md` 定下中英文名
- 代码零注释，含义靠命名；注释检查是仓库根的 `scripts/check-comments.ts`，`biome-ignore` 也是注释，会被拦下
