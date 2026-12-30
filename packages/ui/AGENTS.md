# ui

工作台和各插件页面共用的界面件：coss 组件、主题、通用的界面小件（`docs/decisions/0037`、`docs/specs/ui.md`）。内部包，不承诺接口稳定。只放页面用的；服务端共用的在 `packages/plugin-server`。

## 命令

在本目录运行（依赖在仓库根目录 `pnpm install` 一次装好）：

| 命令 | 作用 |
|---|---|
| `pnpm dev` | vitest 监听模式 |
| `pnpm lint` | Biome 检查、注释检查、中英文案检查 |
| `pnpm typecheck` | 类型检查 |
| `pnpm build` | 同 `typecheck`；不产出文件 |
| `pnpm test` | 跑一遍 vitest |

## 目录

```
src/theme.css          coss 的主题变量（`https://coss.com/ui/r/style.json` 的 `cssVars`，原样照抄、不改值）、动画、base 层、字体（Inter、Geist Mono 打包进来，中文用系统字体）；`@source` 让引它的工程扫到包里的类名
src/plugin-layout.css  插件页面的 `sm`、`max-sm`：嵌在工作台里认 `<html data-layout>`，单独打开时看窗口宽度，在 768px 换
src/components/ui/     coss 组件，用 shadcn CLI 从 `@coss` 拷来（许可在 LICENSE-coss）；改过的地方在改处写注释
src/components/        右键菜单的样子（item-menu.tsx）、主题（theme-provider.tsx，嵌在工作台里时传 `useHostTheme` 跟工作台）、只在 / 后面断行的路径（path-text.tsx）、出错说明（error-text.tsx：第一行之外收进"详情"）、整块的载入中（area-loading.tsx）、全屏按钮；分镜和镜头表共用的：出错（failure-detail、area-failure、notice）、空状态（empty-area、phrased）、带提示的按钮（hint）、选择（segmented-choice、choice-select）、表上的弹框壳（board-dialog）、窗口栏工具和目录、定位（board-tools）、底栏（board-bar）和对应的那一栏（link-tray）、没存上的字（draft-alerts）、右栏（side：壳、Field、Section；splitter）、自动存的文本框（auto-field）、序号下标记的气泡（mark-tip）、挑素材（ref-picker）、参照效果（effect-picker）；库的页面共用的外壳（`docs/specs/ui.md` 的"库的页面"）：library-frame、library-nav、selection-panel、collection-dialogs、卡片上的勾和收藏（card-marks）；图标按钮加提示（icon-action）；按下去要等的按钮（busy-button）
src/lib/               右键菜单的规矩和打开、关（context-menu.ts、use-context-menu.ts）、语言（language.ts：`useCopy`、跟工作台的语言）、页面端的事件流（event-socket.ts）、弹框告诉工作台的先后（host-modal.ts）、全屏（fullscreen.ts）、复制、拖文件进页面的拦截、路径拆段、过 300ms 才画的载入中、`cn`；分镜和镜头表共用的：插件页的 ID 和叫法（plugin-page.ts）、和工作台的消息往来（host.ts，所有插件页面共用，模块载入时就开始收）、视图布局和底边（view-layout.ts）、出错说明的拼法（failure.ts）、插件前缀下的地址（app-url.ts）、素材和风格共用的请求和出错说法（request.ts，说法由插件给）、两边一样的接口（plugin-api.ts：项目文件、素材库连没连上、效果库）、拖引用（ref-drag.ts，风格库也用，来源写 `setPluginPage` 给的 ID）、书签的消息往来（bookmarks.ts，按钮是 components/bookmark-button.tsx）、填入会话的提示（composed-toast.ts）、右栏宽度（side-share.ts）、时间和起止（board-time.ts）、写了一半的字（cell-drafts.ts）、一组引用的交接 ID（group-handoff.ts）、全选、拖动排序、版本链、再点一次确认（use-armed.ts）；多选（multi-select.ts）、方向键在卡片间走（card-steps.ts）、分镜表和镜头表的行上用方向键换行、Tab 只停一行、弹层关了再落焦点（row-keys.ts）、按钮消失后焦点落到哪（keep-focus.ts）、定高的行只画看得见的（row-window.ts）、量宽度（use-width.ts）、播放时按帧取时间（use-ticker.ts）
src/board.css          分镜表和镜头表共用的行、表头、编号样式，两个插件的 `index.css` 引入
src/copy/              包里的界面文案，中英两份
```

## 用法

- 工程的 `package.json` 依赖 `"@dfs/ui": "workspace:*"`；按文件引入：`@dfs/ui/components/ui/button`、`@dfs/ui/components/item-menu`、`@dfs/ui/lib/language`
- 工程的 `index.css`：`@import "tailwindcss";` 之后 `@import "@dfs/ui/theme.css";`，插件页面再加 `@import "@dfs/ui/plugin-layout.css";`，后面写工程自己的变量和断点
- 用 `lib/host.ts`、`lib/failure.ts` 这类带插件叫法的件时，页面入口先 `setPluginPage(<插件 ID>, <中英叫法>)`；叫法由插件的文案表给，包里不写某个插件的名字
- 插件开发模式的 Vite 要把包的目录加进 `server.fs.allow`（`linkedPackageDir(pluginDir, '@dfs/ui')`）
- 构建时由各工程的 Vite 把用到的部分打进产物，和 `@dfs/contracts` 一样；React 由工程提供（peer），工程的 Vite 里 `dedupe` 掉 `react`、`react-dom`

## 写法约定

- 包里的文件互相用相对路径引用，不用 `@/`（`@/` 在各工程里指工程自己的 `web/src`）；从 coss 拷进来的组件把 `@/` 改成相对路径
- 界面上的字从 `src/copy/` 取，中英两份，不写死中文
- 代码零注释（`src/components/ui/` 除外，改 coss 的地方写注释说明为什么）
- 只放两个以上工程都用的；插件特有的组件留在插件里
