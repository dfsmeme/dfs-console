import { bilingual } from '@dfs/contracts'

export const problemListCopy = bilingual({
  zh: {
    problems: '项目出错',
    close: '关闭',
    more: (n: number) => `另有 ${n} 处`,
  },
  en: {
    problems: 'Project errors',
    close: 'Close',
    more: (n: number) => `${n} more`,
  },
})
