import { bilingual } from '@dfs/contracts'

export const projectStyleCopy = bilingual({
  zh: {
    unread: (reason: string | number | null | undefined) => `读不到这个项目的分镜表：${reason}`,
    unset: (reason: string | number | null | undefined) => `没设上：${reason}`,
    badRequest: '要给项目和主风格',
  },
  en: {
    unread: (reason: string | number | null | undefined) => `Couldn't read this project's storyboard: ${reason}`,
    unset: (reason: string | number | null | undefined) => `Not set: ${reason}`,
    badRequest: 'A project and a main style are required',
  },
})
