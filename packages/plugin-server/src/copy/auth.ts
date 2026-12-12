import { bilingual } from '@dfs/contracts'

export const authCopy = bilingual({
  zh: {
    noToken: (plugin: string) => `${plugin}：缺少令牌，需用启动时终端打印的带令牌地址打开`,
    badToken: (plugin: string) => `${plugin}：令牌无效，需用最近一次启动时终端打印的地址打开`,
    badOrigin: (plugin: string) => `${plugin}：请求来源无效，拒绝修改`,
    notHosted: (plugin: string) => `${plugin}：由工作台启动，只接受工作台转发的请求`,
  },
  en: {
    noToken: (plugin: string) =>
      `${plugin}: missing token. Open the address with the token printed in the terminal at startup`,
    badToken: (plugin: string) =>
      `${plugin}: invalid token. Open the address printed in the terminal at the latest startup`,
    badOrigin: (plugin: string) => `${plugin}: invalid request origin, change refused`,
    notHosted: (plugin: string) =>
      `${plugin}: started by the console, so only requests forwarded by the console are accepted`,
  },
})
