import { bilingual } from '@dfs/contracts'

export const requestCopy = bilingual({
  zh: {
    unreachable: '无法连接风格插件：确认工作台正在运行后重试',
    badResponse: '风格插件响应异常，稍后重试',
    networkDown: '网络中断',
  },
  en: {
    unreachable: "Can't connect to the Styles plugin. Make sure the console is running, then retry",
    badResponse: 'The Styles plugin responded unexpectedly. Try again later',
    networkDown: 'Network interrupted',
  },
})
