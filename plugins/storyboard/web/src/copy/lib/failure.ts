import { bilingual } from '@dfs/contracts'

export const failureCopy = bilingual({
  zh: {
    unreachable: '无法连接分镜插件，可能正在重启',
    hostSilent: '工作台无响应',
    retryLater: '请稍后重试，仍然失败请刷新页面',
    returned: (status: string | number | null | undefined) => `分镜插件返回 ${status}`,
    returnedText: (status: string | number | null | undefined, text: string | number | null | undefined) =>
      `分镜插件返回 ${status}：${text}`,
  },
  en: {
    unreachable: "Can't connect to the Storyboard plugin. It may be restarting",
    hostSilent: "The console isn't responding",
    retryLater: 'Try again later. If it still fails, refresh the page',
    returned: (status: string | number | null | undefined) => `The Storyboard plugin returned ${status}`,
    returnedText: (status: string | number | null | undefined, text: string | number | null | undefined) =>
      `The Storyboard plugin returned ${status}: ${text}`,
  },
})
