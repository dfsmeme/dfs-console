import { bilingual } from '@dfs/contracts'

export const headerCopy = bilingual({
  zh: {
    storyboard: '分镜',
    more: (value: string | number | null | undefined) => `更多：${value}`,
    moreActions: '更多操作',
    undoWhat: (label: string | number | null | undefined) => `撤销：${label}`,
    nothingToUndo: '没有可撤销的操作',
    undo: '撤销',
  },
  en: {
    storyboard: 'Storyboard',
    more: (value: string | number | null | undefined) => `More: ${value}`,
    moreActions: 'More actions',
    undoWhat: (label: string | number | null | undefined) => `Undo: ${label}`,
    nothingToUndo: 'Nothing to undo',
    undo: 'Undo',
  },
})
