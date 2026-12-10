import { bilingual } from '@dfs/contracts'

export const typecheckCopy = bilingual({
  zh: {
    firstCheck: '正在进行首次检查…',
    tscExited: 'tsc 异常退出，最后的输出：',
    firstOnly: (n: number) => `仅显示前 ${n} 个`,
  },
  en: {
    firstCheck: 'Running the first check…',
    tscExited: 'tsc exited abnormally. Last output:',
    firstOnly: (n: number) => `Showing the first ${n} only`,
  },
})
