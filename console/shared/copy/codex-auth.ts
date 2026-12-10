import { bilingual } from '@dfs/contracts'

export const codexAuthCopy = bilingual({
  zh: {
    signedOut: 'Codex 未登录',
    loginLost: 'Codex 的登录失效了',
    keyRejected: 'OpenAI 不接受设置里的 API key',
    usageLimit:
      'ChatGPT 套餐的用量到上限了：可能是你在 ChatGPT 设置里给这个应用定的上限，也可能是套餐本身的，到 ChatGPT 的用量页查看（Manage usage）',
    expiredMidTurn:
      'Codex 的登录在这一轮中途过期了：ChatGPT 的令牌一小时有效，这一轮跑得比它长；重新发送会先续期再接着做，工作台不自动重来',
    keyRejected401: 'OpenAI 不接受设置里的 API key（401）：请在设置的 Codex 分区换一个',
    switched: '这个对话原来用的是别的登录方式，已在 Codex 里接到现在的登录上继续，之前的内容都带上了',
  },
  en: {
    signedOut: 'Codex is not signed in',
    loginLost: 'Codex sign-in expired',
    keyRejected: "OpenAI doesn't accept the API key in Settings",
    usageLimit:
      "The ChatGPT plan's usage limit was reached. It may be a limit you set for this app in ChatGPT settings, or the plan's own. Check the usage page in ChatGPT (Manage usage)",
    expiredMidTurn:
      "The Codex sign-in expired during this turn: ChatGPT tokens last an hour and this turn ran longer. Sending again renews it first and continues. The console doesn't retry automatically",
    keyRejected401: "OpenAI doesn't accept the API key in Settings (401). Change it under Settings › Codex",
    switched:
      'This thread used another sign-in method before. It continues in Codex with the current sign-in, and the earlier content is carried over',
  },
})
