import { bilingual } from '@dfs/contracts'

export const diffBlockCopy = bilingual({
  zh: {
    changes: '改动',
    allChanges: (title: string | number | null | undefined) => `全部改动：${title}`,
    close: '关闭',
    viewAll: '查看全部',
  },
  en: {
    changes: 'Changes',
    allChanges: (title: string | number | null | undefined) => `All changes: ${title}`,
    close: 'Close',
    viewAll: 'View all',
  },
})
