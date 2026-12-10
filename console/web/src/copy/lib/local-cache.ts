import { bilingual } from '@dfs/contracts'

export const localCacheCopy = bilingual({
  zh: {
    hint: '空间紧张时可能被浏览器清除',
    refused: '申请失败：浏览器未授予，可将工作台加入书签或安装为应用后重新申请',
    persisted: '已持久',
    notGranted: '未授予',
    unknown: '未知',
  },
  en: {
    hint: 'The browser may clear it when space runs low',
    refused: "The browser didn't grant it. Bookmark the console or install it as an app, then ask again",
    persisted: 'Persistent',
    notGranted: 'Not granted',
    unknown: 'Unknown',
  },
})
