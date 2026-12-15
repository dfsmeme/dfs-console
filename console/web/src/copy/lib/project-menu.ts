import { bilingual } from '@dfs/contracts'

export const projectMenuCopy = bilingual({
  zh: {
    deleteProject: '删除项目',
    newThread: '在此项目新建会话',
    onlyProject: '只看这个项目的会话',
    copyPath: '复制项目路径',
    open: '打开',
    openTab: '在浏览器新标签页打开',
    remove: '从列表移除',
    cantOpen: (problem: string | number | null | undefined) => `无法打开：${problem}`,
  },
  en: {
    deleteProject: 'Delete project',
    newThread: 'New chat in this project',
    onlyProject: "Show only this project's chats",
    copyPath: 'Copy project path',
    open: 'Open',
    openTab: 'Open in new browser tab',
    remove: 'Remove from list',
    cantOpen: (problem: string | number | null | undefined) => `Can't open: ${problem}`,
  },
})
