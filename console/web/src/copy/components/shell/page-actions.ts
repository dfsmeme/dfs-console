import { bilingual } from '@dfs/contracts'

export const pageActionsCopy = bilingual({
  zh: {
    withNote: (label: string | number | null | undefined, note: string | number | null | undefined) =>
      `${label}（${note}）`,
  },
  en: {
    withNote: (label: string | number | null | undefined, note: string | number | null | undefined) =>
      `${label} (${note})`,
  },
})
