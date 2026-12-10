import { bilingual } from '@dfs/contracts'

export const worktreeBranchCopy = bilingual({
  zh: {
    worktreeLabel: (branch: string | number | null | undefined) => `工作树：${branch}`,
    worktree: '工作树',
    branch: '分支',
  },
  en: {
    worktreeLabel: (branch: string | number | null | undefined) => `Worktree: ${branch}`,
    worktree: 'Worktree',
    branch: 'Branch',
  },
})
