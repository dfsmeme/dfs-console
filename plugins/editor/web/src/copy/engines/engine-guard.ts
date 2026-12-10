import { bilingual } from '@dfs/contracts'

export const engineGuardCopy = bilingual({
  zh: {
    editor: '剪辑',
    changed: '项目的工程变了',
    changedBody: '.dfs/project.json 写的工程目录或引擎改了，重新打开就是新的那份',
    reopen: '重新打开',
  },
  en: {
    editor: 'Editor',
    changed: 'The project changed',
    changedBody: 'The project directory or engine in .dfs/project.json changed. Reopen to load the new one',
    reopen: 'Reopen',
  },
})
