# plugin-server

插件服务端共用的：鉴权、路径、事件流、启动、给助手的语言（`docs/decisions/0059`）。内部包，不承诺接口稳定。只放两个以上插件都用的；插件特有的服务端逻辑（存储、派生、工具）留在插件里，页面用的在 `packages/ui`。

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
src/auth.ts            鉴权，唯一的入口：单独运行时令牌换 Cookie（名字 `dfs-<插件>-<端口>`）、写请求查 Origin；由工作台启动时只认插件令牌；WebSocket 升级同样；`AuthConfig` 带插件的 ID 和名字（拒绝的说明以名字开头）
src/database.ts        SQLite 开库、核验备份、事务迁移和只迁库的启动入口，写库的事务；路径和版本见 updater 的 formats.ts
src/routing.ts         去掉前缀、分路径、开发模式 Vite 允许读的目录、从别的机器来的请求（`isRemoteRequest`，只看 `X-Forwarded-Host`）
src/config.ts、project-files.ts  插件数据与缓存目录、工作台地址；项目前缀与本地清单、工程识别、项目内文件和列表
src/host-client.ts、media.ts  带插件令牌调工作台和别的插件（HostApi，超时由调用方给）；经工作台问素材库、转发图片和媒体；读工程和素材库的文件、定格、缩图，截图时区分暂缺和真缺
src/testing.ts、test-media.ts、test-agent.ts  测试用的临时目录、假素材库和缩图；在各插件的入口分别检查媒体路由、清单和双语工具
src/records.ts、owners.ts、turns.ts  一轮的归属与记录的差别、冲突和合并、按归属记撤销和经过；各插件决定顺序字段和如何还原顺序
src/project-store.ts    按项目存的整份内容、逐条版本、助手每轮的改动、看过的版本和素材名；表名由插件给，库、结构和怎么读内容留在插件
src/render-files.ts     工作台和剪辑共用的出片目录、项目归属和接管路径核对
src/new-video.ts        工作台新建项目和剪辑另建工程共用的空白网页工程
src/render-browser.ts   截帧、检查和出片用的浏览器怎么找，上手检查也用它
src/front.ts           插件的请求入口：先过鉴权再去前缀，`api` 经写保护交给插件，`mcp` 给助手，其余是页面；WebSocket 升级分给事件流或热更新
src/events.ts          进程里的事件：订阅、发布，按插件自己的事件类型
src/dev-pages.ts       开发模式的插件页面：新打开的用打好的包，源码变了通知开着的页面刷新，其余交给 Vite
src/dev-bundle.ts      这份包什么时候能用、重新打、按源码签名存下来
src/event-socket.ts    事件流（/api/events）的 WebSocket：先发当前状态再推变化、心跳；升级先过鉴权，再分给事件流或 Vite 的热更新
src/ops.ts             逐条修改用的小件：取字段、校验、起新 ID 和出错的写法；有哪些操作由插件定
src/range.ts           请求里的 Range 怎么读，素材和剪辑发文件时用
src/mcp.ts             给助手的工具：每个请求起一次应答（answerMcp），文字、JSON 和出错的结果，不收多余参数的工具声明（tool）
src/launch.ts          入口：工作台以只清理的方式起时（`DFS_PLUGIN_DELETE_ONLY`）进插件的 delete-only.ts，平时进 main.ts
src/project-delete.ts  删除接口校验；只清理时按前缀取项目 ID，鉴权后交给插件自己的接口，不打开项目目录
src/file-actions.ts    文件菜单项的接口（fileActionsRoute）：查状态、开始、看进度、停止
src/items.ts           项目内容的接口（itemsRoute）、谁在用的接口（itemUsesRoute）和"内容变了"的通知（itemsNotice）
src/collections.ts     收藏和合集：建改删、加入移出、每个的标记，表由插件自己建，告诉它表名和哪些 ID 还在
src/agent-language.ts  给助手的语言：请求带 `x-dfs-agent-language` 时放进 `AsyncLocalStorage`，`copyOf` 等不传语言时用它
src/copy/              拒绝和合集出错的说明，中英两份
```

## 用法

- 插件的 `package.json` 依赖 `"@dfs/plugin-server": "workspace:*"`；按文件引入：`@dfs/plugin-server/auth`、`@dfs/plugin-server/event-socket`
- 插件在 `server/plugin.ts` 定自己的 ID 和名字（`PluginIdentity`），建 `AuthConfig` 时带上
- 直接导出 TypeScript 源码；开发时 tsx 直接跑，发布版由各插件的服务端打包一起打进去，第三方的包不打进去、从插件的 `node_modules` 找，所以用到这个包的插件的 `dependencies` 要有 `ws`，自己也声明 `zod` 等共用包要的依赖时，版本范围和共用包写一样（`desktop/scripts/bundle-plugin.test.ts` 核对），不然装好的插件会用另一个版本跑共用代码

## 写法约定

- 代码零注释，含义靠命名
- 说明的字从 `src/copy/` 取，中英两份，不写死中文
