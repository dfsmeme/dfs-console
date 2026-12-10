import { bilingual } from '@dfs/contracts'

export const authCopy = bilingual({
  zh: {
    noToken: '剪辑：缺少令牌，请使用启动时终端输出的带令牌地址打开',
    badToken: '剪辑：令牌无效，请使用最近一次启动时终端输出的地址打开',
    badOrigin: '剪辑：请求来源无效，已拒绝修改',
    hostedOnly: '剪辑：由工作台启动，仅接受工作台转发的请求',
  },
  en: {
    noToken: 'Editor: missing token. Open the address with the token printed in the terminal at startup',
    badToken: 'Editor: invalid token. Open the address printed in the terminal at the latest startup',
    badOrigin: 'Editor: invalid request origin. Change refused',
    hostedOnly: 'Editor: started by the console. Only requests forwarded by the console are accepted',
  },
})
