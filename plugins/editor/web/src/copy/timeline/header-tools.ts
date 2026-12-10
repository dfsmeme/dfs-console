import { bilingual } from '@dfs/contracts'

export const headerToolsCopy = bilingual({
  zh: {
    loopOf: (loop: string | number | null | undefined) => `循环 ${loop}`,
    more: (value: string | number | null | undefined) => `更多：${value}`,
    loop: '循环',
  },
  en: {
    loopOf: (loop: string | number | null | undefined) => `Loop ${loop}`,
    more: (value: string | number | null | undefined) => `More: ${value}`,
    loop: 'Loop',
  },
})
