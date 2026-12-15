import { bilingual } from '@dfs/contracts'

export const climbRoutesCopy = bilingual({
  zh: {
    badRoot: 'root 要是这个项目的 git 仓库的工作树',
    noBoard: (error: string | number | null | undefined) => `分镜读取失败（${error}），范围只能选整片`,
    noPanels: '分镜表里还没有分镜，范围只能选整片',
    needFields: '要给 root、scope、dimensions、waitSeconds',
  },
  en: {
    badRoot: "root must be a worktree of this project's git repository",
    noBoard: (error: string | number | null | undefined) =>
      `Couldn't get the storyboard (${error}). Scope can only be the whole video`,
    noPanels: 'The storyboard has no panels yet. Scope can only be the whole video',
    needFields: 'root, scope, dimensions and waitSeconds are required',
  },
})
