import { bilingual } from '@dfs/contracts'

export const boardRowsCopy = bilingual({
  zh: {
    notes: (notesCount: string | number | null | undefined) => `有 ${notesCount} 条未发送的意见`,
    more: (rest: string | number | null | undefined) => `还有 ${rest} 条`,
  },
  en: {
    notes: (notesCount: string | number | null | undefined) => `${notesCount} unsent notes`,
    more: (rest: string | number | null | undefined) => `${rest} more`,
  },
})
