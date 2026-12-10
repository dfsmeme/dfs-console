import { bilingual } from '@dfs/contracts'

export const projectDeleteCopy = bilingual({
  zh: {
    stopFirst: '请先停止正在运行或等待批准的对话',
    typeName: '输入工程名后才能删除',
    threads: (threads: number) => `${threads} 个对话`,
    worktrees: (worktreesCount: number) => `${worktreesCount} 个工作树`,
    projectDir: '项目目录',
    projectDirSize: (dirCount: string | number | null | undefined) => `项目目录 ${dirCount}`,
    projectDirReason: (reason: string | number | null | undefined) => `项目目录，${reason}`,
  },
  en: {
    stopFirst: 'Stop chats that are running or waiting for approval first',
    typeName: 'Type the project name to delete it',
    threads: (threads: number) => `${threads} ${threads === 1 ? 'thread' : 'threads'}`,
    worktrees: (worktreesCount: number) => `${worktreesCount} ${worktreesCount === 1 ? 'worktree' : 'worktrees'}`,
    projectDir: 'Project folder',
    projectDirSize: (dirCount: string | number | null | undefined) => `Project folder ${dirCount}`,
    projectDirReason: (reason: string | number | null | undefined) => `Project folder, ${reason}`,
  },
})
