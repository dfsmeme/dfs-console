# 需求概要

## 定位

面向 TikTok 科技类博主的视频生产控制台。覆盖热点 → 选题 → 视频制作 → 备好发布材料。不自动发帖、不报名活动，也不做账号跟踪，发布由负责人自己去平台做（`decisions/0028`、`0077`）。核心是让助手用代码做画面，能预览、修改和出片（`decisions/0025`、`0072`）。

## 做法

- **一步一步扩**：一次做一小步，做完拿真实的视频用一遍，再决定下一步
- **故事先行**：按[故事维护规则](stories/README.md)查重、写清当前步骤的验收，需求明确就推进。产品决定留在仓库里，不提前给后面的步骤写故事
- **能用，不演示**：交付能打开真实视频工程、调用真实模型的正式产品。日常改动按[影响范围验证](../AGENTS.md#验证与合并)，模拟结果不代替明确要求的实测。界面上拿不准的问题用一次性的试验回答，答完就删
- **守条款**：只在第三方的使用条款之内工作，违反条款的功能不做（`research/vendor-terms.md`）

## 视频现在怎么做

一条视频是一个项目，项目目录里放一份视频工程：新建的是一个网页，画法由助手按内容定（`decisions/0072`），已有的 Remotion、HyperFrames 工程照常用。引擎和工程目录只从 `.dfs/project.json` 读（故事 0106）。分镜表管编导：一个个分镜写口播、画面描述和配图素材；镜头表管画面：按整片的口播切镜头，不受分镜边界限制，每个镜头一张 HTML 画面稿（关键帧），怎么动写成挂在镜头上的动效（`decisions/0058`，故事 0153）。负责人看一眼画面、在会话里说一句、再看，助手改代码；录音几乎都是真人的。工作台只依赖引擎自己的东西，不带模板，不和工程约定文件格式（`decisions/0049`）。

## 步骤

| 步 | 做成什么 |
|---|---|
| 1 剪辑 | 剪辑插件单独就能用：打开一个视频工程，选合成，播放、逐帧看；代码改了马上看到，出错时看得到错在哪 |
| 2 工作台 | 配对设备；侧栏切换会话、插件和设置，会话旁边的工作面板里开剪辑；助手改当前项目的代码，预览跟着变，看得到改了什么，不满意能退回；在[工作记录](stories/0053-readable-work-log.md)里查看 Codex 原生生图结果；从[会话菜单](stories/0060-context-menus-conversation.md)在本机定位生成的文件；回复后可选用[下一句建议](stories/0227-composer-predictions.md) |
| 3 新建视频 | 填个名字就建好项目和空白视频工程，不选也不装框架；先写分镜（`decisions/0072`） |
| 4 指给助手看 | 在预览里点中一个元素，写一句怎么改交给助手，带上它在代码里的位置、当前帧和截图 |
| 5 版本 | 看历史、比较两版、回到某一版 |
| 6 出片 | 渲染成片，看进度和结果 |
| 7 素材 | 素材来源按下表推进。录屏、录音、实拍可保留在原位置或复制到素材库，电脑和手机上都能传、找、看；视频工程按 ID 用素材，打开时自动拉到本机 |
| 8 走通 | 从新建一个项目走到出片：从想法、脚本还是素材开始都行，怎么走由负责人在会话里定；镜头带 HTML 画面稿，改了看得出画面跟没跟上（`decisions/0047`、`0048`、`0049`） |
| 9 风格 | 风格是一整套资料加工作台用法，放进全局的风格库；项目的分镜表挑一套主风格，从拆分镜到出片每个环节照它做（`decisions/0052`） |
| 10 爬坡 | 做好的样片和分镜能多轮提升：一个改、另一个评，每轮留版本和证据，能量化的由工具查，负责人挑一轮合回或逐条采纳 |
| 11 发布 | 公开发布中英文桌面程序，每人用自己的账号和密钥。本机项目可选择[工作台登录或本机 Codex 登录](stories/0127-codex-sign-in-with-chatgpt.md)。每台电脑安装一次，可独立工作，也可逐台互连。保留浏览器、命令行和无界面部署。支持个人修改。 |

当前做步骤 11 和下面的创作流程，后续再接录制等插件（`business-architecture.md`）。正式发布见 [发布流程](release.md)，多机与个人定制的取舍见 [决策提议 0067](decisions/0067-peer-consoles-and-personal-changes.md)。

## 创作流程

一条视频从线索到发布材料按下表走，每一环都能单独进、手动改，后一环读前一环改后的成果。前一环没有时后一环照常能用（故事 0231）。负责人可以在浏览器、桌面程序或 [Codex 的侧栏](stories/0232-codex-sidebar-console.md)里做。也可以在 [Codex 的对话](stories/0240-codex-native-video.md)里说一句，让它改选定的项目。

| 环节 | 在哪 | 故事 |
|---|---|---|
| 01 线索 | 选题 | [0228](stories/0228-daily-leads.md) |
| 02 选题、商单和大纲 | 选题 | [0229](stories/0229-topic-outlines.md) |
| 03 资料和实测 | 选题 | [0230](stories/0230-topic-research.md) |
| 04 口播文案 | 暂不做生成、改写和比稿。已有稿件照旧贴进分镜表 | |
| 05 分镜、动效和剪辑 | 分镜表、镜头表、剪辑 | [0235](stories/0235-vibe-motion.md)，缺的画面 [0239](stories/0239-generated-visuals.md) |
| 06 导出剪映工程 | 剪辑 | [0236](stories/0236-jianying-draft.md) |
| 07 封面 | 剪辑的出片记录 | [0237](stories/0237-video-covers.md) |
| 08 标题、标签和平台活动 | 剪辑的出片记录 | [0238](stories/0238-publishing-preparation.md) |

## 步骤 7 的素材来源

| 阶段 | 目标与故事 | 进度 |
|---|---|---|
| 一 | 统一添加 [0029](stories/0029-asset-library.md)、来源树与筛选 [0175](stories/0175-organize-asset-library.md)、批量关联 [0223](stories/0223-link-library-assets.md) | 已实现，沿用 [0073](stories/0073-upload-into-references.md)、[0165](stories/0165-uploads-in-workbench.md)、[0204](stories/0204-add-to-project-on-use.md)、[0209](stories/0209-assets-across-machines.md)、[0210](stories/0210-assets-follow-project.md) |
| 二 | 原位置只读与增量更新 [0224](stories/0224-watch-asset-source.md)、转托管与清理 [0225](stories/0225-archive-asset-source.md) | 已实现 |
| 三 | 跨机选用和按项目准备离线使用 [0226](stories/0226-offline-project-assets.md) | 已实现 |
| 四 | 从目录建项目 [0019](stories/0019-create-project.md)、助手分层选材 [0097](stories/0097-agent-sees-all-assets.md) | 已实现 |

## 步骤 11 的验收顺序

以「新品演示」为例，在 Mac 操作，Linux 跑助手，Windows 保存工程和出片。三种角色可以在同一台、两台或三台电脑上。下面是同一步里的验收顺序，各故事分别跟踪进度。

| 顺序 | 要验的结果 | 故事 |
|---|---|---|
| 1 联调 | 开发时反复试改动，既能用浏览器，也能用真实设备，无须每次重装 | [Linux 三实例](stories/0212-isolated-consoles.md) · [Windows 真机](stories/0213-windows-dev-instance.md) · [Mac 客户端](stories/0214-mac-dev-client.md) · [真实助手](stories/0215-remote-test-session.md) |
| 2 互连 | 一次安装，逐台相连，双方各自授权，能同时使用本机和远端 | [安装与命令行](stories/0216-one-desktop-install.md) · [添加电脑](stories/0129-desktop-client.md) · [项目授权](stories/0205-grant-remote-project.md) |
| 3 协作 | 分别选助手和项目，委托时按本轮卡片交接项目素材，Mac 合盖后工作继续，重连不重复执行 | [会话隔离](stories/0206-codex-remote-session-isolated.md) · [选择助手和项目](stories/0217-choose-agent-and-project.md) · [执行端断线、恢复与版本核对](stories/0211-remote-disconnect-revoke-version.md) · [操作端离线](stories/0218-offline-initiator.md) · [收件箱](stories/0190-inbox.md) |
| 4 个人定制 | 用户能在使用中修正行为并保留修改，底层安全机制始终受保护 | [修改与恢复](stories/0222-personal-change-recovery.md) · [界面](stories/0219-personal-ui.md) · [交互](stories/0220-personal-interactions.md) · [后台业务](stories/0221-personal-business-rules.md) |

首轮联调只验证变更能在对应设备上试用。三机共同完成一个任务需另过协作验收。个人修改跟随启用它的电脑，和联调分发、正式升级分别验收。

## 技术约束

- Web 界面，由桌面程序（Electron）拉起本机的服务；服务也能不带界面单独跑（`decisions/0057`）
- 全部用 TypeScript：工作台和插件的前后端（`decisions/0029`）；界面用 React
- 视频合成与渲染：网页按时间定位，本机 Chrome 逐帧画、FFmpeg 编码（`decisions/0072`）；已有的 Remotion、HyperFrames 工程用各自的渲染。一个项目同时只用一份工程（`decisions/0050`）
