import { bilingual } from '@dfs/contracts'

export const snapshotsCopy = bilingual({
  zh: {
    noChrome: '截图失败：本机没有 Chrome',
    browserGone: '截图失败：浏览器已退出',
    notReady: '画面中的素材尚未加载完成，稍后重试',
    timeout: (method: string | number | null | undefined) => `截图超时：${method}`,
  },
  en: {
    noChrome: "Couldn't take a screenshot: Chrome isn't installed on this computer",
    browserGone: "Couldn't take a screenshot: the browser exited",
    notReady: 'Frame materials are still loading. Try again later',
    timeout: (method: string | number | null | undefined) => `Screenshot timed out: ${method}`,
  },
})
