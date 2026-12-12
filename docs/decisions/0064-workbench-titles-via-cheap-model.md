# 0064 工作台自己调便宜的模型给对话起标题：只走已有的 Codex 和 Antigravity 接入

- 状态：已采纳
- 日期：2026-12-13

## 背景

对话的标题是第一条消息的第一句，常是一个链接或一句带 `@文件` 的长话，列表平铺（0063）以后更难认。T3 Code 在第一条消息发出时用 `codex exec` 起一个文本生成（便宜的模型、推理强度 low、回 `{title, needsRefinement}`）。这是工作台第一次不为负责人的对话、而是为自己的界面调模型。

## 决定

- 只用 Codex 和 Gemini 两家、各家最便宜的模型（从各家的模型列表里取，不写死型号）。对话本身是 Codex 的用 Codex，是 Antigravity 的用 Gemini，别的用能用的一家、Codex 优先；Claude、Pi 不用
- Codex 走工作台管着的 `codex app-server` 和工作台自己的"用 ChatGPT 登录"：临时会话（`ephemeral`、`threadSource: thread_title`）、只读沙箱、不批准任何东西、不挂工具，`outputSchema` 约束回答；不用 `codex exec`（它读 `~/.codex` 的登录）
- Gemini 在工作台管着的 `agy acp --disable-telemetry` 上开一个临时会话，用负责人自己在 `agy` 里的登录，不另接 API key；不用打印模式（`agy -p`），它关不掉遥测
- 起标题不阻塞发消息；失败、超时、没登录时留规则清理的标题。标题记来源，负责人改过的不覆盖
- 设置里能整体关掉，默认开，说明里写清第一条消息会发给哪一家

## 理由

- 不新增第三方、不新存凭据：两家都是负责人已经接进来、条款核过的官方程序和登录（`research/vendor-terms.md`）
- 跟着对话本身的那家起，大多数时候不多发给任何一方
- 每个对话一到两次、几千 token 的低推理调用，相对一轮剪辑对话的额度可以忽略

## 代价

- 非 Codex、非 Antigravity 的对话起标题时，第一条消息多发给 OpenAI 或 Google 一次
- "最便宜"要按各家列表里的档位认，各家改名或换档时要跟着调规则
- 多了一个后台的模型调用路径，要处理超时、并发和工作台重启
