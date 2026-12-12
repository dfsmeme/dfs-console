import { bilingual } from '@dfs/contracts'

export const projectMenuCopy = bilingual({
  zh: {
    onlyProject: '只看这个项目的对话',
    newThread: '在此项目新建对话',
    allProjects: '打开全部项目',
    menu: (project: string) => `${project} 的菜单`,
  },
  en: {
    onlyProject: "Show only this project's chats",
    newThread: 'New chat in this project',
    allProjects: 'Open all projects',
    menu: (project: string) => `${project} menu`,
  },
})
