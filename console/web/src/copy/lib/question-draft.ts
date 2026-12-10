import { bilingual } from '@dfs/contracts'

export const questionDraftCopy = bilingual({
  zh: {
    other: (other: string | number | null | undefined) => `其他：${other}`,
    listSep: '、',
  },
  en: {
    other: (other: string | number | null | undefined) => `Other: ${other}`,
    listSep: ', ',
  },
})
