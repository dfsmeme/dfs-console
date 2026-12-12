import { bilingual } from '@dfs/contracts'

export const newThreadMenuCopy = bilingual({
  zh: {
    newThread: '新对话',
    chooseProject: '选择工程',
    loading: '正在读取…',
    noProjects: '暂无工程',
    allProjects: '全部项目',
    newThreadIn: (project: string) => `新对话 · ${project}`,
  },
  en: {
    newThread: 'New chat',
    chooseProject: 'Choose a project',
    loading: 'Loading…',
    noProjects: 'No projects yet',
    allProjects: 'All projects',
    newThreadIn: (project: string) => `New chat · ${project}`,
  },
})
