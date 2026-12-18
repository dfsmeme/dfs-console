import { bilingual } from '@dfs/contracts'

export const remoteRendersCopy = bilingual({
  zh: {
    onlyHosted: '远程出片入口只能由工作台启动',
    onlyRenders: '这里只管远程项目的出片',
    started: (port: number) => `远程出片入口已启动，端口 ${port}`,
    storeThere: (machine: string) => `成片在 ${machine} 上，存进素材库请在 ${machine} 本机操作`,
    noAnswer: (reason: string) => `工作台没回话：${reason}`,
  },
  en: {
    onlyHosted: 'The remote render entry can only be started by the console',
    onlyRenders: 'This only handles renders of a remote project',
    started: (port: number) => `Remote render entry started on port ${port}`,
    storeThere: (machine: string) => `The video is on ${machine}; save it to the library on ${machine} itself`,
    noAnswer: (reason: string) => `The console did not answer: ${reason}`,
  },
})
