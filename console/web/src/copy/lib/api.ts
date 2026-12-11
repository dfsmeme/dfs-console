import { bilingual } from '@dfs/contracts'

export const apiCopy = bilingual({
  zh: {
    unreachable: '无法连接工作台：请确认工作台正在运行后重试',
    badResponse: '工作台响应异常，请稍后重试',
    pairingRequired: '需要配对',
  },
  en: {
    unreachable: "Can't connect to the console. Make sure it's running, then retry",
    badResponse: 'The console sent an unexpected response. Try again later',
    pairingRequired: 'Pairing required',
  },
})
