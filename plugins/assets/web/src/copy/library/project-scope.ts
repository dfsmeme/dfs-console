import { bilingual } from '@dfs/contracts'

export const projectScopeCopy = bilingual({
  zh: {
    thisProject: '这个项目',
    thisProjectName: (hint: string | number | null | undefined) => `这个项目：${hint}`,
    allProjects: '所有项目',
    someProject: '某个项目',
  },
  en: {
    thisProject: 'This project',
    thisProjectName: (hint: string | number | null | undefined) => `This project: ${hint}`,
    allProjects: 'All projects',
    someProject: 'A project',
  },
})
