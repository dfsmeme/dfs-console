import { bilingual } from '@dfs/contracts'

export const engineGuardCopy = bilingual({
  zh: {
    editor: '剪辑',
    changed: '项目已变更',
    changedBody: '.dfs/project.json 中的项目目录或引擎已变更，重新打开即可载入',
    reopen: '重新打开',
  },
  en: {
    editor: 'Editor',
    changed: 'The project changed',
    changedBody: 'The project directory or engine in .dfs/project.json changed. Reopen to load the new one',
    reopen: 'Reopen',
  },
})
