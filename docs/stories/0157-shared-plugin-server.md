# 0157 插件服务端的通用件只留一份代码

- 状态：已实现
- 步骤：11 发布
- 相关：0152（界面共用包）；`decisions/0027`

## 场景

事件流的服务端（`event-socket`、`events`）在四个插件里各一份，`agent-language` 四份，`routing` 三份，`launch` 两份，鉴权中间件也是照剪辑的抄。改一次心跳或者鉴权的规矩，要在三四个插件里各改一遍，漏一个就是一个插件的连接行为不一样。

## 要做成的事

插件服务端共用的事件流、路由、启动、给助手的语言、鉴权只有一份，在 `packages/plugin-server` 里；改一次，各插件一起变。插件的接口和行为不变。

## 验收

- `packages/plugin-server` 里有事件流（`event-socket`、`events`）、`routing`、`launch`、`agent-language`、鉴权中间件；各插件里重复的删掉，都从包里引用；重复的测试只留包里一份
- 各插件原来的差异逐个决定并进包里还是丢掉，列在实现报告里
- 插件由工作台启动和单独 `pnpm dev` 两种方式下：令牌鉴权、Cookie、Origin 检查、WebSocket 升级、事件流的先发状态再推变化和心跳照旧
- 各插件单独 `pnpm dev`、`pnpm build` 照常；发布版 `pnpm stage --edition release` 和打包（Linux）通过，启动能用；全仓 lint、typecheck、build、test 通过

## 不做

- 页面端的共用件：0152
- 插件特有的服务端逻辑（存储、派生、工具）

## 待定

- 无
