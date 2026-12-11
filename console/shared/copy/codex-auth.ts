import { bilingual } from '@dfs/contracts'

export const codexAuthCopy = bilingual({
  zh: {
    signedOut: 'Codex 未登录',
    loginLost: 'Codex 登录已失效',
    keyRejected: 'OpenAI 不接受设置里的 API key',
    usageLimit:
      'ChatGPT 套餐用量已达上限：可能是 ChatGPT 设置里为应用设的上限，也可能是套餐本身上限，到 ChatGPT 用量页查看（Manage usage）',
    expiredMidTurn:
      'Codex 登录在本轮中途已过期：ChatGPT 令牌一小时有效，本轮耗时超过一小时；重新发送会先续期再继续，工作台不自动重试',
    keyRejected401: 'OpenAI 不接受设置里的 API key（401）：请在设置的 Codex 分区换一个',
    switched: '这个对话原用其他登录方式，已在 Codex 接入当前登录继续，之前内容已保留',
  },
  en: {
    signedOut: 'Codex is not signed in',
    loginLost: 'Codex sign-in expired',
    keyRejected: "OpenAI doesn't accept the API key in Settings",
    usageLimit:
      "The ChatGPT plan's usage limit was reached. It may be a limit set for this app in ChatGPT settings, or the plan's own. Check the usage page in ChatGPT (Manage usage)",
    expiredMidTurn:
      "The Codex sign-in expired during this turn: ChatGPT tokens last an hour and this turn ran longer. Sending again renews it first and continues. The console doesn't retry automatically",
    keyRejected401: "OpenAI doesn't accept the API key in Settings (401). Change it under Settings › Codex",
    switched:
      'This chat used another sign-in method before. It continues in Codex with the current sign-in, and the earlier content is carried over',
  },
})
