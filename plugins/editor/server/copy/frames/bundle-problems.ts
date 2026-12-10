import { bilingual } from '@dfs/contracts'

export const bundleProblemsCopy = bilingual({
  zh: {
    fixFirst: (message: string | number | null | undefined) => `${message}，先修好下面的编译错误再截帧：`,
  },
  en: {
    fixFirst: (message: string | number | null | undefined) =>
      `${message}. Fix the compile errors below before grabbing frames:`,
  },
})
