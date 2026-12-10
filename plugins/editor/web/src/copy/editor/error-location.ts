import { bilingual } from '@dfs/contracts'

export const errorLocationCopy = bilingual({
  zh: {
    line: (file: string | number | null | undefined, line: string | number | null | undefined) =>
      `${file} 第 ${line} 行`,
  },
  en: {
    line: (file: string | number | null | undefined, line: string | number | null | undefined) =>
      `${file} line ${line}`,
  },
})
