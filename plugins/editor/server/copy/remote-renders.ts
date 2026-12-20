import { bilingual } from '@dfs/contracts'

export const remoteRendersCopy = bilingual({
  zh: {
    onlyHosted: '远程出片入口只能由工作台启动',
    onlyRenders: '这里只管远程项目的出片',
    started: (port: number) => `远程出片入口已启动，端口 ${port}`,
    storeThere: (machine: string) => `成片保存在 ${machine}，需在该机器上存入素材库`,
    noAnswer: (reason: string) => `工作台请求失败：${reason}`,
  },
  en: {
    onlyHosted: 'The remote render entry can only be started by the console',
    onlyRenders: 'This only handles renders of a remote project',
    started: (port: number) => `Remote render entry started on port ${port}`,
    storeThere: (machine: string) => `The video is on ${machine}. Save it to the asset library there`,
    noAnswer: (reason: string) => `Console request failed: ${reason}`,
  },
})
