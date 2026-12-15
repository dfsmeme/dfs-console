import { bilingual } from '@dfs/contracts'

export const handOffCopy = bilingual({
  zh: {
    shots: (list: string) => list,
    motions: (list: string | number | null | undefined) => `动效 ${list}`,
    and: ' 和',
  },
  en: {
    shots: (list: string) => list,
    motions: (list: string | number | null | undefined) => `Motion ${list}`,
    and: ' and ',
  },
})
