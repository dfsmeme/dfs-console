import { bilingual } from '@dfs/contracts'

export const composerModelEffortCopy = bilingual({
  zh: {
    fastClaude:
      'Fast 模式：同一模型输出最多快约 2.5 倍，单价更高；订阅登录时不占套餐额度，全部从用量额度（usage credits，需先在账号中开启）扣除；使用 API key 时按 Fast 价格计费；对话中途首次开启时，整段上下文按 Fast 的未缓存价格重新计费',
    fastCodex:
      '快速档：同一模型输出更快，消耗更多额度；使用 ChatGPT 套餐时按标准的 2～2.5 倍扣除套餐额度或额度点数；使用 API key 时按快速档单价（约为标准的 2 倍）计费',
    fastAntigravity: 'Antigravity 不支持快速档',
    fastPi: 'Pi 不支持快速档',
    ultracode:
      'Ultracode：本轮由 Claude Code 自行规划工作流、编排多个子代理完成；每个请求消耗更多 token，速度更慢；使用订阅时更快触及 5 小时或每周用量上限；Pro 套餐默认未开启工作流',
    noEffort: '此模型不支持推理强度',
    fast: '快速',
    effort: '推理强度',
    default: '默认',
    speed: '速度',
    standard: '标准',
  },
  en: {
    fastClaude:
      "Fast mode: the same model writes up to about 2.5× faster at a higher price. With a subscription it doesn't use plan limits and is billed entirely to usage credits (turn them on in your account first). With an API key it's billed at Fast pricing. Turning it on mid-chat rebills the whole context at the uncached Fast price",
    fastCodex:
      "Fast: the same model writes faster and uses more credits. With a ChatGPT plan it uses 2–2.5× the standard plan limits or credits. With an API key it's billed at the Fast price (about 2× standard)",
    fastAntigravity: "Antigravity doesn't support Fast",
    fastPi: "Pi doesn't support Fast",
    ultracode:
      'Ultracode: Claude Code plans the workflow itself and coordinates several subagents for this turn. Each request uses more tokens and runs slower. With a subscription you hit the 5-hour or weekly limits sooner. Workflows are off by default on the Pro plan',
    noEffort: "This model doesn't support reasoning effort",
    fast: 'Fast',
    effort: 'Reasoning effort',
    default: 'Default',
    speed: 'Speed',
    standard: 'Standard',
  },
})
