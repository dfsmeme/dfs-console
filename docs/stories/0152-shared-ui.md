# 0152 五个界面的弹框、菜单、提示只留一份代码

- 状态：已实现
- 步骤：11 发布
- 相关：0059（右键菜单）、0131（英文界面）、0151（全屏）、0157（服务端共用件）；`decisions/0027`、`decisions/0037`；`specs/ui.md`

## 场景

切到英文界面，在素材库里打开一张素材的详情弹框，读屏念出来的关闭按钮还是中文"关掉"；分镜也是"关掉"，工作台、剪辑、风格是"关闭"。工作台菜单里"相邻两行间隔 2px"漏了子菜单行，素材的没漏；提示、右键菜单碰到窗口边怎么让开，几个插件各不一样。原因是 coss 组件和十几个通用小件在五个工程里各拷一份（`components/ui/` 五份约 2.5 万行，一模一样的 221 个文件），改一处要手抄三四遍，漏一处就多一种样子。

## 要做成的事

工作台和四个插件的界面组件、通用小件只有一份，在 `packages/ui` 里；改一次，五个界面一起变。界面的样子和行为不变，只把已经走样的地方对齐。

## 验收

- `packages/ui` 里有：coss 组件（以工作台那份为底，并进各插件加的 `collisionBoundary`、`collisionPadding`、`collisionAvoidance` 和分镜的 `openAt`）；`item-menu`、`use-context-menu`、`context-menu`、`theme-provider`、`loading-delay`、`host-modal`、页面端的 `event-socket`、`language`、`clipboard`、`file-drop-guard`、`path-pieces`、`path-text`、`error-text`、`area-loading`、`cn`、全屏（0151 的 hook 和按钮）；主题变量和基础样式。五个工程的 `components/ui/` 和这些小件删掉，都从包里引用；重复的测试只留包里一份
- 插件特有的组件（时间线、分镜表、波形……）留在插件里；各工程原来的差异逐个决定并进包里还是丢掉，列在实现报告里
- 迁移前后，五个界面的弹框、菜单、右键菜单、提示，亮色、暗色、宽屏和手机宽度各截一遍，看起来一样；只有已经对齐的差异有变化
- 弹框、侧滑的关闭按钮：中文界面一律叫"关闭"，英文界面读屏念英文；包里没有写死的中文
- 各工程的 Tailwind 能扫到包里的类名，没有样式丢失
- 剪辑的 Remotion 预览和出片正常，页面里只有一份 React；`dist/remotion` 照常打包
- 各插件单独 `pnpm dev`、`pnpm build` 照常；发布版 `pnpm stage --edition release` 和打包（Linux）通过，启动能用；全仓 lint、typecheck、build、test 通过
- 分批合：素材和风格、分镜和工作台、剪辑；每批合之前截图对比

## 不做

- 服务端的共用件：0157
- 对外承诺包的接口、写对外文档，给第三方插件用
- 借机改样子、加新组件

## 待定

- 无
