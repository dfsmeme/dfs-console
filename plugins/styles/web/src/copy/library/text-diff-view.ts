import { bilingual } from '@dfs/contracts'

export const textDiffCopy = bilingual({
  zh: {
    expandLines: (n: number) => `展开 ${n} 行`,
    tooMany: '差别过多，无法逐行对比',
  },
  en: {
    expandLines: (n: number) => `Show ${n} lines`,
    tooMany: 'Too many differences to compare line by line',
  },
})
