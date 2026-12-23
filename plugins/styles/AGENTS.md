# styles

风格插件：风格库，一条风格是一整套：导入的原件（只读存档）、助手照原件整理的资料和整理记录、按环节分节的工作台用法和带说明的示例，加名字、封面、品牌标记；给助手的工具。全局插件，不跟着项目。业务见根目录 `docs/business-architecture.md`，接入方式见 `docs/architecture.md`，设计见 `docs/specs/styles.md`。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 单独启动服务，只监听本机，默认端口 9019，`--port` 或 `PORT` 改端口，`--base` 改路径前缀。终端打印带令牌的地址，要用它打开。改 `server/` 自动重启（令牌会换），改 `web/` 热更新 |
| `pnpm lint` | Biome 检查加注释检查 |
| `pnpm typecheck` | 检查 server 和 web 的类型 |
| `pnpm build` | 类型检查后用 Vite 打包 web，产物供工作台日常打开插件使用 |
| `pnpm test` | 跑 `server/`、`shared/`、`web/src/` 下的 vitest 测试 |

由工作台启动时按 `manifest.json`：`tsx server/main.ts --port … --base /plugins/styles/`，环境变量 `DFS_PLUGIN_TOKEN` 给令牌（只认请求头 `x-dfs-plugin-token`）、`DFS_PLUGIN_HOST_URL` 给工作台的地址、`DFS_PLUGIN_DATA_DIR`、`DFS_PLUGIN_CACHE_DIR`（只放 Vite 的依赖预构建）。单独运行时数据、缓存按 `DFS_CONSOLE_HOME` 找；试用时指到临时目录。视频取帧、量时长要本机的 `ffmpeg`、`ffprobe`。

## 目录

```
manifest.json        给工作台的清单：全局、侧栏里有一项且整页打开、给助手的工具、流程和目录、skill
agent/styles.md      给助手的流程和目录：风格库怎么用、不擅自改、起草用法照 skill、通用的意见提议
skills/style-package/ skill『整理风格』：导入和导入新版本时把原件整理成资料、读完资料按环节起草用法、资料换了新版本后核对用法、给示例写说明
skills/effect-curate/ skill『整理效果』：收效果、写描述、在试做台上做演示、调整、项目对话里存成效果
skills/effect-reference/ skill『参照效果』：负责人改片子时点名一条效果，读描述和演示、照要点改，以效果为准参照风格实现，Remotion 照演示移植
bench/              试做台的骨架（index.html、bench.js、bench.css、占位内容 content.js、placeholder.svg）：竖屏 1080×1920、一条 GSAP 主时间线、固定种子；每条效果的每一份在缓存里拷一套，只写效果自己的 effect/
skills/style-reinforce/ skill『加固风格』：什么时候提风格提议、怎么写、复盘、资料换了新版本后核对采纳过的加固
server/main.ts       启动：拼起服务，请求交给 `@dfs/plugin-server/front`；页面默认读 dist/，开发模式用包里的 dev-pages.ts；启动时清上传的临时文件、变旧库
server/plugin.ts     插件的 ID 和名字（同素材插件）
server/config.ts     数据、缓存的目录
server/db.ts         style-library.db 的表
server/library.ts    库：列、读、新建、导入的写入、改、换封面、加删示例、整理完的写入、恢复原样、退回、复制、软删、提议、采纳、不要；写入对版本、记一版，没人用的文件收掉；原件补齐（旧库的资料存成原件）
server/proposals.ts  风格提议的表：存、不收同一条、采纳和不要的记录、导出导入的采纳记录
server/proposal-tools.ts 提议的两个工具：读参数、取示例的图、放插件卡片
server/origins.ts    经工作台取对话标题、项目名、分镜镜头的关键帧
server/history.ts    各版：每版的名字、品牌、封面、用法、示例、原件、资料和整理记录（没变的整套各版共用一份），两版的差别，补记第一版
server/drafts.ts     整理中的暂存：原件、暂存的资料、名字用法示例封面、子对话；写资料、去资料、算整理记录、整理完存成一版（导入新版本时三方合负责人的改动）、放弃
server/curation.ts   整理记录的格式，导入新版本时照上次的整理重做（照做了的、要助手看的）
server/curation-tools.ts 整理的五个工具：get_curation、write_material、remove_material、update_draft、finish_curation
server/material-examples.ts 资料里的媒体列成示例、跟着资料变
server/usage-refs.ts 用法里点名的资料文件、章节在新资料里还在不在
server/blobs.ts      按内容哈希存的文件（blobs/）和上传的临时文件（tmp/）
server/zip.ts        读风格包：条目名的编码、不收的条目、大小上限、去掉唯一的顶层目录
server/folder.ts     读文件夹：完整路径、不收链接和 .git、大小上限，同 zip 的规矩
server/importer.ts   导入：zip、文件夹存成原件交给整理；导出的包按 ID 建同一条或问作为新版本还是另存；导入新版本存成新原件交给整理
server/package-format.ts 导出的包的格式（style.json、usage.md、curation.md、proposals.md、materials/、originals/、examples/、cover）
server/exporter.ts   整条导出成 zip
server/shown-cover.ts 显示的封面是哪一种、长相里的色值画成色卡（只显示，不存）
server/files.ts      按扩展名和文件头认种类、类型
server/media.ts      ffmpeg、ffprobe：视频取帧、按画面变化抽帧、时长，图片缩小给助手
server/transfer.ts   收上传（限大小）、回文件（Range、ETag、CSP sandbox）
server/stages.ts     经工作台取各插件声明的环节
server/project-files.ts 把资料拷进项目
server/migrate.ts    旧库变过来（prompts.db，或更早的 library/，由 legacy.ts 拼长相）
server/uses.ts       问工作台哪些项目在用哪几条风格
server/project-style.ts 从库选用时经工作台读、设分镜的主风格和自由度（/api/project-style）
server/shelf.ts      整页要的列表、收藏和合集、一次删几条（/api/library、/api/collections）
server/host-client.ts 调工作台的 /host/
server/app.ts        接口（/api）
server/mcp.ts        给助手的工具
server/effects/      效果库：表和各版（library.ts）、试做台的拷出、截帧和渲演示（bench.ts）、新建暂存交整理存下（service.ts）、接口（routes.ts）、整理效果的八个工具，普通对话固定的 save_as_effect、list_effects、get_effect（tools.ts）
shared/              server 和 web 共用：类型和上限（api.ts）、用法的节（sections.ts）、各版的说明（versions.ts）、逐行对比（text-diff.ts）、提议改字、同一条的判断和告诉助手的话（proposals.ts）、默认名字、第一句、字节数
web/src/library/     整页（library.tsx）：左栏（library-nav.tsx）、卡片（shelf-cards.tsx，大小 shelf-grid.ts）、分段和个数（shelf.ts）、右键菜单（item-menu.tsx）、详情（item-detail.tsx，封面和示例 shots.tsx，各级要点 points.ts、tier-points.tsx）、整理新版本的标记（revising-badge.tsx）、对比（compare-dialog.tsx）、收藏和合集（`@dfs/ui` 的 use-organize）、谁在用（use-uses.ts、uses-list.tsx）、从库选用时的项目风格标记、详情底部和确认框（use-project-style.ts、pick-bar.tsx）、删除（delete-items-dialog.tsx）；导入（import-dialog.tsx）、新建（new-page.tsx）、一条的页面（style-page.tsx，顶栏 detail-bar.tsx，封面和名字 style-head.tsx）、整理中的页面和那一条提示（curating.tsx）、整理记录和恢复原样（curation.tsx）、用法（usage.tsx）、资料和原件（materials.tsx，目录树 material-tree.ts，读哪边 file-source.ts）、示例和它的右键菜单（examples.tsx）、封面（cover-field.tsx，显示的封面 shown-cover.tsx）、改到一半的判断（draft.ts）、交给对话的卡片（hand-off.ts）、历史和两版的对比（history.tsx，逐行差别 text-diff-view.tsx）、导入新版本（package-dialog.tsx）、退回和离开的弹框（dialogs.tsx）、提议的一条、提议页和对话里的提议卡片（proposals.tsx、proposal-card.tsx）
web/src/effects/     效果：新建（new-dialog.tsx）、一条的页面（effect-page.tsx）、历史（history.tsx）、整理的横幅（curating.tsx）、在剪辑里看演示（demo.ts）
web/src/lib/         照素材插件：请求和带进度的上传、事件流、工作台消息（host.ts，含 ui/compose、ui/delegate、ui/open-link、ui/update-model-context、卡片报高度）；地址里的状态和离开前的确认（view-state.ts）
```

## 写法约定

- 代码零注释，含义靠命名；注释检查是仓库根的 `scripts/check-comments.ts`
- 颜色只用主题变量，亮色和暗色都要成立；coss ui 有的组件一律用 `@dfs/ui/components/ui/` 里的（`decisions/0037`），右键菜单、主题、语言、事件流这些通用件也从 `@dfs/ui` 引用，不另写一份；`index.css` 先引 `@dfs/ui/theme.css` 和 `@dfs/ui/plugin-layout.css`；尺寸照 `docs/specs/ui.md`
- 别的插件只走 contracts 的 `styles.ts`，要改它先和分镜插件对齐
- 库只经 `Library` 写；给表加列写成打开时能升级（没有才加），不改已有的行；旧的 `prompts.db`、`covers/`、`library/`、`styles.db` 一个字节都不写
- 风格包里的东西只解开存下、给人看和给助手读，不运行；回文件一律带 `Content-Security-Policy: sandbox`
- 写入不成回 200 加 `ok: false`，浏览器会把非 2xx 记成控制台错误
- 不收录别的网站的提示词（`docs/research/vendor-terms.md`）

## 截图检查

由工作台启动来看（整页在 `/g/styles`），截图方法见 `console/AGENTS.md`。视图在 iframe 里，经 DevTools 协议从 `document.querySelector('iframe').contentDocument` 找元素；输入框是 React 受控的，要用原生的 value setter 再发 `input` 事件；选封面、风格包、示例用 `DOM.setFileInputFiles` 给 `[data-cover-input]`、`[data-package-input]`、`[data-examples-input]`（导入新版本的弹框里也是 `[data-package-input]`）；导入文件夹点 `[data-source=folder]` 再填 `[data-folder-path]`。

效果库：整页 `/g/styles?view=show%3Deffects` 是全部效果，`view=effect%3D<ID>`（再带 `%26tab%3Dhistory` 这类）是一条；新建效果的文件给 `[data-effect-file-input]`，各栏是 `[data-effect-name]`、`[data-effect-links]`、`[data-effect-pasted]`、`[data-effect-folder]`，交出去点 `[data-confirm-new-effect]`；整理的横幅上看演示是 `[data-effect-demo]`。不交给助手只建一条暂存：`POST /plugins/styles/api/effect-drafts`（`{name, links, pasted, folder}`）
