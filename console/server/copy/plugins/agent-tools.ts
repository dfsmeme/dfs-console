import { bilingual } from '@dfs/contracts'

export const agentToolsCopy = bilingual({
  zh: {
    badToken: '工具令牌不对：只有工作台开的会话能用插件的工具',
    noTools: '没有这个插件的工具',
    startFailed: (message: string | number | null | undefined) => `插件起不来，它的工具暂时用不了：${message}`,
    notRunning: (value: string | number | null | undefined) => `插件没有运行，它的工具暂时用不了${value}`,
    tooLarge: '请求太大',
    reason: (reason: string | number | null | undefined) => `：${reason}`,
  },
  en: {
    badToken: 'Invalid tool token: only chats opened by the console can use plugin tools',
    noTools: 'This plugin has no tools',
    startFailed: (message: string | number | null | undefined) =>
      `The plugin can't start, so its tools are unavailable: ${message}`,
    notRunning: (value: string | number | null | undefined) =>
      `The plugin isn't running, so its tools are unavailable${value}`,
    tooLarge: 'Request too large',
    reason: (reason: string | number | null | undefined) => `: ${reason}`,
  },
})
