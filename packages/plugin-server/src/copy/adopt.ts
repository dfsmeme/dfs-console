import { bilingual } from '@dfs/contracts'

export const adoptCopy = bilingual({
  zh: {
    notShared: '无法核实新增素材的授权，本次未写入',
    failed: (id: string, reason: string) => `素材 ${id} 加入项目失败，本次未写入：${reason}`,
    unreachable: (reason: string) => `无法连接剪辑：${reason}`,
    badAnswer: '剪辑返回的格式有误',
    stillPulling: '等待拉取素材超时，稍后重试',
  },
  en: {
    notShared: 'Access to the new assets could not be verified. Nothing was written',
    failed: (id: string, reason: string) => `Couldn’t add asset ${id} to the project. Nothing was written: ${reason}`,
    unreachable: (reason: string) => `Can’t connect to Editor: ${reason}`,
    badAnswer: 'Invalid response from Editor',
    stillPulling: 'Timed out waiting for the asset. Try again later',
  },
})
