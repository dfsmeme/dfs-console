import { bilingual } from '@dfs/contracts'

export const motionNoteCopy = bilingual({
  zh: {
    addNote: '添加意见',
    title: (id: string | number | null | undefined) => `动效 ${id}`,
  },
  en: {
    addNote: 'Add note',
    title: (id: string | number | null | undefined) => `Motion ${id}`,
  },
})
