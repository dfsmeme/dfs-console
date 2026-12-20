import { bilingual } from '@dfs/contracts'

export const problemListCopy = bilingual({
  zh: {
    problems: '项目出错',
    review: '查看修复方法',
    close: '关闭',
    more: (n: number) => `另有 ${n} 处`,
  },
  en: {
    problems: 'Project errors',
    review: 'How to fix',
    close: 'Close',
    more: (n: number) => `${n} more`,
  },
})
