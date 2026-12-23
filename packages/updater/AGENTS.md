# updater

桌面程序、工作台和插件共用的更新模块（`docs/decisions/0057`、`0066`）：查版的频率和退避、签名清单、续传下载、库的版本和兼容判断、换版前的快照。只放两边都用的；桌面特有的（AppImage 和 Windows 怎么换、托盘和弹窗）留在 `desktop/`，常驻服务怎么换版留在 `console/server/server-update/`。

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
src/envelope.ts         签名信封：规范化 JSON、Ed25519 签和验（签名前缀带格式名，桌面清单和服务包清单互不认）、公钥编号和指纹、有效期、序号和回放
src/version.ts          语义版本号的比较
src/check-record.ts     查版的记录：每天一次加随机数、5 分钟复用、限流和退避、保留上次有效结果；存成 JSON
src/download.ts         读清单（大小上限、按状态码分失败的种类）、下载：`.part` 加 Range/If-Range 续传，下完核对大小和 sha256
src/errors.ts           失败的种类和说明
src/updater.ts          Updater：定时查、下载、状态（`UpdateState`）；清单从哪读、怎么解由 `ReleaseSource` 给
src/server-manifest.ts  自用通道的服务包清单（server-v1.json）：格式、签名、版本加构建号比新旧、通道目录里的包
src/file-fetch.ts       读本地目录的 Fetch：file:// 地址，带 Range、If-Range、ETag
src/data.ts             数据目录里的库：版本、换版前后兼不兼容、SQLite 在线备份的快照
src/data-lock.ts        数据目录独占锁和进程存活检查
src/formats.ts          插件库的相对路径、版本和结构检查，改库格式时与各插件的迁移一起维护
src/store.ts            更新用的 JSON 记录：读出对象、先写临时文件再换上去
src/maintenance.ts      凌晨维护：时段、忙时顺延、每次的结果
src/tar.ts              试用包文件的写入、列出和解开，不认往上跳的路径
src/upgrade.ts          已有库清单、升级前快照和恢复检查，CONSOLE_FORMAT 与工作台最新版同步
src/copy/               说明的字，中英两份
```

## 写法约定

- 代码零注释，含义靠命名
- 直接导出 TypeScript 源码，按文件引入（`@dfs/updater/envelope`），由用它的工程打包
- 说明的字从 `src/copy/` 取，中英两份
