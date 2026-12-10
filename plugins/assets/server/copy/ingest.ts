import { bilingual } from '@dfs/contracts'

export const ingestCopy = bilingual({
  zh: {
    defaultName: (ext: string | number | null | undefined) => `素材${ext}`,
  },
  en: {
    defaultName: (ext: string | number | null | undefined) => `Asset${ext}`,
  },
})
