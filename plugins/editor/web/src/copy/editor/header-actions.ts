import { bilingual } from '@dfs/contracts'

export const headerActionsCopy = bilingual({
  zh: {
    more: (names: string | number | null | undefined) => `更多：${names}`,
  },
  en: {
    more: (names: string | number | null | undefined) => `More: ${names}`,
  },
})
