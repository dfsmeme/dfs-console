import { bilingual } from '@dfs/contracts'

export const authCopy = bilingual({
  zh: {
    noToken: '风格：缺少令牌，需用启动时终端打印的带令牌地址打开',
    badToken: '风格：令牌无效，需用最近一次启动时终端打印的地址打开',
    badOrigin: '风格：请求来源无效，拒绝修改',
    notHosted: '风格：由工作台启动，只接受工作台转发的请求',
  },
  en: {
    noToken: 'Styles: missing token. Open the address with the token printed in the terminal at startup',
    badToken: 'Styles: invalid token. Open the address printed in the terminal at the latest startup',
    badOrigin: 'Styles: invalid request origin, change refused',
    notHosted: 'Styles: started by the console, so only requests forwarded by the console are accepted',
  },
})
