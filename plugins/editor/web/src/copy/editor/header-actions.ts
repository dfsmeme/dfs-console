import { bilingual } from '@dfs/contracts'

export const headerActionsCopy = bilingual({
  zh: {
    viewingSource: '正在查看原片',
    viewSource: '查看原片',
    select: '选择',
    exitSelect: '退出选择（Esc）',
    more: (names: string | number | null | undefined) => `更多：${names}`,
  },
  en: {
    viewingSource: 'Viewing source',
    viewSource: 'View source',
    select: 'Select',
    exitSelect: 'Exit selection (Esc)',
    more: (names: string | number | null | undefined) => `More: ${names}`,
  },
})
