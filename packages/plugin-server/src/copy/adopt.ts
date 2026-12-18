import { bilingual } from '@dfs/contracts'

export const adoptCopy = bilingual({
  zh: {
    notShared: '无法核实这次新增素材的授权，这次没有写',
    failed: (id: string, reason: string) => `素材 ${id} 没能加进这个项目，这次没有写：${reason}`,
    unreachable: (reason: string) => `连不上剪辑：${reason}`,
    badAnswer: '剪辑回的内容看不懂',
    stillPulling: '素材还在拉，等一会儿再写一次',
  },
  en: {
    notShared: 'Access to the new assets could not be verified. Nothing was written.',
    failed: (id: string, reason: string) =>
      `Asset ${id} couldn’t be added to this project, so nothing was written: ${reason}`,
    unreachable: (reason: string) => `Couldn’t reach the editor: ${reason}`,
    badAnswer: 'The editor’s answer couldn’t be read',
    stillPulling: 'The asset is still being pulled. Write it again in a moment',
  },
})
