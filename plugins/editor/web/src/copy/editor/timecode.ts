import { bilingual } from '@dfs/contracts'

export const timecodeCopy = bilingual({
  zh: {
    seconds: (seconds: string | number | null | undefined) => `${seconds} 秒`,
  },
  en: {
    seconds: (seconds: string | number | null | undefined) => `${seconds}s`,
  },
})
