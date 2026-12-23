import { bilingual } from '@dfs/contracts'

export const generateCopy = bilingual({
  zh: {
    unavailable: '没有可用的 Codex 或 Antigravity，请在设置里登录后重试',
    unattended: '没有用户操作时，只在 Codex 使用 API key 时自动生成',
    busy: '上一次生成还没结束',
    badReply: '助手返回的内容读不出来',
  },
  en: {
    unavailable: 'No Codex or Antigravity is available. Sign in from Settings and retry',
    unattended: 'Without a user action, content is generated only when Codex uses an API key',
    busy: 'The previous generation is still running',
    badReply: 'The assistant returned content that cannot be read',
  },
})
