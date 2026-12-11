import { bilingual } from '@dfs/contracts'

export const stagedNotesCopy = bilingual({
  zh: {
    title: (count: number) => `样片意见 · ${count} 条`,
    tooLong: '暂存的意见过长，请删掉几条分批填入',
  },
  en: {
    title: (count: number) => `Sample notes · ${count}`,
    tooLong: 'The saved notes are too long. Delete a few and send them in batches',
  },
})
