import { bilingual } from '@dfs/contracts'

export const cardCopy = bilingual({
  zh: {
    cardTitle: (name: string | number | null | undefined) => `素材 · ${name}`,
  },
  en: {
    cardTitle: (name: string | number | null | undefined) => `Asset · ${name}`,
  },
})
