# 0127 Codex 改用"用 ChatGPT 登录"或 API key

- 状态：已实现
- 步骤：11 发布
- 相关：改 0008（Codex 不再沿用终端里 `codex login` 的登录）、改 0015；`decisions/0057`、`0026`，`research/vendor-terms.md` 的"公开发布"

## 场景

朋友装好工作台想用 Codex。现在工作台启动官方 `codex app-server`，沿用他在终端里 `codex login` 的登录。OpenAI 的 app-server 页写着本地、开源的应用"can continue using"这种认证，但建议迁到"用 ChatGPT 登录"；工作台要发布出去，就照官方给开源应用的那条路走：用户在 OpenAI 的页面授权，额度上限由他自己在 ChatGPT 设置里定。

## 要做成的事

工作台里的 Codex 用"用 ChatGPT 登录"或用户自己的 API key；不再依赖终端里的 `codex login`。自用版和发布版一样，自用版也不保留终端的登录。

## 验收

- 设置页 Codex 分区：照 OpenAI 的界面要求放"Continue with ChatGPT"按钮（官方的文字和样式），在系统浏览器里打开 OpenAI 的授权页，授权完回到工作台显示邮箱和套餐；或者填 API key（按敏感值存）。能管理几个账号的登录（列出、删掉），照官方要求；不做一键切换
- 照 OpenAI 给开源应用的流程注册（动态注册，`agent_name_hint` 和 app-server 的 `clientInfo.name` 一致），令牌存在本机数据目录、按敏感值对待（0600，不进日志、不回给页面），经 `ACCESS_TOKEN` 交给 `codex app-server`；令牌一小时过期，在两轮之间续期（重启 app-server 再接着对话），一轮跑过一小时中途失效时写明原因、不自动重来；app-server 用工作台自己的一个 `CODEX_HOME`（不放 `auth.json`；和官方 CLI、桌面版只共用配置和会话记录，状态库和锁是工作台自己的，0163），不读、不写、也用不到 `~/.codex` 里的登录；模型目录用官方 CLI 缓存的副本（0149）
- 退出登录：删掉本机存的令牌，正在开着的 app-server 停掉，下一次发消息时写明要先登录
- 授权被撤销、令牌刷新失败时，对话里写明"Codex 的登录失效了"，带去设置的链接；不自动反复重试
- 用户在 ChatGPT 设置里定的额度用完时，照 app-server 报的错写明，不当成工作台出错
- 实测：在临时数据目录里用 ChatGPT 登录走一遍（登录、聊一轮、重启工作台还登着、退出），API key 也走一遍；用完退出、撤销授权
- 0008、0015 的正文、`specs/console.md` 的 Codex 一节、`research/vendor-terms.md` 跟着改

## 不做

- 在工作台里查额度、用量
- 多账号一键切换

## 待定

- 无
