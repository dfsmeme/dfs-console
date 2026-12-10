import { bilingual } from '@dfs/contracts'

export const projectMenuCopy = bilingual({
  zh: {
    deleteProject: '删除工程',
    newThread: '在此工程新建对话',
    enter: '进入工程（最近的对话）',
    expand: '展开',
    collapse: '收起',
    showArchived: '显示已归档的对话',
    hideArchived: '收起已归档的对话',
    copyPath: '复制项目路径',
    draftKeepsOpen: '当前在此工程的新对话中，无法收起',
    open: '打开',
    openTab: '在浏览器新标签页打开',
    remove: '从列表移除',
    cantOpen: (problem: string | number | null | undefined) => `无法打开：${problem}`,
  },
  en: {
    deleteProject: 'Delete project',
    newThread: 'New chat in this project',
    enter: 'Enter project (latest chat)',
    expand: 'Expand',
    collapse: 'Collapse',
    showArchived: 'Show archived chats',
    hideArchived: 'Hide archived chats',
    copyPath: 'Copy project path',
    draftKeepsOpen: "You're in a new chat in this project, so it can't collapse",
    open: 'Open',
    openTab: 'Open in new browser tab',
    remove: 'Remove from list',
    cantOpen: (problem: string | number | null | undefined) => `Can't open: ${problem}`,
  },
})
