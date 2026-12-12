import { bilingual } from '@dfs/contracts'

export const splitterCopy = bilingual({
  zh: {
    width: (noun: string | number | null | undefined) => `${noun}与右栏的宽度`,
  },
  en: {
    width: (noun: string | number | null | undefined) => `Width of the ${noun} and the right column`,
  },
})
