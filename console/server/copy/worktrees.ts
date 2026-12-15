import { bilingual } from '@dfs/contracts'

export const worktreesCopy = bilingual({
  zh: {
    notGit: '项目不是 git 仓库，不能用单独的工作树；用共用项目目录（shared）',
    noCommits: '项目还没有提交，不能开工作树；先提交一次，或用共用项目目录（shared）',
    missing: (cwd: string | number | null | undefined) => `目录不存在：${cwd}`,
    noGit: '未安装 git',
    gitFailed: (value: string | number | null | undefined, message: string | number | null | undefined) =>
      `git ${value}：${message}`,
    openFailed: (message: string | number | null | undefined) => `开工作树失败：${message}`,
    roundDirFailed: (message: string | number | null | undefined) => `开这一轮的目录失败：${message}`,
    removeFailed: (error: string | number | null | undefined) => `工作树删除失败（${error}）`,
    branchFailed: (branch: string | number | null | undefined, message: string | number | null | undefined) =>
      `分支 ${branch} 删除失败（${message}）`,
  },
  en: {
    notGit:
      "The project isn't a git repository, so a separate worktree can't be used. Use the shared project folder (shared)",
    noCommits:
      "The project has no commits yet, so a worktree can't be opened. Commit once first, or use the shared project folder (shared)",
    missing: (cwd: string | number | null | undefined) => `Folder not found: ${cwd}`,
    noGit: 'git is not installed',
    gitFailed: (value: string | number | null | undefined, message: string | number | null | undefined) =>
      `git ${value}: ${message}`,
    openFailed: (message: string | number | null | undefined) => `Failed to open the worktree: ${message}`,
    roundDirFailed: (message: string | number | null | undefined) => `Failed to open this round's folder: ${message}`,
    removeFailed: (error: string | number | null | undefined) => `Failed to remove the worktree (${error})`,
    branchFailed: (branch: string | number | null | undefined, message: string | number | null | undefined) =>
      `Failed to delete branch ${branch} (${message})`,
  },
})
