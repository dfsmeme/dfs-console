import { bilingual } from '@dfs/contracts'

export const pluginFileActionsCopy = bilingual({
  zh: { stop: '停止', lost: '没做完就中断了', tooMany: (limit: number) => `一次最多 ${limit} 个` },
  en: {
    stop: 'Stop',
    lost: 'Interrupted before it finished',
    tooMany: (limit: number) => `At most ${limit} at a time`,
  },
})
