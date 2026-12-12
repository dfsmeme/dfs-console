import { bilingual } from '@dfs/contracts'

export const sideCopy = bilingual({
  zh: {
    back: (noun: string | number | null | undefined) => `返回${noun}`,
    collapse: '收起',
  },
  en: {
    back: (noun: string | number | null | undefined) => `Back to ${noun}`,
    collapse: 'Collapse',
  },
})
