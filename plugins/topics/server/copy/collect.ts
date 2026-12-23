import { bilingual } from '@dfs/contracts'

export const collectCopy = bilingual({
  zh: {
    needConsole: '初筛需要从工作台打开选题',
    badScreening: '助手返回的初筛结果不完整',
    http: (status: number) => `来源返回 ${status}`,
    tooLarge: '来源内容超过 8 MB',
    notFeed: '这个地址不是 RSS 或 Atom',
    timeout: '来源响应超时',
    unreachable: '无法连接来源',
  },
  en: {
    needConsole: 'Open Topics from the console to screen leads',
    badScreening: 'The screening result from the assistant is incomplete',
    http: (status: number) => `The source returned ${status}`,
    tooLarge: 'The source is larger than 8 MB',
    notFeed: 'This address is not an RSS or Atom feed',
    timeout: 'The source timed out',
    unreachable: "Can't connect to the source",
  },
})
