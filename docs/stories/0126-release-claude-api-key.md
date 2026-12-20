# 0126 发布版里 Claude 只走用户自己的 API key 或云厂商

- 状态：已实现
- 步骤：11 发布
- 相关：0128（日用桌面沿用发布版登录限制，决策 0071）、改 0008（Claude 的登录不再只沿用终端里的 `claude auth login`）、改 0015（设置页的 Claude 分区）；`decisions/0057`、`0026`，`research/vendor-terms.md` 的"公开发布"

## 场景

负责人要把工作台发给一位也做科技视频的朋友。朋友本机的 `claude` 登着自己的 Max 订阅，装好工作台就能直接聊，用的是订阅额度。Claude 的合规页写着用 Agent SDK 做产品的开发者要用 API key，不得替用户走订阅额度：程序一发出去，这样用就越过了条款。负责人另有个人从源码构建的普通自用版，需要保留订阅。

## 要做成的事

发布版和从 main 安装的日用桌面里，Claude 只能用用户自己填的 API key，或 Bedrock、Vertex、Foundry；普通自用版照旧能用订阅。

## 验收

- 打包变量决定这份能不能用 Claude 订阅（`decisions/0057`）：发布版和日用桌面关着，判断订阅的代码路径不进包，界面、设置、运行时的环境变量都打不开；普通自用版构建开着，行为和现在一样
- 发布版的设置页 Claude 分区：填 API key（按敏感值存在本机，不回显全文），或选 Bedrock、Vertex、Foundry 并填它们要的配置；工作台开会话时把这些交给原版 `claude`，不读、不改 `claude` 自己存的登录
- 发布版发现本机的 `claude` 走的是订阅登录（`init.account` 有套餐、`apiKeySource` 是 `none`）而工作台没配 key 或云厂商时，不开会话：对话里和设置页写明"Claude 需要 API key 或云厂商"，带去设置的链接
- 配了 API key 时，即使本机 `claude` 登着订阅，也只用 API key：设置页的账号一栏写"API key"，不写订阅的套餐
- 子对话、编排、爬坡开的 Claude 会话照同样的规矩
- 普通自用版、发布版各用一份临时数据目录实测：发布版没 key 时拦下、填 key 后能聊、换成 Bedrock 能聊（有条件就测，没有就写明没测）；普通自用版用订阅能聊。API key、Bedrock、Vertex、Foundry 都没有真实测过，等有 key 再补测
- 0008、0015 的正文、`specs/console.md` 的 Claude 一节跟着改

## 不做

- 在工作台里登录 Claude 账号、替用户申请 key
- 写信问 Anthropic 订阅能不能用（`decisions/0057`）
- 别的 provider（Codex 见 0127；Antigravity、Pi 维持）

## 待定

- 无
