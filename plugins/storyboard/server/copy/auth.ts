import { bilingual } from '@dfs/contracts'

export const authCopy = bilingual({
  zh: {
    noToken: '分镜：没有令牌。请用启动时终端打印的带令牌地址打开。',
    badToken: '分镜：令牌不对。请用最近一次启动时终端打印的地址打开。',
    badOrigin: '分镜：请求来源不对，拒绝修改。',
    hostedOnly: '分镜：由工作台启动，只接受工作台转发的请求。',
  },
  en: {
    noToken: 'Storyboard: no token. Open the address with the token printed in the terminal at startup.',
    badToken: 'Storyboard: wrong token. Open the address printed in the terminal at the latest startup.',
    badOrigin: 'Storyboard: wrong request origin. Change refused.',
    hostedOnly: 'Storyboard: started by the console. Only requests forwarded by the console are accepted.',
  },
})
