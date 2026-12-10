import { bilingual } from '@dfs/contracts'

export const compositionSelectCopy = bilingual({
  zh: {
    composition: '合成',
    current: (
      id: string | number | null | undefined,
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
    ) => `合成 ${id}${value}${value2}`,
  },
  en: {
    composition: 'Composition',
    current: (
      id: string | number | null | undefined,
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
    ) => `Composition ${id}${value}${value2}`,
  },
})
