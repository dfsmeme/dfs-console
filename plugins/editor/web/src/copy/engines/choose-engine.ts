import { bilingual } from '@dfs/contracts'

export const chooseEngineCopy = bilingual({
  zh: {
    projectRoot: '项目目录本身',
    cantRead: '读不到项目里的目录：',
    title: '指定项目目录',
    dir: '项目目录',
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
    dir: 'Project directory',
    looksLike: 'Looks like',
    unknown: "Can't tell the engine",
    engine: 'Engine',
    writing: 'Writing…',
    useThis: 'Use this folder',
  },
})
