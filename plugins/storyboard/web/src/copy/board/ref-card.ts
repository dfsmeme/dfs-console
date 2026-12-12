import { bilingual } from '@dfs/contracts'

export const refCardCopy = bilingual({
  zh: {
    panelTitle: (title: string | number | null | undefined) => `分镜 · ${title}`,
  },
  en: {
    panelTitle: (title: string | number | null | undefined) => `Panel · ${title}`,
  },
})
