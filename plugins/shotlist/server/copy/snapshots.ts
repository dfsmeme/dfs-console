import { bilingual } from '@dfs/contracts'

export const snapshotsCopy = bilingual({
  zh: {
    noChrome: '截图失败：本机没有 Chrome',
    browserGone: '截图失败：浏览器已退出',
    notReady: '画面里的素材还没加载完，稍后再试',
    timeout: (method: string | number | null | undefined) => `截图超时：${method}`,
  },
  en: {
    noChrome: "Couldn't take a screenshot: Chrome isn't installed on this computer",
    browserGone: "Couldn't take a screenshot: the browser exited",
    notReady: "The frame's materials haven't finished loading; try again later",
    timeout: (method: string | number | null | undefined) => `Screenshot timed out: ${method}`,
  },
})
