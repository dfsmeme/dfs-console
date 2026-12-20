import { bilingual } from '@dfs/contracts'

export const projectStyleCopy = bilingual({
  zh: {
    unread: (reason: string | number | null | undefined) => `项目分镜表读取失败：${reason}`,
    unset: (reason: string | number | null | undefined) => `项目风格设置失败：${reason}`,
    badRequest: '要给项目和主风格',
  },
  en: {
    unread: (reason: string | number | null | undefined) => `Couldn't read this project's storyboard: ${reason}`,
    unset: (reason: string | number | null | undefined) => `Couldn’t set the project style: ${reason}`,
    badRequest: 'A project and a main style are required',
  },
})
