import { bilingual } from '@dfs/contracts'

export const diffStatLabelCopy = bilingual({
  zh: {
    struck: (additions: number, deletions: number) => `修改失败，原计划增加 ${additions} 行，删除 ${deletions} 行`,
    planned: (additions: number, deletions: number) => `拟增加 ${additions} 行，删除 ${deletions} 行`,
    done: (additions: number, deletions: number) => `增加 ${additions} 行，删除 ${deletions} 行`,
  },
  en: {
    struck: (additions: number, deletions: number) =>
      `Edit failed. It would have added ${additions} lines and deleted ${deletions}`,
    planned: (additions: number, deletions: number) => `Would add ${additions} lines and delete ${deletions}`,
    done: (additions: number, deletions: number) => `Added ${additions} lines, deleted ${deletions}`,
  },
})
