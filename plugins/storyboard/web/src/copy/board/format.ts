import { bilingual } from '@dfs/contracts'

export const formatCopy = bilingual({
  zh: {
    panel: (value: string | number | null | undefined) => `第 ${value} 条`,
    owner: '负责人',
    agent: '助手',
  },
  en: {
    panel: (value: string | number | null | undefined) => `Panel ${value}`,
    owner: 'Owner',
    agent: 'Agent',
  },
})
