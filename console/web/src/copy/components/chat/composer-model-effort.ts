import { bilingual } from '@dfs/contracts'

export const composerModelEffortCopy = bilingual({
  zh: {
    checkEffort: '发送消息时确认推理强度',
    fastClaude:
      'Fast 模式：输出最快约 2.5 倍，单价更高；订阅全扣用量额度（须先在账号开启），API key 按 Fast 计费；中途开启整段上下文按未缓存 Fast 价重计',
    fastCodex: '快速档：输出更快，消耗更高；ChatGPT 套餐按 2～2.5 倍扣额度，API key 约为标准 2 倍价',
    fastAntigravity: 'Antigravity 不支持快速档',
    fastPi: 'Pi 不支持快速档',
    ultracode: 'Ultracode：更慢、消耗更多 token，订阅更快触及 5 小时或每周上限；Pro 套餐默认未开启',
    noEffort: '此模型不支持推理强度',
    fast: '快速',
    effort: '推理强度',
    default: '默认',
    speed: '速度',
    standard: '标准',
  },
  en: {
    checkEffort: 'Reasoning effort will be checked when you send a message',
    fastClaude:
      'Fast mode: up to 2.5× faster at higher cost. Subscriptions bill to usage credits (enable in account first); API keys use Fast pricing. Enabling mid-chat rebills context uncached',
    fastCodex: 'Fast: faster output at higher cost. Uses 2–2.5× limits on ChatGPT plans, about 2× price on API keys',
    fastAntigravity: "Antigravity doesn't support Fast",
    fastPi: "Pi doesn't support Fast",
    ultracode:
      'Ultracode: slower and uses more tokens, hitting 5-hour or weekly subscription limits sooner. Off by default on Pro',
    noEffort: "This model doesn't support reasoning effort",
    fast: 'Fast',
    effort: 'Reasoning effort',
    default: 'Default',
    speed: 'Speed',
    standard: 'Standard',
  },
})
