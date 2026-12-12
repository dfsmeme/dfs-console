import { bilingual } from '@dfs/contracts'

type Text = string | number | null | undefined

export const failureCopy = bilingual({
  zh: {
    unreachable: (name: Text) => `无法连接${name}插件，可能正在重启`,
    hostSilent: '工作台无响应',
    retryLater: '请稍后重试，仍然失败请刷新页面',
    returned: (name: Text, status: Text) => `${name}插件返回 ${status}`,
    returnedText: (name: Text, status: Text, text: Text) => `${name}插件返回 ${status}：${text}`,
  },
  en: {
    unreachable: (name: Text) => `Can't connect to the ${name} plugin. It may be restarting`,
    hostSilent: "The console isn't responding",
    retryLater: 'Try again later. If it still fails, refresh the page',
    returned: (name: Text, status: Text) => `The ${name} plugin returned ${status}`,
    returnedText: (name: Text, status: Text, text: Text) => `The ${name} plugin returned ${status}: ${text}`,
  },
})
