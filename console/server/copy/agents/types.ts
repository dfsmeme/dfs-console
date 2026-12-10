import { bilingual } from '@dfs/contracts'

export const typesCopy = bilingual({
  zh: {
    clipped: (head: string, omitted: number, tail: string) => `${head}\n…（中间省略 ${omitted} 个字符）…\n${tail}`,
  },
  en: {
    clipped: (head: string, omitted: number, tail: string) => `${head}\n… (${omitted} characters omitted) …\n${tail}`,
  },
})
