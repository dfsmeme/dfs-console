import { bilingual } from '@dfs/contracts'

export const chooseEngineCopy = bilingual({
  zh: {
    projectRoot: '项目目录本身',
    cantRead: '读不到项目里的目录：',
    title: '指定工程目录',
    intro: '选一个目录作项目的工程，只写一次 .dfs/project.json。',
    dir: '工程目录',
    looksLike: '像',
    unknown: '看不出引擎',
    engine: '引擎',
    writing: '正在写入…',
    useThis: '用这个目录',
  },
  en: {
    projectRoot: 'The project directory itself',
    cantRead: "Can't read the folders in the project:",
    title: 'Set the project directory',
    intro: "Choose a folder as the project's project. It's written once to .dfs/project.json.",
    dir: 'Project directory',
    looksLike: 'Looks like',
    unknown: "Can't tell the engine",
    engine: 'Engine',
    writing: 'Writing…',
    useThis: 'Use this folder',
  },
})
