# AGENTS

面向 TikTok 科技博主的视频生产控制台。

## 仓库地图

| 目录 | 内容 |
|---|---|
| `docs/` | 需求、用户故事、架构、术语、决策、功能设计 |
| `console/` | 工作台（核心）：对话、配对、插件的启动和转发 |
| `desktop/` | 桌面程序：Electron 外壳（窗口、托盘、只开一个、拉起工作台的服务；或当客户端连别的电脑上的工作台）和打包成安装包的脚本，含自用版常驻服务包（`stage:server`）和自用通道的发包（`publish:server`） |
| `plugins/` | 各插件，每个是独立工程；现在有剪辑 `editor`（跟着项目）、素材 `assets`（全局）、分镜表 `storyboard`（跟着项目，管文案、分镜和整份的风格）、镜头表 `shotlist`（跟着项目，管镜头、关键帧和动效）和风格 `styles`（全局，风格库） |
| `packages/contracts/` | 工作台和插件共用的约定：ID、事件、清单、接口描述 |
| `packages/ui/` | 工作台和插件页面共用的界面件：coss 组件、主题、右键菜单、语言等通用小件 |
| `packages/plugin-server/` | 插件服务端共用的：鉴权、路径、事件流、启动、给助手的语言 |
| `packages/updater/` | 桌面程序和常驻服务共用的更新件：签名清单、查版记录、续传下载、库的快照和兼容判断 |
| `scripts/` | 仓库级的检查脚本和各工程 vitest 共用的 `test-tmpdir.ts`；`public/` 是公开仓库的导出、发布前扫描和排除规则（`docs/release.md`） |
| `references/` | 参照的源码：T3 Code、旧的 planner、Sentry 的前端（只取界面相关的目录）；不进 git，只读，不在里面安装和运行 |

根目录是 pnpm workspace：`pnpm install` 一次装好所有工程的依赖，`pnpm lint`、`typecheck`、`build`、`test` 跑所有工程。每轮 vitest 的 `TMPDIR` 指到自己的 `dfs-test-run-*` 目录，跑完整个删掉；测试建的临时目录要自己删（故意锁住的先放开权限），剩下的会被列出来并让这轮测试失败。各工程有自己的依赖、脚本和 AGENTS.md，独立启动，互不引用代码，只共用 `packages/` 里的包（`docs/decisions/0027`、`0059`）。工作台和插件用到的视频工程在仓库外，见 `docs/architecture.md`。

工作台和插件的界面平常读各自 `pnpm build` 的产物：改了界面，不开开发模式（`DFS_CONSOLE_DEV=1`）时要先 `pnpm build` 再重启工作台才看得到（`docs/architecture.md` 的"插件界面的加载"）。

## 查文档

- **要做什么**：当前步骤见 `docs/requirements.md`，每条故事在 `docs/stories/`
- **命名**：代码和接口用英文名，界面用中文名，对照表在 `docs/glossary.md`
- **业务划分**：插件、实体、关联 → `docs/business-architecture.md`
- **边界**：工程、接口、部署、远程访问、约束 → `docs/architecture.md`
- **取舍原因** → `docs/decisions/`；状态是"搁置"的是原型阶段的决定，不约束现在的设计
- **模块设计** → `docs/specs/`（故事确认后写）
- **文档维护规则**（放哪、怎么写、决策记录格式）→ `docs/README.md`

## 必须遵循

- **故事先行**：用户提出需求时，先查 `docs/stories/` 里已有的故事：是对旧故事的改进，就改那条故事，状态改回"草稿"；是全新的需求，就新建一条故事。只实现状态是"已确认"的故事，不顺手做故事以外的功能。实现中发现故事要改，先改故事、找负责人确认，再改代码。写法见 `docs/stories/README.md`
- **合规**：只在第三方的使用条款之内工作，违反条款的功能不做。接入模型厂商、平台等第三方之前，先按 `docs/research/vendor-terms.md` 核对并更新；代码不读、不存、不转发第三方账号的凭据，只驱动官方原版程序或用 API key。动 agent 接入、远程访问之前，先按 `docs/research/t3code.md` 看 T3 Code 的变化
- **两种语言**：界面上的字和给助手的字（`agent/`、`skills/`、`agent-text/`）都有中英两份，一起改；规矩见 `docs/specs/ui.md` 的"两种语言"和 `docs/specs/console.md` 的"给助手的说明"
- **命名**：出现新的领域概念时，先在 `docs/glossary.md` 定下中英文名，再写代码
- **验证**：交付前在改动所在工程运行 `pnpm lint` 和 `pnpm build`，全部通过；改了界面要截图检查亮色和暗色两种主题，控制台没有报错（截图方法见该工程的 AGENTS.md）；再拿真实的视频工程把故事的验收逐条过一遍
- **决策记录**：`docs/decisions/` 记录的是当时的选择和理由，可以调整；调整涉及其中的原则时，同步更新决策记录（格式见 `docs/README.md`）
- **文档同步**：工程结构或边界变化时更新 `docs/architecture.md`；"待定"项定下后移入正文
