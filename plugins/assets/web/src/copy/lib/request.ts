import { bilingual } from '@dfs/contracts'

export const requestCopy = bilingual({
  zh: {
    unreachable: '无法连接素材插件：确认工作台正在运行后重试',
    badResponse: '素材插件响应异常，稍后重试',
  },
  en: {
    unreachable: "Can't connect to the assets plugin. Make sure the console is running, then try again",
    badResponse: 'The assets plugin responded with an error. Try again later',
  },
})
