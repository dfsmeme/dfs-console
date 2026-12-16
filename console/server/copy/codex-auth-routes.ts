import { bilingual } from '@dfs/contracts'

export const codexAuthRoutesCopy = bilingual({
  zh: {
    badParams: '参数不对',
    loginOver: '这次登录已经结束，请重新点 Continue with ChatGPT',
    needKey: '请填 API key',
    needCallback: '请粘回授权后跳到的地址',
  },
  en: {
    badParams: 'Invalid parameters',
    loginOver: 'This sign-in has ended. Click Continue with ChatGPT again',
    needKey: 'Enter an API key',
    needCallback: 'Paste the address you landed on after authorizing',
  },
})
