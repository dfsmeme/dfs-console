import { bilingual } from '@dfs/contracts'

export const pluginFileActionsCopy = bilingual({
  zh: { stop: '停止', lost: '操作中断，未完成', tooMany: (limit: number) => `一次最多 ${limit} 个` },
  en: {
    stop: 'Stop',
    lost: 'Operation interrupted before completion',
    tooMany: (limit: number) => `At most ${limit} at a time`,
  },
})
