import { bilingual } from '@dfs/contracts'

export const snapshotsCopy = bilingual({
  zh: {
    noChrome: '截图失败：本机没有 Chrome',
    browserGone: '截图失败：浏览器已退出',
    timeout: (method: string | number | null | undefined) => `截图超时：${method}`,
  },
  en: {
    noChrome: "Couldn't take a screenshot: Chrome isn't installed on this computer",
    browserGone: "Couldn't take a screenshot: the browser exited",
    timeout: (method: string | number | null | undefined) => `Screenshot timed out: ${method}`,
  },
})
