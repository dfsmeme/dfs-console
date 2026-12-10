import { bilingual } from '@dfs/contracts'

export const authCopy = bilingual({
  zh: {
    noToken: '素材：缺少令牌，需用启动时终端打印的带令牌地址打开',
    badToken: '素材：令牌无效，需用最近一次启动时终端打印的地址打开',
    badOrigin: '素材：请求来源无效，拒绝修改',
    notHosted: '素材：由工作台启动，只接受工作台转发的请求',
  },
  en: {
    noToken: 'Assets: missing token. Open the address with the token printed in the terminal at startup',
    badToken: 'Assets: invalid token. Open the address printed in the terminal at the latest startup',
    badOrigin: 'Assets: invalid request origin, change refused',
    notHosted: 'Assets: started by the console, so only requests forwarded by the console are accepted',
  },
})
