import { bilingual } from '@dfs/contracts'

export const boardRowsCopy = bilingual({
  zh: {
    notes: (notesCount: string | number | null | undefined) => `有 ${notesCount} 条暂存的意见`,
    more: (rest: string | number | null | undefined) => `还有 ${rest} 条`,
    pickAll: '全选',
    unpickAll: '全部取消选择',
    number: '序号',
  },
  en: {
    notes: (notesCount: string | number | null | undefined) => `${notesCount} saved notes`,
    more: (rest: string | number | null | undefined) => `${rest} more`,
    pickAll: 'Select all',
    unpickAll: 'Deselect all',
    number: 'No.',
  },
})
