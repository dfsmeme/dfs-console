import { bilingual } from '@dfs/contracts'

export const clipNoteCopy = bilingual({
  zh: {
    hand: '交给助手',
    title: (
      label: string | number | null | undefined,
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
    ) => `${label} · ${value}–${value2} 秒`,
  },
  en: {
    hand: 'Hand to agent',
    title: (
      label: string | number | null | undefined,
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
    ) => `${label} · ${value}–${value2}s`,
  },
})
