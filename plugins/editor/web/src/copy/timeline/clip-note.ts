import { bilingual } from '@dfs/contracts'

export const clipNoteCopy = bilingual({
  zh: {
    hand: '添加意见',
    title: (
      label: string | number | null | undefined,
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
    ) => `${label} · ${value}–${value2} 秒`,
  },
  en: {
    hand: 'Add note',
    title: (
      label: string | number | null | undefined,
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
    ) => `${label} · ${value}–${value2}s`,
  },
})
